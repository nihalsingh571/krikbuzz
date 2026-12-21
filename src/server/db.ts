import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { __prisma?: PrismaClient };

/**
 * Lazy Prisma singleton.
 * Fails with a clear error only when a database-backed route is actually
 * invoked without DATABASE_URL configured, so local builds and unit tests stay green.
 */
export function getDb(): PrismaClient {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!g.__prisma) {
    // Prisma 7 requires passing datasource/adapter options explicitly or via prisma.config.ts.
    g.__prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return g.__prisma;
}
