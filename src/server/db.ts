import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { __prisma?: PrismaClient };

/**
 * Lazy Prisma 7 singleton backed by the PostgreSQL driver adapter (`PrismaPg`).
 * Uses `DATABASE_URL` (Supabase Transaction Pooler, port 6543) at runtime and
 * fails with a clear error only when invoked without `DATABASE_URL` configured,
 * keeping builds and database-free unit tests green.
 */
export function getDb(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!g.__prisma) {
    const adapter = new PrismaPg({ connectionString });
    g.__prisma = new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return g.__prisma;
}
