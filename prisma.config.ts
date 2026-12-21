import { defineConfig } from "prisma/config";

/**
 * Prisma 7 configuration.
 * Migrations use DIRECT_URL (Supabase port 5432); runtime uses DATABASE_URL (6543).
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url:
      process.env.DIRECT_URL ??
      process.env.DATABASE_URL ??
      "postgresql://placeholder:placeholder@localhost:5432/krikbuzz",
  },
});
