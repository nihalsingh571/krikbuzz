import type { Delivery, ExtraType, WicketKind } from "@/lib/realtime/protocol";
import { buildCommentary } from "./commentary";
import { createRng, hashSeed } from "./rng";
import { DEMO_TEAMS, MAX_WICKETS, T20_OVERS_PER_INNINGS } from "./teams";

export type MatchPhase = "live" | "innings_break" | "completed";

export interface EngineState {
  cycleId: number;
  cycleSeed: number;
  innings: 1 | 2;
  /** Index into DEMO_TEAMS for the batting side. */
  battingTeamIdx: 0 | 1;
  bowlingTeamIdx: 0 | 1;
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  /** 1st innings total + 1 (only defined in innings 2). */
  target: number | null;
  firstInningsRuns: number | null;
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
  bowlerIdx: number;
  /** Whether the previous ball was a no-ball, granting a free hit. */
  freeHit: boolean;
  phase: MatchPhase;
  result: string | null;
}

export interface AdvanceResult {
  delivery: Delivery;
  nextState: EngineState;
  inningsCompleted: boolean;
  matchCompleted: boolean;
}

export function createInitialEngineState(cycleId: number, cycleSeed: number): EngineState {
  // Alternate who bats first each cycle for variety.
  const first: 0 | 1 = cycleId % 2 === 1 ? 0 : 1;
  const second: 0 | 1 = first === 0 ? 1 : 0;
  return {
    cycleId,
    cycleSeed,
    innings: 1,
    battingTeamIdx: first,
    bowlingTeamIdx: second,
    totalRuns: 0,
    totalWickets: 0,
    legalBalls: 0,
    target: null,
    firstInningsRuns: null,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerIdx: 0,
    freeHit: false,
    phase: "live",
    result: null,
  };
}

export function startSecondInnings(prev: EngineState): EngineState {
  const first = prev.battingTeamIdx;
  const second = prev.bowlingTeamIdx;
  return {
    cycleId: prev.cycleId,
    cycleSeed: prev.cycleSeed,
    innings: 2,
    battingTeamIdx: second,
    bowlingTeamIdx: first,
    totalRuns: 0,
    totalWickets: 0,
    legalBalls: 0,
    target: prev.totalRuns + 1,
    firstInningsRuns: prev.totalRuns,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerIdx: 0,
    freeHit: false,
    phase: "live",
    result: null,
  };
}

const WICKET_KINDS: readonly WicketKind[] = ["caught", "bowled", "lbw", "runout", "stumped"];

/**
 * Pure, deterministic T20 delivery generator.
 *
 * Given `(state, seq)` it computes the exact next delivery and next state
 * without reading the clock, randomness, or the database.
 */
