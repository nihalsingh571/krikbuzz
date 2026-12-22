/**
 * Browser speech helpers for Voice Ask the Match (B3).
 * Kept free of React so feature detection and transcript handling are unit-testable.
 */

/** Minimal shape of the (vendor-prefixed) Web Speech recognition API we rely on. */
export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(win: unknown): SpeechRecognitionCtor | null {
  if (!win || typeof win !== "object") return null;
  const w = win as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function hasSpeechSynthesis(win: unknown): boolean {
  return Boolean(
    win &&
      typeof win === "object" &&
      "speechSynthesis" in (win as object) &&
      "SpeechSynthesisUtterance" in (win as object),
  );
}

/** Normalises a raw recognition transcript into an Ask-API-ready question. */
export function normaliseTranscript(raw: string): string {
  let q = raw.replace(/\s+/g, " ").trim();
  if (!q) return "";
  q = q.charAt(0).toUpperCase() + q.slice(1);
  if (!/[?.!]$/.test(q)) q += "?";
  return q.slice(0, 400);
}

/** Builds the exact request body for POST /api/matches/:id/ask. */
export function buildAskBody(question: string): { question: string } {
  return { question: question.trim().slice(0, 400) };
}

/** Human-readable messages for SpeechRecognition error codes. */
export function describeSpeechError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was blocked. Allow the microphone or type your question instead.";
    case "no-speech":
      return "No speech was detected. Try again or type your question.";
    case "audio-capture":
      return "No microphone was found. Type your question instead.";
    case "network":
      return "Speech recognition needs a network connection. Type your question instead.";
    case "aborted":
      return "Listening stopped.";
    default:
      return "Voice input failed. Type your question instead.";
  }
}
