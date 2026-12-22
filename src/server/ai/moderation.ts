/**
 * Deterministic fan-chat moderation filter (M5).
 *
 * Acts as both the zero-latency baseline check and the guaranteed fallback when
 * GEMINI_API_KEY is unset or the external AI provider fails/times out.
 * Blocked messages return HTTP 422.
 */
export interface ModerationResult {
  allowed: boolean;
  source: "local-filter" | "ai";
  reason?: string;
}

const BLOCKED_PATTERNS: readonly RegExp[] = [
  /\b(fuck|fucking|shit|bitch|bastard|asshole|dickhead|slut|whore)\b/i,
  /\b(kill yourself|kys|die idiot|hate speech|racial slur)\b/i,
  /\b(idiot|moron|loser|stupid)\b/i,
  /(.)\1{9,}/, // extreme repeated-character spam
];

export function moderateTextLocal(text: string): ModerationResult {
  const normalized = text.trim();
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        source: "local-filter",
        reason: "Message violates community guidelines (abusive or spam content).",
      };
    }
  }
  return { allowed: true, source: "local-filter" };
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  // Always run deterministic filter first — fast, zero-cost, and reliable.
  const local = moderateTextLocal(text);
  if (!local.allowed) return local;

  // Optional Gemini moderation hook can be layered here when GEMINI_API_KEY is set.
  // Failing open to the local filter keeps chat available during AI outages.
  return local;
}
