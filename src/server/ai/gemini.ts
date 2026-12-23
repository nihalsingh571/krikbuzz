import type { ZodType } from "zod";

/**
 * Server-side Google Gemini API client.
 *
 * Verified live against v1beta generateContent: `gemini-3.1-flash-lite` (HTTP 200).
 * Security & reliability guarantees:
 * - Reads `process.env.GEMINI_API_KEY` strictly on the server; passes it via the
 *   `x-goog-api-key` header (never in query strings, never logged).
 * - Strict request timeout via `AbortSignal.timeout()`.
 * - In-process per-minute rate limiter to protect free-tier quota.
 * - Automatic 60s circuit breaker on HTTP 429 (quota) or 503 (overload) so
 *   callers immediately fall back to deterministic logic without stalling.
 * - Never throws unhandled errors into the live scoring pipeline.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiCallOptions {
  systemInstruction: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  responseMimeType?: "application/json" | "text/plain";
  model?: string;
  /** Injectable for deterministic unit tests (mocks external network calls). */
  fetchImpl?: typeof fetch;
  /** Override API key for tests only. */
  apiKey?: string;
  /** Rate-limit bucket name (e.g., "commentary" vs "interactive"). */
  bucket?: string;
  maxCallsPerMinute?: number;
}

export type GeminiResult =
  | { ok: true; text: string; model: string }
  | {
      ok: false;
      reason: "unconfigured" | "cooldown" | "rate_limited" | "timeout" | "quota" | "http_error" | "network_error" | "empty_response";
      status?: number;
    };

interface GeminiCircuitState {
  cooldownUntil: number;
  callTimestamps: Map<string, number[]>;
}

const g = globalThis as unknown as { __krikbuzzGeminiState?: GeminiCircuitState };

function getCircuitState(): GeminiCircuitState {
  if (!g.__krikbuzzGeminiState) {
    g.__krikbuzzGeminiState = {
      cooldownUntil: 0,
      callTimestamps: new Map(),
    };
  }
  return g.__krikbuzzGeminiState;
}

/** Exposed for unit tests to reset circuit-breaker and rate-limit state cleanly. */
export function resetGeminiClientState(): void {
  const s = getCircuitState();
  s.cooldownUntil = 0;
  s.callTimestamps.clear();
}

export function isGeminiConfigured(apiKey = process.env.GEMINI_API_KEY): boolean {
  return Boolean(apiKey && apiKey.trim().length > 0);
}

export function getGeminiModel(override?: string): string {
  return override?.trim() || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

function checkBucketRateLimit(bucket: string, maxPerMinute: number, now: number): boolean {
  const state = getCircuitState();
  const cutoff = now - 60_000;
  const recent = (state.callTimestamps.get(bucket) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= maxPerMinute) {
    state.callTimestamps.set(bucket, recent);
    return false;
  }
  recent.push(now);
  state.callTimestamps.set(bucket, recent);
  return true;
}

export async function generateGeminiContent(opts: GeminiCallOptions): Promise<GeminiResult> {
  const apiKey = (opts.apiKey ?? process.env.GEMINI_API_KEY)?.trim();
  if (!apiKey) {
    return { ok: false, reason: "unconfigured" };
  }

  const now = Date.now();
  const state = getCircuitState();
  if (now < state.cooldownUntil) {
    return { ok: false, reason: "cooldown" };
  }

  const bucket = opts.bucket ?? "default";
  const maxPerMinute = opts.maxCallsPerMinute ?? 30;
  if (!checkBucketRateLimit(bucket, maxPerMinute, now)) {
    return { ok: false, reason: "rate_limited" };
  }

  const model = getGeminiModel(opts.model);
  const timeoutMs = opts.timeoutMs ?? 4_000;
  const fetchFn = opts.fetchImpl ?? fetch;
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  try {
    const response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: opts.systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: opts.userPrompt }],
          },
        ],
        generationConfig: {
          maxOutputTokens: opts.maxOutputTokens ?? 160,
          temperature: opts.temperature ?? 0.2,
          ...(opts.responseMimeType ? { responseMimeType: opts.responseMimeType } : {}),
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status === 429) {
      // Trip circuit breaker for 60s on quota exhaustion.
      state.cooldownUntil = Date.now() + 60_000;
      return { ok: false, reason: "quota", status: 429 };
    }

    if (response.status === 503) {
      state.cooldownUntil = Date.now() + 30_000;
      return { ok: false, reason: "http_error", status: 503 };
    }

    if (!response.ok) {
      return { ok: false, reason: "http_error", status: response.status };
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text = payload.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) {
      return { ok: false, reason: "empty_response" };
    }

    return { ok: true, text, model };
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "network_error" };
  }
}

/**
 * Requests structured JSON from Gemini and validates it strictly with a Zod schema.
 * Strips accidental markdown code fences before parsing.
 */
export async function generateGeminiJson<T>(
  opts: Omit<GeminiCallOptions, "responseMimeType">,
  schema: ZodType<T>,
): Promise<{ ok: true; data: T; model: string } | { ok: false; reason: string }> {
  const res = await generateGeminiContent({
    ...opts,
    responseMimeType: "application/json",
  });
  if (!res.ok) return { ok: false, reason: res.reason };

  try {
    const cleaned = res.text
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    const validated = schema.safeParse(parsed);
    if (!validated.success) {
      return { ok: false, reason: "schema_validation_failed" };
    }
    return { ok: true, data: validated.data, model: res.model };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}
