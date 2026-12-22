import type { MatchFacts } from "./facts";

export type AskIntent =
  | "top_scorer"
  | "wickets_fallen"
  | "current_run_rate"
  | "required_run_rate"
  | "top_wicket_taker"
  | "last_over_runs"
  | "current_partnership"
  | "current_score"
  | "unsupported";

export interface AskAnswer {
  answer: string;
  intent: AskIntent;
  grounded: true;
  source: "deterministic" | "ai-fallback";
}

export function classifyIntent(question: string): AskIntent {
  const q = question.toLowerCase();

  if (/(top|highest|leading|most).*(scorer|run|batter|batsman)|who (scored|has) (the )?most runs/.test(q)) {
    return "top_scorer";
  }
  if (/(most|top|leading|highest).*(wicket|bowler)|who took (the )?most wickets|best bowler/.test(q)) {
    return "top_wicket_taker";
  }
  if (/required run rate|\brrr\b|need.*run rate/.test(q)) {
    return "required_run_rate";
  }
  if (/current run rate|run rate|\bcrr\b|scoring rate/.test(q)) {
    return "current_run_rate";
  }
  if (/(last|previous|recent) over|runs in the last over/.test(q)) {
    return "last_over_runs";
  }
  if (/partnership|stand\b|together/.test(q)) {
    return "current_partnership";
  }
  if (/how many wickets|wickets? (have )?fallen|wickets? down|wickets? lost/.test(q)) {
    return "wickets_fallen";
  }
  if (/\bscore\b|how many runs|overs?\b|status/.test(q)) {
    return "current_score";
  }
  return "unsupported";
}

/**
 * Verifies that every numeric token appearing in a candidate AI-phrased answer
 * is actually present in the database-derived fact set.
 * Prevents hallucinated statistics from ever reaching the user.
 */
export function verifyNumericGrounding(candidate: string, allowedText: string): boolean {
  const extract = (s: string) => s.match(/\d+(?:\.\d+)?/g) ?? [];
  const allowed = new Set(extract(allowedText));
  const used = extract(candidate);
  return used.every((num) => allowed.has(num));
}

export function answerMatchQuestion(question: string, facts: MatchFacts): AskAnswer {
  const intent = classifyIntent(question);

  if (intent === "unsupported") {
    return {
      answer:
        "I can't answer that from the available match data. Try asking about the score, top scorer, wickets fallen, most wickets, current or required run rate, last over runs, or current partnership.",
      intent,
      grounded: true,
      source: "deterministic",
    };
  }

  if (facts.totalBallsRecorded === 0) {
    return {
      answer: "No deliveries have been recorded in this innings yet, so match statistics are not available yet.",
      intent,
      grounded: true,
      source: "deterministic",
    };
  }

  let answer: string;
  switch (intent) {
    case "top_scorer": {
      if (!facts.topScorer) {
        answer = "No batting data is recorded yet.";
      } else {
        const s = facts.topScorer;
        answer = `${s.name} is the top scorer with ${s.runs} runs off ${s.balls} balls (${s.fours} fours, ${s.sixes} sixes).`;
      }
      break;
    }
    case "top_wicket_taker": {
      if (!facts.topWicketTaker) {
        answer = "No bowler has taken a wicket yet in this innings.";
      } else {
        const w = facts.topWicketTaker;
        answer = `${w.name} has taken the most wickets with ${w.wickets} wicket${w.wickets === 1 ? "" : "s"} for ${w.runsConceded} runs.`;
      }
      break;
    }
    case "wickets_fallen": {
      answer = `${facts.wickets} wicket${facts.wickets === 1 ? " has" : "s have"} fallen so far (${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
      break;
    }
    case "current_run_rate": {
      answer = `The current run rate is ${facts.currentRunRate.toFixed(2)} runs per over (${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
      break;
    }
    case "required_run_rate": {
      if (facts.target === null || facts.requiredRunRate === null) {
        answer = "Required run rate is only available during an active second-innings chase.";
      } else {
        answer = `The required run rate is ${facts.requiredRunRate.toFixed(2)} runs per over to chase the target of ${facts.target}.`;
      }
      break;
    }
    case "last_over_runs": {
      if (!facts.lastOverRuns) {
        answer = "No over data is available yet.";
      } else {
        const o = facts.lastOverRuns;
        answer = `Over ${o.over} produced ${o.runs} run${o.runs === 1 ? "" : "s"} and ${o.wickets} wicket${o.wickets === 1 ? "" : "s"}.`;
      }
      break;
    }
    case "current_partnership": {
      if (!facts.currentPartnership) {
        answer = "Current partnership data is not available yet.";
      } else {
        const p = facts.currentPartnership;
        answer = `The current partnership between ${p.batters[0]} and ${p.batters[1]} is worth ${p.runs} run${p.runs === 1 ? "" : "s"} off ${p.balls} legal ball${p.balls === 1 ? "" : "s"}.`;
      }
      break;
    }
    case "current_score": {
      const chase = facts.target !== null ? ` (target ${facts.target})` : "";
      answer = `The score is ${facts.runs}/${facts.wickets} after ${facts.overs} overs${chase}, running at ${facts.currentRunRate.toFixed(2)} per over.`;
      break;
    }
  }

  return {
    answer,
    intent,
    grounded: true,
    source: "deterministic",
  };
}
