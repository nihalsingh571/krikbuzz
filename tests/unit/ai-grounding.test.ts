import { describe, expect, it } from "vitest";
import { answerMatchQuestion, verifyNumericGrounding } from "@/server/ai/ask";
import { computeInningsFacts, type FactBall } from "@/server/ai/facts";
import { buildDeterministicInningsSummary } from "@/server/ai/innings-summary";
import { POST as postAsk } from "@/app/api/matches/[id]/ask/route";

function sampleBalls(): FactBall[] {
  return [
    {
      seq: 1, innings: 1, over: 0, ballInOver: 1,
      batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar",
      runsBat: 4, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 4, totalWickets: 0, legalBalls: 1,
    },
    {
      seq: 2, innings: 1, over: 0, ballInOver: 2,
      batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar",
      runsBat: 6, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 10, totalWickets: 0, legalBalls: 2,
    },
    {
      seq: 3, innings: 1, over: 0, ballInOver: 3,
      batter: "A. Sharma", nonStriker: "R. Iyer", bowler: "B. Kumar",
      runsBat: 0, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: true, wicketKind: "bowled", dismissedBatter: "A. Sharma",
      totalRuns: 10, totalWickets: 1, legalBalls: 3,
    },
    {
      seq: 4, innings: 1, over: 0, ballInOver: 4,
      batter: "S. Nair", nonStriker: "R. Iyer", bowler: "B. Kumar",
      runsBat: 2, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 12, totalWickets: 1, legalBalls: 4,
    },
    {
      seq: 5, innings: 1, over: 0, ballInOver: 5,
      batter: "S. Nair", nonStriker: "R. Iyer", bowler: "B. Kumar",
      runsBat: 1, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 13, totalWickets: 1, legalBalls: 5,
    },
    {
      seq: 6, innings: 1, over: 0, ballInOver: 6,
      batter: "R. Iyer", nonStriker: "S. Nair", bowler: "B. Kumar",
      runsBat: 0, runsExtra: 1, extraType: "legbye", isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 14, totalWickets: 1, legalBalls: 6,
    },
    {
      seq: 7, innings: 1, over: 1, ballInOver: 1,
      batter: "R. Iyer", nonStriker: "S. Nair", bowler: "S. Ahmed",
      runsBat: 4, runsExtra: 0, extraType: null, isLegal: true,
      isWicket: false, wicketKind: null, dismissedBatter: null,
      totalRuns: 18, totalWickets: 1, legalBalls: 7,
    },
  ];
}

describe("grounded Ask the Match (M6)", () => {
  const facts = computeInningsFacts(sampleBalls());

  it("computes accurate facts including excluding leg-byes from bowler runs", () => {
    expect(facts.runs).toBe(18);
    expect(facts.wickets).toBe(1);
    expect(facts.overs).toBe("1.1");
    expect(facts.topScorer).toEqual({ name: "A. Sharma", runs: 10, balls: 3, fours: 1, sixes: 1 });
    expect(facts.topWicketTaker).toEqual({
      name: "B. Kumar",
      wickets: 1,
      runsConceded: 13, // 14 minus 1 leg-bye
      legalBalls: 6,
    });
    expect(facts.lastOverRuns).toEqual({ over: 1, runs: 14, wickets: 1 });
    expect(facts.currentPartnership).toMatchObject({ runs: 8, balls: 4 });
  });

  it("answers all supported match intents strictly from computed facts", () => {
    expect(answerMatchQuestion("Who is the top scorer?", facts).answer).toContain("A. Sharma");
    expect(answerMatchQuestion("Who is the top scorer?", facts).answer).toContain("10 runs");
    expect(answerMatchQuestion("How many wickets have fallen?", facts).answer).toContain("1 wicket");
    expect(answerMatchQuestion("What is the current run rate?", facts).answer).toContain(
      facts.currentRunRate.toFixed(2),
    );
    expect(answerMatchQuestion("Who took the most wickets?", facts).answer).toContain("B. Kumar");
    expect(answerMatchQuestion("How many runs were scored in the last over?", facts).answer).toContain("14 runs");
    expect(answerMatchQuestion("What is the current partnership?", facts).answer).toContain("8 runs");
    expect(answerMatchQuestion("What is the current score?", facts).answer).toContain("18/1");
  });

  it("refuses unsupported questions honestly", () => {
    const res = answerMatchQuestion("What will the weather be tomorrow?", facts);
    expect(res.intent).toBe("unsupported");
    expect(res.answer).toMatch(/can't answer/i);
  });

  it("handles empty innings gracefully", () => {
    const empty = computeInningsFacts([]);
    const res = answerMatchQuestion("Who is the top scorer?", empty);
    expect(res.answer).toMatch(/no deliveries/i);
  });

  it("catches hallucinated numbers via verifyNumericGrounding", () => {
    expect(verifyNumericGrounding("A. Sharma scored 10 runs off 3 balls.", "10 3 18 1")).toBe(true);
    expect(verifyNumericGrounding("A. Sharma scored 99 runs off 3 balls.", "10 3 18 1")).toBe(false);
  });

  it("POST /api/matches/:id/ask validates short/invalid questions with 400", async () => {
    const res = await postAsk(
      new Request("http://localhost/api/matches/demo/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "?" }),
      }),
      { params: Promise.resolve({ id: "demo" }) },
    );
    expect(res.status).toBe(400);
  });
});

describe("AI innings summary (G2)", () => {
  it("generates exactly 3 grounded highlights covering batting, bowling, and match summary", () => {
    const facts = computeInningsFacts(sampleBalls());
    const summary = buildDeterministicInningsSummary(facts, "Mumbai Mavericks");
    expect(summary.highlights).toHaveLength(3);
    expect(summary.source).toBe("deterministic");
    expect(summary.highlights[0]).toContain("A. Sharma");
    expect(summary.highlights[1]).toContain("B. Kumar");
    expect(summary.highlights[2]).toContain("18/1");
  });
});
