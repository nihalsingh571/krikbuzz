import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BallEvent } from "@/lib/realtime/protocol";
import { answerMatchQuestionWithAi } from "@/server/ai/ask";
import { generateBallCommentaryWithAi } from "@/server/ai/commentary-ai";
import { computeInningsFacts, type FactBall } from "@/server/ai/facts";
import {
  DEFAULT_GEMINI_MODEL,
  generateGeminiContent,
  resetGeminiClientState,
} from "@/server/ai/gemini";
import { generateInningsSummaryWithAi } from "@/server/ai/innings-summary";
import { moderateChatMessage } from "@/server/ai/moderation";

const FAKE_KEY = "test-gemini-key-never-real";

function mockGeminiOk(text: string): typeof fetch {
  return vi.fn(async () => {
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text }] } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
}

function sampleFacts() {
  const balls: FactBall[] = [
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
  ];
  return computeInningsFacts(balls);
}

function sampleBall(): BallEvent {
  return {
    type: "ball",
    seq: 2,
    matchId: "demo",
    cycleId: 1,
    persistedAt: new Date().toISOString(),
    delivery: {
      innings: 1,
      over: 0,
      ballInOver: 2,
      batter: "A. Sharma",
      nonStriker: "R. Iyer",
      bowler: "B. Kumar",
      runsBat: 6,
      runsExtra: 0,
      extraType: null,
      isLegal: true,
      isWicket: false,
      wicketKind: null,
      dismissedBatter: null,
      totalRuns: 10,
      totalWickets: 0,
      legalBalls: 2,
      commentary: "SIX! A. Sharma launches B. Kumar straight back over long-on!",
    },
  };
}

beforeEach(() => {
  resetGeminiClientState();
});

describe("Gemini client security, timeout, quota circuit breaker & errors", () => {
  it("sends API key strictly in x-goog-api-key header (never URL query) using verified model", async () => {
    const fetchMock = mockGeminiOk("OK");
    const res = await generateGeminiContent({
      systemInstruction: "sys",
      userPrompt: "hi",
      apiKey: FAKE_KEY,
      fetchImpl: fetchMock,
    });
    expect(res).toEqual({ ok: true, text: "OK", model: DEFAULT_GEMINI_MODEL });

    const [calledUrl, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(calledUrl)).toContain(DEFAULT_GEMINI_MODEL);
    expect(String(calledUrl)).not.toContain(FAKE_KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(FAKE_KEY);
  });

  it("handles timeout, 500 HTTP error, network failure, and 429 quota cooldown cleanly", async () => {
    const timeoutFetch = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    }) as unknown as typeof fetch;
    expect(
      await generateGeminiContent({
        systemInstruction: "s",
        userPrompt: "u",
        apiKey: FAKE_KEY,
        fetchImpl: timeoutFetch,
      }),
    ).toEqual({ ok: false, reason: "timeout" });

    const netFetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(
      await generateGeminiContent({
        systemInstruction: "s",
        userPrompt: "u",
        apiKey: FAKE_KEY,
        fetchImpl: netFetch,
      }),
    ).toEqual({ ok: false, reason: "network_error" });

    const quotaFetch = vi.fn(async () => new Response("{}", { status: 429 })) as unknown as typeof fetch;
    const first = await generateGeminiContent({
      systemInstruction: "s",
      userPrompt: "u",
      apiKey: FAKE_KEY,
      fetchImpl: quotaFetch,
    });
    expect(first).toEqual({ ok: false, reason: "quota", status: 429 });

    // Circuit breaker is now active: second call fails fast without hitting fetch!
    const second = await generateGeminiContent({
      systemInstruction: "s",
      userPrompt: "u",
      apiKey: FAKE_KEY,
      fetchImpl: quotaFetch,
    });
    expect(second).toEqual({ ok: false, reason: "cooldown" });
    expect(quotaFetch).toHaveBeenCalledTimes(1);
  });
});