export function generateNextDelivery(state: EngineState, seq: number): AdvanceResult {
  const rng = createRng(hashSeed(state.cycleSeed, seq));
  const battingTeam = DEMO_TEAMS[state.battingTeamIdx];
  const bowlingTeam = DEMO_TEAMS[state.bowlingTeamIdx];

  const batter = battingTeam.batters[state.strikerIdx];
  const nonStriker = battingTeam.batters[state.nonStrikerIdx];
  const bowler = bowlingTeam.bowlers[state.bowlerIdx % bowlingTeam.bowlers.length];

  const over = Math.floor(state.legalBalls / 6);
  const currentBallInOver = state.legalBalls % 6;

  // Phase-aware scoring probabilities (powerplay / middle / death).
  const isPowerplay = over < 6;
  const isDeath = over >= 16;

  const roll = rng();
  let runsBat = 0;
  let runsExtra = 0;
  let extraType: ExtraType | null = null;
  let isLegal = true;
  let isWicket = false;
  let wicketKind: WicketKind | null = null;
  let dismissedBatter: string | null = null;

  const wicketProb = state.freeHit ? 0.008 : isDeath ? 0.075 : isPowerplay ? 0.048 : 0.045;
  const wideProb = 0.032;
  const noBallProb = 0.012;
  const byeProb = 0.01;
  const legByeProb = 0.016;

  if (roll < wideProb) {
    extraType = "wide";
    isLegal = false;
    runsExtra = rng() < 0.12 ? 2 : 1;
  } else if (roll < wideProb + noBallProb) {
    extraType = "noball";
    isLegal = false;
    runsExtra = 1;
    const hit = rng();
    runsBat = hit < 0.35 ? 0 : hit < 0.6 ? 1 : hit < 0.8 ? 4 : 6;
  } else if (roll < wideProb + noBallProb + byeProb) {
    extraType = "bye";
    runsExtra = rng() < 0.75 ? 1 : 2;
  } else if (roll < wideProb + noBallProb + byeProb + legByeProb) {
    extraType = "legbye";
    runsExtra = rng() < 0.8 ? 1 : 2;
  } else if (roll < wideProb + noBallProb + byeProb + legByeProb + wicketProb) {
    isWicket = true;
    // On a free hit only a run-out is legal under cricket laws.
    wicketKind = state.freeHit
      ? "runout"
      : WICKET_KINDS[Math.floor(rng() * WICKET_KINDS.length)];
    dismissedBatter =
      wicketKind === "runout" && rng() < 0.25 ? nonStriker : batter;
  } else {
    const scoreRoll = rng();
    if (isDeath) {
      if (scoreRoll < 0.22) runsBat = 0;
      else if (scoreRoll < 0.50) runsBat = 1;
      else if (scoreRoll < 0.64) runsBat = 2;
      else if (scoreRoll < 0.84) runsBat = 4;
      else runsBat = 6;
    } else if (isPowerplay) {
      if (scoreRoll < 0.36) runsBat = 0;
      else if (scoreRoll < 0.64) runsBat = 1;
      else if (scoreRoll < 0.74) runsBat = 2;
      else if (scoreRoll < 0.91) runsBat = 4;
      else runsBat = 6;
    } else {
      if (scoreRoll < 0.34) runsBat = 0;
      else if (scoreRoll < 0.70) runsBat = 1;
      else if (scoreRoll < 0.82) runsBat = 2;
      else if (scoreRoll < 0.84) runsBat = 3;
      else if (scoreRoll < 0.94) runsBat = 4;
      else runsBat = 6;
    }
  }

  const totalRuns = state.totalRuns + runsBat + runsExtra;
  const totalWickets = state.totalWickets + (isWicket ? 1 : 0);
  const legalBalls = state.legalBalls + (isLegal ? 1 : 0);
  const ballInOver = isLegal ? currentBallInOver + 1 : currentBallInOver;

  const commentary = buildCommentary({
    seq,
    batter,
    bowler,
    runsBat,
    runsExtra,
    extraType,
    isWicket,
    wicketKind,
    dismissedBatter,
    totalRuns,
    totalWickets,
  });

  const delivery: Delivery = {
    innings: state.innings,
    over,
    ballInOver,
    batter,
    nonStriker,
    bowler,
    runsBat,
    runsExtra,
    extraType,
    isLegal,
    isWicket,
    wicketKind,
    dismissedBatter,
    totalRuns,
    totalWickets,
    legalBalls,
    commentary,
  };

  // Update crease state for next delivery.
  let strikerIdx = state.strikerIdx;
  let nonStrikerIdx = state.nonStrikerIdx;
  let nextBatterIdx = state.nextBatterIdx;
  let bowlerIdx = state.bowlerIdx;

  if (isWicket && totalWickets < MAX_WICKETS && nextBatterIdx < battingTeam.batters.length) {
    if (dismissedBatter === nonStriker) {
      nonStrikerIdx = nextBatterIdx;
    } else {
      strikerIdx = nextBatterIdx;
    }
    nextBatterIdx += 1;
  }

  // Rotate strike on odd running totals (off the bat, byes, leg-byes).
  const runningTotal = runsBat + (extraType === "bye" || extraType === "legbye" ? runsExtra : 0);
  if (runningTotal % 2 === 1) {
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  }

  // End of over: rotate strike and switch bowler.
  if (isLegal && legalBalls % 6 === 0) {
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    bowlerIdx = (bowlerIdx + 1) % bowlingTeam.bowlers.length;
  }

  const maxLegalBalls = T20_OVERS_PER_INNINGS * 6;
  const targetChased = state.innings === 2 && state.target !== null && totalRuns >= state.target;
  const allOut = totalWickets >= MAX_WICKETS;
  const oversComplete = legalBalls >= maxLegalBalls;

  let inningsCompleted = false;
  let matchCompleted = false;
  let phase: MatchPhase = "live";
  let result: string | null = null;

  if (state.innings === 1 && (allOut || oversComplete)) {
    inningsCompleted = true;
    phase = "innings_break";
  } else if (state.innings === 2 && (targetChased || allOut || oversComplete)) {
    inningsCompleted = true;
    matchCompleted = true;
    phase = "completed";
    if (targetChased) {
      const wicketsLeft = MAX_WICKETS - totalWickets;
      result = `${battingTeam.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
    } else if (state.firstInningsRuns !== null && totalRuns === state.firstInningsRuns) {
      result = "Match tied";
    } else {
      const margin = (state.firstInningsRuns ?? 0) - totalRuns;
      result = `${bowlingTeam.name} won by ${margin} run${margin === 1 ? "" : "s"}`;
    }
  }

  const nextState: EngineState = {
    ...state,
    totalRuns,
    totalWickets,
    legalBalls,
    strikerIdx,
    nonStrikerIdx,
    nextBatterIdx,
    bowlerIdx,
    freeHit: extraType === "noball",
    phase,
    result,
  };

  return { delivery, nextState, inningsCompleted, matchCompleted };
}
