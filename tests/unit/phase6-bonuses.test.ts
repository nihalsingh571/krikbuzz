import { describe, expect, it, vi } from "vitest";
import type { BallEvent } from "@/lib/realtime/protocol";
import {
  ballLabel,
  classifyFreshness,
  loadSnapshot,
  saveSnapshot,
  snapshotFromBalls,
  type KeyValueStore,
} from "@/lib/offline/scorecard-cache";
import { detectPushSupport, urlBase64ToUint8Array } from "@/lib/push/client";
import { pushSubscriptionSchema } from "@/lib/validation/push";
import {
  buildAskBody,
  describeSpeechError,
  getSpeechRecognitionCtor,
  hasSpeechSynthesis,
  normaliseTranscript,
} from "@/lib/voice/speech";
import { buildWicketPayload, notifyWicket, type StoredSubscription } from "@/server/push/wicket";

function makeBall(overrides: Partial<BallEvent> & { isWicket?: boolean } = {}): BallEvent {
  const isWicket = overrides.isWicket ?? false;
  return {
    type: "ball",
    seq: overrides.seq ?? 10,
    matchId: overrides.matchId ?? "demo",
    cycleId: overrides.cycleId ?? 1,
    persistedAt: overrides.persistedAt ?? new Date().toISOString(),
    delivery: {
      innings: 1,
      over: 1,
      ballInOver: 4,
      batter: "A. Sharma",
      nonStriker: "R. Iyer",
      bowler: "B. Kumar",
      runsBat: isWicket ? 0 : 4,
      runsExtra: 0,
      extraType: null,
      isLegal: true,
      isWicket,
      wicketKind: isWicket ? "bowled" : null,
      dismissedBatter: isWicket ? "A. Sharma" : null,
      totalRuns: 24,
      totalWickets: isWicket ? 1 : 0,
      legalBalls: 10,
      commentary: isWicket ? "OUT! Bowled!" : "FOUR!",
    },
  };
}

class MemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

