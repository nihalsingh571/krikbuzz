import bcrypt from "bcryptjs";
import { getDb } from "../src/server/db";
import { createInitialEngineState } from "../src/server/cricket/engine";
import {
  DEMO_MATCH_ID,
  DEMO_MATCH_TITLE,
  DEMO_TEAMS,
  DEMO_VENUE,
  T20_OVERS_PER_INNINGS,
} from "../src/server/cricket/teams";

/**
 * Idempotent seed script:
 *   1. Seeds the ADMIN account strictly from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
 *   2. Ensures the `demo` T20 match and initial SimulatorState exist.
 *
 * Run with: node --env-file=.env.local node_modules/tsx/dist/cli.mjs prisma/seed.ts
 */
async function main() {
  const prisma = getDb();
  try {
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (adminEmail && adminPassword) {
      const passwordHash = await bcrypt.hash(adminPassword, 10);
      await prisma.user.upsert({
        where: { email: adminEmail },
        update: { role: "ADMIN", passwordHash },
        create: {
          email: adminEmail,
          name: "Match Admin",
          passwordHash,
          role: "ADMIN",
        },
      });
      console.log(`✓ Admin account ensured for ${adminEmail}`);
    } else {
      console.warn("! ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping admin seed.");
    }

    await prisma.match.upsert({
      where: { id: DEMO_MATCH_ID },
      update: {},
      create: {
        id: DEMO_MATCH_ID,
        title: DEMO_MATCH_TITLE,
        venue: DEMO_VENUE,
        teamA: DEMO_TEAMS[0].name,
        teamACode: DEMO_TEAMS[0].code,
        teamB: DEMO_TEAMS[1].name,
        teamBCode: DEMO_TEAMS[1].code,
        overs: T20_OVERS_PER_INNINGS,
        status: "LIVE",
      },
    });

    const initialState = createInitialEngineState(1, 20261222);
    await prisma.simulatorState.upsert({
      where: { matchId: DEMO_MATCH_ID },
      update: {},
      create: {
        matchId: DEMO_MATCH_ID,
        lastSeq: 0,
        cycleId: initialState.cycleId,
        cycleSeed: initialState.cycleSeed,
        intervalMs: 2500,
        status: "running",
        engineState: initialState as unknown as object,
      },
    });

    console.log(`✓ Demo match "${DEMO_MATCH_ID}" and simulator state ensured.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
