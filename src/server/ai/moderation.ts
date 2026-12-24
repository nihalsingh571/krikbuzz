import { z } from "zod";
import { generateGeminiJson, isGeminiConfigured } from "./gemini";

/**
 * Fan-chat moderation (M5):
 * 1. Deterministic local filter runs first (0ms, zero-cost, catches explicit slurs/spam).
 * 2. Gemini AI moderation checks subtle abuse, harassment, hate speech, threats,
 *    or inappropriate content when `GEMINI_API_KEY` is configured.
 * 3. Any Gemini failure, timeout, or quota error safely falls back to the local
 *    filter result so chat stays available.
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

const aiModerationSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().max(180).nullable().optional(),
});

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

export async function moderateChatMessage(
  text: string,
  options?: { fetchImpl?: typeof fetch; apiKey?: string },
): Promise<ModerationResult> {
  // Layer 1: deterministic local filter
  const local = moderateTextLocal(text);
  if (!local.allowed) return local;

  // Layer 2: Gemini AI moderation (when configured)
  if (!isGeminiConfigured(options?.apiKey)) return local;

  const ai = await generateGeminiJson(
    {
      systemInstruction:
        "You are a strict live sports fan-chat moderator. Allow enthusiastic cricket banter, cheering, and normal match opinions. Block abuse, harassment, hate speech, threats, profanity, slurs, phishing/scam links, or spam. Return ONLY JSON: {\"allowed\": boolean, \"reason\": string}.",
      userPrompt: `Moderate this fan chat message:\n${JSON.stringify(text)}`,
      maxOutputTokens: 100,
      temperature: 0,
      timeoutMs: 6_000,
      bucket: "moderation",
      maxCallsPerMinute: 30,
      fetchImpl: options?.fetchImpl,
      apiKey: options?.apiKey,
    },
    aiModerationSchema,
  );

  if (!ai.ok) {
    // Graceful fallback to deterministic filter on timeout/quota/network/invalid JSON
    return local;
  }

  if (!ai.data.allowed) {
    return {
      allowed: false,
      source: "ai",
      reason: ai.data.reason?.trim() || "Message blocked by AI moderation.",
    };
  }

  return { allowed: true, source: "ai" };
}
