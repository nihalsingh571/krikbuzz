/**
 * Wire types shared by the WebSocket server, the REST history endpoint and the
 * browser client. Keep this file dependency-free so it can be imported anywhere.
 */

export type ExtraType = "wide" | "noball" | "bye" | "legbye";
export type WicketKind = "bowled" | "caught" | "lbw" | "runout" | "stumped";

export interface Delivery {
  innings: 1 | 2;
  /** 0-based over number the ball was bowled in. */
  over: number;
  /** 1-based count of legal balls in this over *after* this delivery (wides/no-balls do not advance it). */
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  /** Runs credited to the batter off the bat. */
  runsBat: number;
  /** Extra runs (wide/no-ball penalty + byes/leg-byes). */
  runsExtra: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketKind: WicketKind | null;
  dismissedBatter: string | null;
  /** Innings total after this ball. */
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  commentary: string;
}

/** The mandatory realtime event. `seq` is per match, strictly increasing, never reset. */
export interface BallEvent {
  type: "ball";
  seq: number;
  matchId: string;
  cycleId: number;
  delivery: Delivery;
  /** ISO timestamp of when the row was committed to Postgres. */
  persistedAt: string;
}

export interface ChatEvent {
  type: "chat";
  matchId: string;
  id: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface CommentaryEvent {
  type: "commentary";
  matchId: string;
  seq: number;
  commentary: string;
  source: "ai" | "deterministic";
}

/** Anything that flows through Redis/hub for a match. */
export type MatchEvent = BallEvent | ChatEvent | CommentaryEvent;

/** Control frames sent by the server. */
export type ServerControl =
  | { type: "hello"; matchId: string; since: number; serverTime: string }
  | { type: "replay-complete"; lastSeq: number; replayed: number }
  | { type: "ping"; t: number }
  | { type: "error"; code: string; message: string };

export type ServerMessage = MatchEvent | ServerControl;
