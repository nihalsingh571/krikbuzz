import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPredictionSchema, simulateActionSchema } from "@/lib/validation/match";
import { moderateChatMessage } from "@/server/ai/moderation";
import { signAuthToken } from "@/server/auth/jwt";
import { getChatRateLimiter, SlidingWindowRateLimiter } from "@/server/chat/rate-limit";
import {
  computePredictionScore,
  evaluatePredictionWindow,
  fromPrismaBucket,
  toPrismaBucket,
} from "@/server/predictions/service";
import { GET as getBalls } from "@/app/api/matches/[id]/balls/route";
import { POST as postChat } from "@/app/api/matches/[id]/chat/route";
import { POST as postPrediction } from "@/app/api/matches/[id]/predictions/route";
import { POST as postSimulate } from "@/app/api/matches/[id]/simulate/route";

let fanToken: string;

beforeAll(async () => {
  process.env.JWT_SECRET = "test-secret-for-phase4-tests-only-123456";
  fanToken = await signAuthToken({
    sub: "u_fan_1",
    email: "fan@example.com",
    name: "Test Fan",
    role: "FAN",
  });
});

beforeEach(() => {
  getChatRateLimiter().reset();
});

describe("chat sliding-window rate limiter (M5)", () => {
  it("allows 5 messages within 10s, rejects the 6th, and resets after the window", () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.check("u1", t0 + i * 1000).allowed).toBe(true);
    }
    const blocked = limiter.check("u1", t0 + 5000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    // Other users remain isolated
    expect(limiter.check("u2", t0 + 5000).allowed).toBe(true);

    // Window expires after 10s from the first message
    expect(limiter.check("u1", t0 + 10_001).allowed).toBe(true);
  });
});

describe("chat moderation local fallback (M5)", () => {
  it("allows clean cricket commentary and blocks abusive or spam messages", async () => {
    expect((await moderateChatMessage("What a yorker! Massive wicket!")).allowed).toBe(true);
    expect((await moderateChatMessage("6 runs coming this over?")).allowed).toBe(true);

    const abusive = await moderateChatMessage("You are an idiot bowler");
    expect(abusive.allowed).toBe(false);
    expect(abusive.source).toBe("local-filter");

    const spam = await moderateChatMessage("gooooooooooooooal");
    expect(spam.allowed).toBe(false);
  });
});

describe("prediction validation, window locking & scoring (M4)", () => {
  it("validates allowed buckets strictly", () => {
    expect(createPredictionSchema.safeParse({ innings: 1, over: 2, bucket: "0-5" }).success).toBe(true);
    expect(createPredictionSchema.safeParse({ innings: 2, over: 20, bucket: "11+" }).success).toBe(true);
    expect(createPredictionSchema.safeParse({ innings: 1, over: 2, bucket: "12-18" }).success).toBe(false);
    expect(createPredictionSchema.safeParse({ innings: 3, over: 1, bucket: "0-5" }).success).toBe(false);
  });

  it("maps wire buckets to Prisma enums and scores 10 / 3 / 0", () => {
    for (const b of ["0-5", "6-10", "11+"] as const) {
      expect(fromPrismaBucket(toPrismaBucket(b))).toBe(b);
    }
    expect(computePredictionScore("6-10", 8).points).toBe(10);
    expect(computePredictionScore("6-10", 5).points).toBe(3);
    expect(computePredictionScore("0-5", 14).points).toBe(0);
  });

  it("opens next over and locks current/past/future overs", () => {
    // Before ball 1: over 1 is open
    expect(evaluatePredictionWindow({ innings: 1, legalBalls: 0, phase: "live" }, 1, 1).open).toBe(true);
    // During over 1 (legalBalls = 3): over 1 locked, over 2 open, over 3 closed
    expect(evaluatePredictionWindow({ innings: 1, legalBalls: 3, phase: "live" }, 1, 1).open).toBe(false);
    expect(evaluatePredictionWindow({ innings: 1, legalBalls: 3, phase: "live" }, 1, 2).open).toBe(true);
    expect(evaluatePredictionWindow({ innings: 1, legalBalls: 3, phase: "live" }, 1, 3).open).toBe(false);
    // Wrong innings or completed match locked
    expect(evaluatePredictionWindow({ innings: 1, legalBalls: 3, phase: "live" }, 2, 2).open).toBe(false);
    expect(evaluatePredictionWindow({ innings: 2, legalBalls: 60, phase: "completed" }, 2, 11).open).toBe(false);
  });
});

describe("Phase 4 API route contracts & RBAC", () => {
  const ctx = { params: Promise.resolve({ id: "demo" }) };

  it("GET /api/matches/:id/balls rejects invalid negative since", async () => {
    const req = new Request("http://localhost/api/matches/demo/balls?since=-5");
    const res = await getBalls(req, ctx);
    expect(res.status).toBe(400);
  });

  it("POST /api/matches/:id/simulate enforces 401 unauthenticated and 403 for FAN", async () => {
    const unauth = await postSimulate(
      new Request("http://localhost/api/matches/demo/simulate", { method: "POST" }),
      ctx,
    );
    expect(unauth.status).toBe(401);

    const fanRes = await postSimulate(
      new Request("http://localhost/api/matches/demo/simulate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "pause" }),
      }),
      ctx,
    );
    expect(fanRes.status).toBe(403);
    expect(simulateActionSchema.safeParse({ action: "destroy" }).success).toBe(false);
  });

  it("POST /api/matches/:id/predictions enforces 401 and validates payload (400)", async () => {
    const unauth = await postPrediction(
      new Request("http://localhost/api/matches/demo/predictions", {
        method: "POST",
        body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
      }),
      ctx,
    );
    expect(unauth.status).toBe(401);

    const bad = await postPrediction(
      new Request("http://localhost/api/matches/demo/predictions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ innings: 1, over: 1, bucket: "99+" }),
      }),
      ctx,
    );
    expect(bad.status).toBe(400);
  });

  it("POST /api/matches/:id/chat enforces 401, 422 moderation, and 429 rate limit", async () => {
    const unauth = await postChat(
      new Request("http://localhost/api/matches/demo/chat", {
        method: "POST",
        body: JSON.stringify({ text: "hello" }),
      }),
      ctx,
    );
    expect(unauth.status).toBe(401);

    const blocked = await postChat(
      new Request("http://localhost/api/matches/demo/chat", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: "What an idiot shot" }),
      }),
      ctx,
    );
    expect(blocked.status).toBe(422);

    // Exhaust the remaining 4 slots of the 5/10s limiter directly, then verify HTTP 429
    const limiter = getChatRateLimiter();
    for (let i = 0; i < 4; i++) limiter.check("demo:u_fan_1");
    const limited = await postChat(
      new Request("http://localhost/api/matches/demo/chat", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: "Great match!" }),
      }),
      ctx,
    );
    expect(limited.status).toBe(429);
  });
});
