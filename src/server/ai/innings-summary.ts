import { z } from "zod";
import { buildFactsGroundingCorpus, verifyNumericGrounding } from "./ask";
import type { MatchFacts } from "./facts";
import { generateGeminiJson, isGeminiConfigured } from "./gemini";

export interface InningsSummaryOutput {
  highlights: [string, string, string];
  source: "deterministic" | "ai";
}

const aiSummarySchema = z.object({
  highlights: z.tuple([
    z.string().min(10).max(240),
    z.string().min(10).max(240),
    z.string().min(10).max(240),
  ]),
});

/**
 * Generates EXACTLY three grounded innings highlights (G2):
 *   1. Batting headline
 *   2. Bowling headline
 *   3. Match / tempo headline
 *
 * Uses only persisted database-derived statistics so the summary can never
 * invent numbers or player performances. Always available without an LLM.
 */
export function buildDeterministicInningsSummary(
  facts: MatchFacts,
  battingTeamName = "The batting side",
): InningsSummaryOutput {
  const battingLine = facts.topScorer
    ? `Batting highlight: ${facts.topScorer.name} led ${battingTeamName} with ${facts.topScorer.runs} off ${facts.topScorer.balls} balls (${facts.topScorer.fours}x4, ${facts.topScorer.sixes}x6).`
    : `Batting highlight: ${battingTeamName} finished on ${facts.runs}/${facts.wickets} after ${facts.overs} overs.`;

  const bowlingLine = facts.topWicketTaker
    ? `Bowling highlight: ${facts.topWicketTaker.name} spearheaded the attack with ${facts.topWicketTaker.wickets} wicket${facts.topWicketTaker.wickets === 1 ? "" : "s"} conceding ${facts.topWicketTaker.runsConceded} runs.`
    : `Bowling highlight: Disciplined bowling kept extras to ${facts.extras} despite taking no wickets.`;

  const matchLine =
    facts.target !== null
      ? `Match highlight: Chasing ${facts.target}, the innings reached ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.currentRunRate.toFixed(2)}, ${facts.fours + facts.sixes} boundaries).`
      : `Match highlight: Innings total of ${facts.runs}/${facts.wickets} in ${facts.overs} overs at ${facts.currentRunRate.toFixed(2)} RPO (${facts.fours} fours, ${facts.sixes} sixes, ${facts.extras} extras).`;

  return {
    highlights: [battingLine, bowlingLine, matchLine],
    source: "deterministic",
  };
}

/**
 * Gemini-powered 3-highlight innings summary (G2) with strict numeric grounding
 * and deterministic fallback.
 */
export async function generateInningsSummaryWithAi(
  facts: MatchFacts,
  battingTeamName = "The batting side",
  options?: { fetchImpl?: typeof fetch; apiKey?: string },
): Promise<InningsSummaryOutput> {
  const fallback = buildDeterministicInningsSummary(facts, battingTeamName);
  if (!isGeminiConfigured(options?.apiKey)) {
    return fallback;
  }

  const summaryPayload = JSON.stringify({
    battingTeam: battingTeamName,
    innings: facts.innings,
    runs: facts.runs,
    wickets: facts.wickets,
    overs: facts.overs,
    currentRunRate: Number(facts.currentRunRate.toFixed(2)),
    target: facts.target,
    fours: facts.fours,
    sixes: facts.sixes,
    extras: facts.extras,
    topScorer: facts.topScorer,
    topWicketTaker: facts.topWicketTaker,
  });

  const ai = await generateGeminiJson(
    {
      systemInstruction:
        "You are a cricket broadcast editor. Produce EXACTLY 3 concise, factually grounded innings highlights: (1) top batting performance, (2) top bowling performance, (3) overall innings tempo/match context. Use ONLY numbers and player names present in the provided JSON. Return ONLY JSON: {\"highlights\": [string, string, string]}.",
      userPrompt: `Innings facts JSON:\n${summaryPayload}`,
      maxOutputTokens: 240,
      temperature: 0.3,
      timeoutMs: 5_000,
      bucket: "summary",
      maxCallsPerMinute: 12,
      fetchImpl: options?.fetchImpl,
      apiKey: options?.apiKey,
    },
    aiSummarySchema,
  );

  if (!ai.ok) return fallback;

  const allowedCorpus = buildFactsGroundingCorpus(facts);
  const allGrounded = ai.data.highlights.every((line) =>
    verifyNumericGrounding(line, allowedCorpus),
  );
  if (!allGrounded) {
    return fallback;
  }

  return {
    highlights: [
      ai.data.highlights[0].trim(),
      ai.data.highlights[1].trim(),
      ai.data.highlights[2].trim(),
    ],
    source: "ai",
  };
}
