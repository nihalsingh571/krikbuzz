import type { MatchFacts } from "./facts";

export interface InningsSummaryOutput {
  highlights: [string, string, string];
  source: "deterministic" | "ai";
}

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
