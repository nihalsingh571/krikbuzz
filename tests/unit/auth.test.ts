import { beforeAll, describe, expect, it } from "vitest";
import { signupSchema } from "@/lib/validation/auth";
import { requireAdmin, requireAuth } from "@/server/auth/guard";
import { signAuthToken, verifyAuthToken } from "@/server/auth/jwt";
import { hashPassword, verifyPassword } from "@/server/auth/password";

beforeAll(() => {
  process.env.JWT_SECRET = "test-secret-for-unit-tests-only-123456";
});

describe("password hashing", () => {
  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("SuperSecret1!");
    expect(hash).not.toBe("SuperSecret1!");
    expect(await verifyPassword("SuperSecret1!", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });
});

describe("signupSchema", () => {
  it("accepts valid fan signup payloads and normalizes email", () => {
    const parsed = signupSchema.parse({
      email: " Fan@Example.COM ",
      password: "Password123!",
      name: "Demo Fan",
    });
    expect(parsed.email).toBe("fan@example.com");
  });

  it("rejects client-supplied role (prevents privilege escalation)", () => {
    const result = signupSchema.safeParse({
      email: "hacker@example.com",
      password: "Password123!",
      name: "Not Admin",
      role: "ADMIN",
    });
    expect(result.success).toBe(false);
  });
});

describe("JWT & RBAC guards", () => {
  it("signs and verifies valid tokens", async () => {
    const token = await signAuthToken({
      sub: "u_1",
      email: "fan@example.com",
      name: "Fan",
      role: "FAN",
    });
    const claims = await verifyAuthToken(token);
    expect(claims).toMatchObject({ sub: "u_1", role: "FAN", email: "fan@example.com" });
  });

  it("rejects tampered tokens", async () => {
    const token = await signAuthToken({
      sub: "u_1",
      email: "fan@example.com",
      name: "Fan",
      role: "FAN",
    });
    await expect(verifyAuthToken(`${token}tampered`)).rejects.toThrow();
  });

  it("enforces Bearer auth and ADMIN role server-side", async () => {
    const noHeader = new Request("http://localhost/api/matches/demo/simulate", { method: "POST" });
    await expect(requireAuth(noHeader)).rejects.toMatchObject({ status: 401 });

    const fanToken = await signAuthToken({
      sub: "u_fan",
      email: "fan@example.com",
      name: "Fan",
      role: "FAN",
    });
    const fanReq = new Request("http://localhost/api/matches/demo/simulate", {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect((await requireAuth(fanReq)).role).toBe("FAN");
    await expect(requireAdmin(fanReq)).rejects.toMatchObject({ status: 403 });

    const adminToken = await signAuthToken({
      sub: "u_admin",
      email: "admin@example.com",
      name: "Admin",
      role: "ADMIN",
    });
    const adminReq = new Request("http://localhost/api/matches/demo/simulate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect((await requireAdmin(adminReq)).role).toBe("ADMIN");
  });
});
