import type { ExtraType, WicketKind } from "@/lib/realtime/protocol";
import { hashSeed } from "./rng";

export interface CommentaryInput {
  seq: number;
  batter: string;
  bowler: string;
  runsBat: number;
  runsExtra: number;
  extraType: ExtraType | null;
  isWicket: boolean;
  wicketKind: WicketKind | null;
  dismissedBatter: string | null;
  totalRuns: number;
  totalWickets: number;
}

const DOT_LINES = [
  "{bowler} hits a hard length, {batter} defends watchfully. No run.",
  "Tight line outside off from {bowler}, left alone by {batter}.",
  "{batter} punches it straight to cover, dot ball.",
  "Cramped for room, {batter} keeps it out safely.",
];

const SINGLE_LINES = [
  "{batter} works {bowler} down to fine leg for a single.",
  "Quick single to mid-on, {batter} rotates strike cleanly.",
  "Driven to long-off by {batter}, just one.",
  "Guided into the gap at backward point for one.",
];

const DOUBLE_LINES = [
  "Clipped through midwicket, {batter} rushes back for two.",
  "Good placement into the deep by {batter}, comfortable brace.",
  "Punched past extra cover, they push hard for a couple.",
];

const FOUR_LINES = [
  "FOUR! {batter} leans into the drive and threads cover cleanly.",
  "FOUR! Short from {bowler} and {batter} pulls it firmly to the rope.",
  "FOUR! Crisp flick off the pads by {batter}, races away to deep square.",
  "FOUR! Edged fine past slip, no chance for the keeper.",
];

const SIX_LINES = [
  "SIX! {batter} launches {bowler} straight back over long-on!",
  "SIX! Massive slog-sweep from {batter}, sails deep into the stands.",
  "SIX! Fraction too full from {bowler} and {batter} deposits it over midwicket.",
];

const WICKET_LINES: Record<WicketKind, readonly string[]> = {
  bowled: ["OUT! Bowled! {bowler} beats {dismissed} and rattles the timber."],
  caught: ["OUT! Caught! {dismissed} holes out trying to go big off {bowler}."],
  lbw: ["OUT! LBW! {bowler} traps {dismissed} right in front — finger goes up."],
  runout: ["OUT! Run out! Mix-up in the middle and {dismissed} is well short."],
  stumped: ["OUT! Stumped! {dismissed} dances down to {bowler} and is beaten in flight."],
};

function pick(lines: readonly string[], seq: number): string {
  return lines[hashSeed(seq, 17) % lines.length];
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/**
 * Deterministic, zero-latency commentary line generated from persisted delivery
 * facts only. Guarantees the delivery pipeline never blocks on an external LLM.
 */
export function buildCommentary(input: CommentaryInput): string {
  const vars = {
    batter: input.batter,
    bowler: input.bowler,
    dismissed: input.dismissedBatter ?? input.batter,
    score: `${input.totalRuns}/${input.totalWickets}`,
  };

  if (input.isWicket) {
    const kind = input.wicketKind ?? "caught";
    return `${interpolate(pick(WICKET_LINES[kind], input.seq), vars)} (${vars.score})`;
  }

  if (input.extraType === "wide") {
    return input.runsExtra > 1
      ? `Wide ball! Strays down leg, ${input.runsExtra} extras added.`
      : `Wide! ${input.bowler} drifts outside the tramline, extra ball to bowl.`;
  }

  if (input.extraType === "noball") {
    return input.runsBat >= 4
      ? `NO BALL + ${input.runsBat}! Free hit coming up after ${input.batter} punishes ${input.bowler}.`
      : `No ball from ${input.bowler} — overstepped! ${input.runsExtra + input.runsBat} run(s) added, free hit next.`;
  }

  if (input.extraType === "bye") {
    return `${input.runsExtra} bye(s)! Keeper misses it down the leg side.`;
  }

  if (input.extraType === "legbye") {
    return `${input.runsExtra} leg-bye(s), clips the pad and rolls away.`;
  }

  switch (input.runsBat) {
    case 0:
      return interpolate(pick(DOT_LINES, input.seq), vars);
    case 1:
      return interpolate(pick(SINGLE_LINES, input.seq), vars);
    case 2:
      return interpolate(pick(DOUBLE_LINES, input.seq), vars);
    case 3:
      return `Great running! ${input.batter} pushes it into the vast gap for three.`;
    case 4:
      return interpolate(pick(FOUR_LINES, input.seq), vars);
    case 6:
      return interpolate(pick(SIX_LINES, input.seq), vars);
    default:
      return `${input.runsBat} runs off ${input.bowler}.`;
  }
}
