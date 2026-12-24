import { afterEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import type { BallEvent } from "@/lib/realtime/protocol";
import { GET as getPublicKey } from "@/app/api/push/public-key/route";
import { POST as postSubscribe } from "@/app/api/push/subscribe/route";
import {
  getVapidPublicKey,
  isPushConfigured,
  resetPushConfigForTests,
} from "@/server/push/web-push";
import {
  buildWicketPayload,
  notifyWicket,
  type StoredSubscription,
} from "@/server/push/wicket";

const ORIG_ENV = {
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
};

function restoreEnv() {
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetPushConfigForTests();
}

function makeBall(overrides: Partial<BallEvent> & { isWicket?: boolean } = {}): BallEvent {
  const isWicket = overrides.isWicket ?? true;
  return {
    type: "ball",
    seq: overrides.seq ?? 77,
    matchId: overrides.matchId ?? "demo",
    cycleId: overrides.cycleId ?? 2,
    persistedAt: new Date().toISOString(),
    delivery: {
      innings: 2,
      over: 11,
      ballInOver: 3,
      batter: "V. Kohli",
      nonStriker: "G. Maxwell",
      bowler: "J. Bumrah",
      runsBat: 0,
      runsExtra: 0,
      extraType: null,
      isLegal: true,
      isWicket,
      wicketKind: isWicket ? "caught" : null,
      dismissedBatter: isWicket ? "V. Kohli" : null,
      totalRuns: 108,
      totalWickets: 3,
      legalBalls: 69,
      commentary: isWicket ? "Caught at mid-off!" : "Dot ball.",
    },
  };
}

afterEach(() => {
  restoreEnv();
});

describe("B1 VAPID configuration & API routes", () => {
  it("reports disabled and rejects subscribe with 503 when VAPID env vars are missing", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    resetPushConfigForTests();

    expect(isPushConfigured()).toBe(false);
    expect(getVapidPublicKey()).toBeNull();

    const keyRes = getPublicKey();
    expect(keyRes.status).toBe(200);
    expect(keyRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await keyRes.json()).toEqual({ publicKey: null, enabled: false });

    const subRes = await postSubscribe(
      new Request("http://localhost/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: "https://push.example/sub",
          keys: { p256dh: "k".repeat(24), auth: "a".repeat(12) },
        }),
      }),
    );
    expect(subRes.status).toBe(503);
    const body = (await subRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe("PUSH_NOT_CONFIGURED");
  });

  it("enables push and trims whitespace when valid VAPID keys are configured", async () => {
    const keys = generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = `  ${keys.publicKey}\n`;
    process.env.VAPID_PRIVATE_KEY = ` ${keys.privateKey} `;
    process.env.VAPID_SUBJECT = "mailto:ops@krikbuzz.live";
    resetPushConfigForTests();

    expect(isPushConfigured()).toBe(true);
    expect(getVapidPublicKey()).toBe(keys.publicKey);

    const keyRes = getPublicKey();
    expect(await keyRes.json()).toEqual({
      publicKey: keys.publicKey,
      enabled: true,
    });
  });

  it("disables push safely without throwing when VAPID keys are malformed", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      process.env.VAPID_PUBLIC_KEY = "not-a-valid-vapid-key";
      process.env.VAPID_PRIVATE_KEY = "also-invalid";
      resetPushConfigForTests();

      expect(isPushConfigured()).toBe(false);
      expect(getVapidPublicKey()).toBeNull();
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe("B1 wicket notification delivery, deduplication, and error handling", () => {
  it("prunes 404/410 expired subscriptions, keeps transient 500 failures, and never throws", async () => {
    const subs: StoredSubscription[] = [
      { id: "ok", endpoint: "https://push.example/ok", p256dh: "a".repeat(24), auth: "1".repeat(12) },
      { id: "gone", endpoint: "https://push.example/gone", p256dh: "b".repeat(24), auth: "2".repeat(12) },
      { id: "missing", endpoint: "https://push.example/404", p256dh: "c".repeat(24), auth: "3".repeat(12) },
      { id: "temp", endpoint: "https://push.example/500", p256dh: "d".repeat(24), auth: "4".repeat(12) },
    ];
    const pruned: string[] = [];
    const claimed = new Set<string>();

    const deps = {
      claimBall: async (matchId: string, seq: number) => {
        const key = `${matchId}:${seq}`;
        if (claimed.has(key)) return false;
        claimed.add(key);
        return true;
      },
      listSubscriptions: async () => subs,
      send: async (sub: StoredSubscription) => {
        if (sub.id === "gone") throw Object.assign(new Error("Gone"), { statusCode: 410 });
        if (sub.id === "missing") throw Object.assign(new Error("Not Found"), { statusCode: 404 });
        if (sub.id === "temp") throw Object.assign(new Error("Upstream 500"), { statusCode: 500 });
      },
      removeSubscription: async (id: string) => {
        pruned.push(id);
      },
    };

    const ball = makeBall({ seq: 91, isWicket: true });
    const payload = buildWicketPayload(ball);
    expect(payload.title).toContain("V. Kohli");
    expect(payload.body).toContain("108/3");
    expect(payload.body).toContain("J. Bumrah");
    expect(payload.tag).toBe("wicket-demo-91");

    const res = await notifyWicket(ball, deps);
    expect(res).toEqual({ status: "sent", sent: 1, failed: 3, pruned: 2 });
    expect(pruned.sort()).toEqual(["gone", "missing"]);

    // Second invocation for the exact same wicket delivery is deduplicated
    const dup = await notifyWicket(ball, deps);
    expect(dup).toEqual({ status: "skipped-duplicate", sent: 0, failed: 0, pruned: 0 });
  });

  it("handles claimBall database errors safely without throwing", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await notifyWicket(makeBall({ seq: 92, isWicket: true }), {
        claimBall: async () => {
          throw new Error("DB connection timeout");
        },
        listSubscriptions: async () => [],
        send: async () => {},
        removeSubscription: async () => {},
      });
      expect(res.status).toBe("skipped-duplicate");
    } finally {
      errSpy.mockRestore();
    }
  });
});