describe("B1 wicket push notifications", () => {
  it("skips non-wicket deliveries", async () => {
    const claimBall = vi.fn();
    const res = await notifyWicket(makeBall({ isWicket: false }), {
      claimBall,
      listSubscriptions: async () => [],
      send: async () => {},
      removeSubscription: async () => {},
    });
    expect(res.status).toBe("skipped-not-wicket");
    expect(claimBall).not.toHaveBeenCalled();
  });

  it("sends once per wicket ball, deduplicates repeats, and prunes dead 410 subscriptions", async () => {
    const claimed = new Set<string>();
    const subs: StoredSubscription[] = [
      { id: "s1", endpoint: "https://push.example/1", p256dh: "k".repeat(24), auth: "a".repeat(12) },
      { id: "s2", endpoint: "https://push.example/2", p256dh: "m".repeat(24), auth: "b".repeat(12) },
    ];
    const removed: string[] = [];
    const send = vi.fn(async (sub: StoredSubscription) => {
      if (sub.id === "s2") {
        const err = new Error("Gone") as Error & { statusCode: number };
        err.statusCode = 410;
        throw err;
      }
    });

    const deps = {
      claimBall: async (matchId: string, seq: number) => {
        const key = `${matchId}:${seq}`;
        if (claimed.has(key)) return false;
        claimed.add(key);
        return true;
      },
      listSubscriptions: async () => subs,
      send,
      removeSubscription: async (id: string) => {
        removed.push(id);
      },
    };

    const wicket = makeBall({ seq: 42, isWicket: true });
    const first = await notifyWicket(wicket, deps);
    const second = await notifyWicket(wicket, deps);

    expect(first).toEqual({ status: "sent", sent: 1, failed: 1, pruned: 1 });
    expect(second.status).toBe("skipped-duplicate");
    expect(removed).toEqual(["s2"]);
    expect(buildWicketPayload(wicket).tag).toBe("wicket-demo-42");
  });

  it("validates push subscription payloads and detects browser support", () => {
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: "https://push.example/sub",
        keys: { p256dh: "k".repeat(24), auth: "a".repeat(12) },
      }).success,
    ).toBe(true);
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: "http://insecure.example/sub",
        keys: { p256dh: "k".repeat(24), auth: "a".repeat(12) },
      }).success,
    ).toBe(false);

    expect(detectPushSupport({ isSecureContext: false, hasServiceWorker: true, hasPushManager: true, hasNotification: true })).toBe("insecure");
    expect(detectPushSupport({ isSecureContext: true, hasServiceWorker: false, hasPushManager: true, hasNotification: true })).toBe("unsupported");
    expect(detectPushSupport({ isSecureContext: true, hasServiceWorker: true, hasPushManager: true, hasNotification: true })).toBe("supported");
    expect(urlBase64ToUint8Array("AQID")).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe("B2 offline PWA scorecard cache", () => {
  it("stores newer snapshots only and rejects stale overwrites", () => {
    const store = new MemoryStore();
    const s1 = snapshotFromBalls([makeBall({ seq: 5 })])!;
    const s2 = snapshotFromBalls([makeBall({ seq: 8 })])!;
    expect(saveSnapshot(store, s1)).toBe(true);
    expect(saveSnapshot(store, s2)).toBe(true);
    expect(saveSnapshot(store, s1)).toBe(false);
    expect(loadSnapshot(store, "demo")?.seq).toBe(8);
    expect(loadSnapshot(store, "other")).toBeNull();
  });

  it("never classifies offline or stale snapshots as live", () => {
    const now = Date.now();
    const freshIso = new Date(now - 2_000).toISOString();
    const oldIso = new Date(now - 60_000).toISOString();
    expect(classifyFreshness({ connectionLive: true, online: true, persistedAt: freshIso, now })).toBe("live");
    expect(classifyFreshness({ connectionLive: true, online: true, persistedAt: oldIso, now })).toBe("stale");
    expect(classifyFreshness({ connectionLive: false, online: true, persistedAt: freshIso, now })).toBe("stale");
    expect(classifyFreshness({ connectionLive: true, online: false, persistedAt: freshIso, now })).toBe("offline");
    expect(ballLabel(makeBall({ isWicket: true }))).toBe("W");
  });

  it("computes current-innings striker, non-striker, and bowler figures accurately", () => {
    const priorInnings: BallEvent = {
      ...makeBall({ seq: 1, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 1, batter: "A. Sharma", bowler: "B. Kumar", runsBat: 6 },
    };
    const b1: BallEvent = {
      ...makeBall({ seq: 2, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 2, batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar", runsBat: 4, runsExtra: 0, extraType: null, isLegal: true, isWicket: false, wicketKind: null },
    };
    const b2Wide: BallEvent = {
      ...makeBall({ seq: 3, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 2, batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar", runsBat: 0, runsExtra: 1, extraType: "wide", isLegal: false, isWicket: false, wicketKind: null },
    };
    const b3Bye: BallEvent = {
      ...makeBall({ seq: 4, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 2, batter: "R. Iyer", nonStriker: "A. Sharma", bowler: "B. Kumar", runsBat: 0, runsExtra: 2, extraType: "bye", isLegal: true, isWicket: false, wicketKind: null },
    };
    const b4Runout: BallEvent = {
      ...makeBall({ seq: 5, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 2, batter: "R. Iyer", nonStriker: "A. Sharma", bowler: "B. Kumar", runsBat: 1, runsExtra: 0, extraType: null, isLegal: true, isWicket: true, wicketKind: "runout", dismissedBatter: "Other" },
    };
    const b5Wicket: BallEvent = {
      ...makeBall({ seq: 6, cycleId: 1 }),
      delivery: { ...makeBall().delivery, innings: 2, batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar", runsBat: 0, runsExtra: 0, extraType: null, isLegal: true, isWicket: true, wicketKind: "bowled", dismissedBatter: "A. Sharma" },
    };

    const snap = snapshotFromBalls([priorInnings, b1, b2Wide, b3Bye, b4Runout, b5Wicket])!;
    // Innings 1 ball (6 runs) must NOT leak into innings 2 stats
    expect(snap.strikerStats).toEqual({ runs: 4, balls: 2 });
    expect(snap.nonStrikerStats).toEqual({ runs: 1, balls: 2 });
    // Bowler: 4 legal balls (0.4), runs = 4 + 1 (wide) + 1 (runout) = 6 (2 byes excluded), wickets = 1 (runout excluded)
    expect(snap.bowlerStats).toEqual({ overs: "0.4", legalBalls: 4, runsConceded: 6, wickets: 1 });
  });
});

describe("B3 voice Ask the Match helpers", () => {
  it("detects speech APIs, normalises transcripts, and builds Ask API payloads", () => {
    const FakeCtor = class {};
    expect(getSpeechRecognitionCtor({})).toBeNull();
    expect(getSpeechRecognitionCtor({ webkitSpeechRecognition: FakeCtor })).toBe(FakeCtor);
    expect(hasSpeechSynthesis({})).toBe(false);
    expect(hasSpeechSynthesis({ speechSynthesis: {}, SpeechSynthesisUtterance: FakeCtor })).toBe(true);

    expect(normaliseTranscript("  who is the top scorer  ")).toBe("Who is the top scorer?");
    expect(normaliseTranscript("already a question?")).toBe("Already a question?");
    expect(buildAskBody("  top scorer? ")).toEqual({ question: "top scorer?" });
    expect(describeSpeechError("not-allowed")).toMatch(/microphone/i);
  });
});
