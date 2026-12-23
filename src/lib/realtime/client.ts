import type { BallEvent, ChatEvent, CommentaryEvent, ServerMessage } from "./protocol";

export type ConnectionState =
  | "idle"
  | "connecting"
  | "replaying"
  | "live"
  | "reconnecting"
  | "offline";

export interface MatchStreamHandlers {
  onStateChange?: (state: ConnectionState) => void;
  onBall?: (ball: BallEvent, meta: { isReplay: boolean }) => void;
  onChat?: (chat: ChatEvent) => void;
  onCommentary?: (update: CommentaryEvent) => void;
  onReplayComplete?: (info: { lastSeq: number; replayed: number }) => void;
}

export interface MatchStreamOptions {
  matchId: string;
  /** Initial sequence cursor. Defaults to persisted localStorage value or 0. */
  initialSeq?: number;
  /** Override WS base URL (defaults to same-origin `ws(s)://<host>`). */
  wsBaseUrl?: string;
  maxBackoffMs?: number;
  /**
   * Heartbeat/stall watchdog threshold. The server sends `ping` frames every 25s;
   * if nothing arrives within this window we recycle the socket and replay from `lastSeq`.
   */
  stallTimeoutMs?: number;
  /** Optional WebSocket constructor injection for deterministic unit tests. */
  WebSocketCtor?: typeof WebSocket;
}

const storageKey = (matchId: string) => `krikbuzz:lastSeq:${matchId}`;
const WS_CONNECTING = 0;
const WS_OPEN = 1;

function readStoredSeq(matchId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(storageKey(matchId));
    const n = raw ? Number(raw) : 0;
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeStoredSeq(matchId: string, seq: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(matchId), String(seq));
  } catch {
    /* ignore quota/private mode errors */
  }
}

/**
 * Browser-side native WebSocket client with:
 * - monotonic `lastSeq` cursor (survives reloads & Vercel 300s disconnects)
 * - strict duplicate rejection (`seq <= lastSeq`)
 * - safe `CONNECTING` teardown (prevents "WebSocket is closed before connection is established")
 * - heartbeat/stall watchdog that forces reconnect + replay if a silent stall occurs
 * - jittered exponential backoff reconnect & offline/online awareness
 */
export class MatchStreamClient {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private isReplayPhase = true;
  private state: ConnectionState = "idle";
  private lastSeq: number;

  constructor(
    private readonly options: MatchStreamOptions,
    private readonly handlers: MatchStreamHandlers,
  ) {
    this.lastSeq = options.initialSeq ?? readStoredSeq(options.matchId);
  }

  get currentSeq(): number {
    return this.lastSeq;
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  start(): void {
    this.stopped = false;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnline);
      window.addEventListener("offline", this.handleOffline);
    }
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleOnline);
      window.removeEventListener("offline", this.handleOffline);
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      if (sock.readyState === WS_CONNECTING) {
        // Defer close until handshake completes to avoid browser "closed before established" error.
        sock.onopen = () => {
          sock.onopen = null;
          sock.close(1000, "client stopped");
        };
      } else if (sock.readyState === WS_OPEN) {
        sock.onopen = null;
        sock.close(1000, "client stopped");
      }
    }
    this.setState("idle");
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private armWatchdog(): void {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    const timeoutMs = this.options.stallTimeoutMs ?? 35_000;
    if (timeoutMs <= 0) return;
    this.watchdogTimer = setTimeout(() => {
      if (this.stopped) return;
      const sock = this.ws;
      this.ws = null;
      if (sock) {
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        if (sock.readyState === WS_OPEN) {
          sock.close(4000, "heartbeat stall timeout");
        } else if (sock.readyState === WS_CONNECTING) {
          sock.onopen = () => sock.close(4000, "handshake stall timeout");
        }
      }
      this.scheduleReconnect();
    }, timeoutMs);
  }

  private setState(next: ConnectionState): void {
    this.state = next;
    this.handlers.onStateChange?.(next);
  }

  private buildUrl(): string {
    const envUrl = process.env.NEXT_PUBLIC_WS_URL?.trim() || undefined;
    const base =
      this.options.wsBaseUrl ??
      envUrl ??
      (typeof window !== "undefined"
        ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`
        : "ws://localhost:3000");
    return `${base.replace(/\/$/, "")}/ws?matchId=${encodeURIComponent(this.options.matchId)}&since=${this.lastSeq}`;
  }

  private connect(): void {
    if (this.stopped) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setState("offline");
      return;
    }

    this.isReplayPhase = true;
    this.setState(this.attempt === 0 ? "connecting" : "reconnecting");

    const WSImpl = this.options.WebSocketCtor ?? WebSocket;
    const ws = new WSImpl(this.buildUrl());
    this.ws = ws;
    this.armWatchdog();

    ws.onopen = () => {
      if (this.stopped || this.ws !== ws) {
        ws.close(1000, "client stopped");
        return;
      }
      this.attempt = 0;
      this.setState("replaying");
      this.armWatchdog();
    };

    ws.onmessage = (event) => {
      if (this.stopped || this.ws !== ws) return;
      this.armWatchdog();
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      if (msg.type === "ball") {
        if (msg.seq <= this.lastSeq) return; // dedupe guard
        this.lastSeq = msg.seq;
        writeStoredSeq(this.options.matchId, msg.seq);
        this.handlers.onBall?.(msg, { isReplay: this.isReplayPhase });
      } else if (msg.type === "chat") {
        this.handlers.onChat?.(msg);
      } else if (msg.type === "commentary") {
        this.handlers.onCommentary?.(msg);
      } else if (msg.type === "replay-complete") {
        this.isReplayPhase = false;
        this.setState("live");
        this.handlers.onReplayComplete?.({
          lastSeq: Math.max(this.lastSeq, msg.lastSeq),
          replayed: msg.replayed,
        });
      }
    };

    ws.onerror = () => {
      // onclose always fires after onerror; let reconnect logic live there.
    };

    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      if (this.watchdogTimer) {
        clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
      if (this.stopped) return;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setState("offline");
      return;
    }
    this.setState("reconnecting");
    const maxDelay = this.options.maxBackoffMs ?? 15_000;
    const exp = Math.min(maxDelay, 500 * 2 ** this.attempt);
    const jitter = Math.floor(Math.random() * 400);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, exp + jitter);
  }

  private handleOnline = (): void => {
    if (this.stopped || this.ws) return;
    this.clearTimers();
    this.attempt = 0;
    this.connect();
  };

  private handleOffline = (): void => {
    this.clearTimers();
    this.setState("offline");
  };
}