describe("M5 Gemini chat moderation with deterministic fallback", () => {
  it("blocks subtle abuse via Gemini and allows clean banter", async () => {
    const blocked = await moderateChatMessage("Go back to where you came from, you are not welcome", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(JSON.stringify({ allowed: false, reason: "Harassment / hate speech" })),
    });
    expect(blocked).toEqual({ allowed: false, source: "ai", reason: "Harassment / hate speech" });

    const ok = await moderateChatMessage("What a cracking cover drive!", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(JSON.stringify({ allowed: true, reason: "" })),
    });
    expect(ok).toEqual({ allowed: true, source: "ai" });
  });

  it("falls back to local filter on invalid JSON or API failure", async () => {
    const res = await moderateChatMessage("Great bowling spell!", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk("not valid json {{{"),
    });
    expect(res).toEqual({ allowed: true, source: "local-filter" });
  });
});

describe("M6 Ask the Match Gemini grounding & hallucination guard", () => {
  const facts = sampleFacts();

  it("accepts grounded Gemini answers whose numbers match persisted facts", async () => {
    const res = await answerMatchQuestionWithAi("Who is leading the batting?", facts, {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(
        JSON.stringify({
          supported: true,
          answer: "A. Sharma leads the innings with 10 runs off 3 balls.",
        }),
      ),
    });
    expect(res.source).toBe("ai");
    expect(res.grounded).toBe(true);
    expect(res.answer).toContain("A. Sharma");
  });

  it("rejects hallucinated numbers and falls back to deterministic answer", async () => {
    const res = await answerMatchQuestionWithAi("Who is the top scorer?", facts, {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(
        JSON.stringify({
          supported: true,
          answer: "A. Sharma is the top scorer with 147 runs off 3 balls.",
        }),
      ),
    });
    expect(res.source).toBe("ai-fallback");
    expect(res.answer).toContain("10 runs");
    expect(res.answer).not.toContain("147");
  });

  it("falls back deterministically when Gemini returns 500", async () => {
    const res = await answerMatchQuestionWithAi("How many wickets have fallen?", facts, {
      apiKey: FAKE_KEY,
      fetchImpl: vi.fn(async () => new Response("err", { status: 500 })) as unknown as typeof fetch,
    });
    expect(res.source).toBe("ai-fallback");
    expect(res.answer).toContain("1 wicket");
  });
});

describe("M6a Gemini contextual ball commentary & G2 innings summary", () => {
  it("accepts grounded contextual commentary and rejects hallucinated speed/numbers", async () => {
    const ball = sampleBall();
    const ok = await generateBallCommentaryWithAi(ball, {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk("A. Sharma launches B. Kumar for 6 to take the score to 10/0!"),
    });
    expect(ok.source).toBe("ai");
    expect(ok.commentary).toContain("A. Sharma");

    const hallucinated = await generateBallCommentaryWithAi(ball, {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk("A. Sharma smashes a 148 km/h rocket for a 98 meter six!"),
    });
    expect(hallucinated.source).toBe("deterministic");
    expect(hallucinated.commentary).toBe(ball.delivery.commentary);
  });

  it("returns 3 grounded Gemini highlights for G2 and falls back on invalid count or hallucination", async () => {
    const facts = sampleFacts();
    const ok = await generateInningsSummaryWithAi(facts, "Mumbai Mavericks", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(
        JSON.stringify({
          highlights: [
            "A. Sharma sparked Mumbai Mavericks with 10 runs off 3 balls.",
            "B. Kumar struck back with 1 wicket conceding 10 runs.",
            "Innings stood at 10/1 after 0.3 overs with 1 four and 1 six.",
          ],
        }),
      ),
    });
    expect(ok.source).toBe("ai");
    expect(ok.highlights).toHaveLength(3);

    // Wrong highlight count (2 instead of 3) -> deterministic fallback
    const badCount = await generateInningsSummaryWithAi(facts, "Mumbai Mavericks", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(JSON.stringify({ highlights: ["Only one line here.", "Only two lines here."] })),
    });
    expect(badCount.source).toBe("deterministic");
    expect(badCount.highlights).toHaveLength(3);

    // Hallucinated number -> deterministic fallback
    const hallucinated = await generateInningsSummaryWithAi(facts, "Mumbai Mavericks", {
      apiKey: FAKE_KEY,
      fetchImpl: mockGeminiOk(
        JSON.stringify({
          highlights: [
            "A. Sharma hammered 88 runs off 3 balls.",
            "B. Kumar took 1 wicket for 10 runs.",
            "Score reached 10/1 in 0.3 overs.",
          ],
        }),
      ),
    });
    expect(hallucinated.source).toBe("deterministic");
    expect(hallucinated.highlights).toHaveLength(3);
  });
});
