import type { BallEvent } from "@/lib/realtime/protocol";
import { verifyNumericGrounding } from "./ask";
import { generateGeminiContent, isGeminiConfigured } from "./gemini";

export interface CommentaryAiResult {
  commentary: string;
  source: "ai" | "deterministic";
}

/**
 * Generates one concise, contextual broadcast commentary line using Gemini (M6a),
 * strictly grounded in the persisted delivery data.
 *
 * Designed to run asynchronously post-commit so it NEVER blocks delivery
 * persistence or WebSocket fan-out. Falls back immediately to the ball's
 * deterministic commentary on any timeout, quota error, or hallucinated number.
 */
export async function generateBallCommentaryWithAi(
  ball: BallEvent,
  options?: { fetchImpl?: typeof fetch; apiKey?: string },
): Promise<CommentaryAiResult> {
  const fallback = ball.delivery.commentary;
  if (!isGeminiConfigured(options?.apiKey)) {
    return { commentary: fallback, source: "deterministic" };
  }

  const d = ball.delivery;
  const overLabel = `${d.over}.${d.ballInOver}`;
  const phase = d.over < 6 ? "powerplay" : d.over >= 16 ? "death overs" : "middle overs";

  const factsPayload = JSON.stringify({
    innings: d.innings,
    over: overLabel,
    phase,
    batter: d.batter,
    nonStriker: d.nonStriker,
    bowler: d.bowler,
    runsBat: d.runsBat,
    runsExtra: d.runsExtra,
    extraType: d.extraType,
    isWicket: d.isWicket,
    wicketKind: d.wicketKind,
    dismissedBatter: d.dismissedBatter,
    totalRuns: d.totalRuns,
    totalWickets: d.totalWickets,
  });

  const res = await generateGeminiContent({
    systemInstruction:
      "You are an energetic live T20 cricket TV commentator. Write ONE crisp, vivid commentary sentence (max 150 characters) describing ONLY this delivery using the provided JSON facts. Do NOT invent any speed, distance, shot count, or number absent from the JSON. Plain text only, no quotes or markdown.",
    userPrompt: `Delivery facts:\n${factsPayload}`,
    maxOutputTokens: 80,
    temperature: 0.6,
    timeoutMs: 6_000,
    bucket: "commentary",
    maxCallsPerMinute: 12,
    fetchImpl: options?.fetchImpl,
    apiKey: options?.apiKey,
  });

  if (!res.ok) {
    return { commentary: fallback, source: "deterministic" };
  }

  const line = res.text.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim();
  if (line.length < 10 || line.length > 220) {
    return { commentary: fallback, source: "deterministic" };
  }

  // Grounding check: allow exact numbers from delivery + total runs of this ball
  const allowedNumbers = `${factsPayload} ${d.runsBat + d.runsExtra} ${d.over + 1}`;
  if (!verifyNumericGrounding(line, allowedNumbers)) {
    return { commentary: fallback, source: "deterministic" };
  }

  return { commentary: line, source: "ai" };
}
