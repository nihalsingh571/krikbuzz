"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, MessageSquare, Send } from "lucide-react";
import { loadSession, onAuthChange, type ClientSession } from "@/lib/auth/client";
import { useMatchStream } from "@/lib/realtime/use-match-stream";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEMO_MATCH_ID } from "@/server/cricket/teams";

export default function ChatPage() {
  const stream = useMatchStream(DEMO_MATCH_ID);
  const [session, setSession] = useState<ClientSession | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSession(loadSession());
    sync();
    return onAuthChange(sync);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!session || !text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ text: text.trim() }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(data.error?.message ?? `Message rejected (${res.status})`);
      }
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#35c9e8]">
            Fan Zone
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">Live Match Chat</h1>
          <p className="mt-1 text-sm text-[#93a1b5]">
            Realtime match-room chat · max 5 messages / 10s · automated moderation active.
          </p>
        </div>
        <StatusBadge
          tone={stream.connection === "live" ? "lime" : "muted"}
          label={stream.connection === "live" ? "Stream Live" : stream.connection}
          pulse={stream.connection === "live"}
        />
      </header>

      <section className="kb-card flex flex-col p-5 sm:p-6">
        <div
          aria-label="Chat messages"
          aria-live="polite"
          className="min-h-64 max-h-96 space-y-2.5 overflow-y-auto pr-1"
        >
          {stream.chat.length === 0 ? (
            <div className="flex h-56 flex-col items-center justify-center gap-2 text-center text-[#93a1b5]">
              <MessageSquare className="h-7 w-7 opacity-60" aria-hidden="true" />
              <p className="text-sm font-medium text-white">The stands are quiet</p>
              <p className="text-xs">Be the first to drop a reaction to the live over.</p>
            </div>
          ) : (
            stream.chat.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-white/8 bg-[#080b10]/70 px-3.5 py-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#35c9e8]">{m.userName}</span>
                  <time dateTime={m.createdAt} className="font-mono text-[#93a1b5]">
                    {new Date(m.createdAt).toLocaleTimeString()}
                  </time>
                </div>
                <p className="mt-1 text-sm text-white">{m.text}</p>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 border-t border-white/8 pt-4">
          {!session ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#93a1b5]">
              <span>Sign in to join the live fan chat.</span>
              <Link
                href="/login"
                className="rounded-lg bg-[#b7f34a] px-3.5 py-1.5 font-bold text-[#080b10]"
              >
                Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-2">
              <div className="flex gap-2">
                <label htmlFor="chat-input" className="sr-only">
                  Chat message
                </label>
                <input
                  id="chat-input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={300}
                  placeholder="React to the over..."
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#080b10] px-4 py-2.5 text-sm text-white placeholder:text-[#93a1b5]/60 focus:border-[#35c9e8]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#b7f34a] px-4 text-sm font-bold text-[#080b10] disabled:opacity-50"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                  Send
                </button>
              </div>
              {error && (
                <p role="alert" className="text-xs text-[#ff5c6c]">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
