/**
 * Sliding-window rate limiter enforcing the mandatory chat limit:
 * maximum 5 messages per user per 10 seconds -> HTTP 429.
 *
 * Uses an in-process per-user timestamp ring for deterministic local/test
 * behavior and as a safe fallback when Redis is unavailable.
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests = 5,
    private readonly windowMs = 10_000,
  ) {}

  check(key: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0];
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, oldest + this.windowMs - now),
      };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterMs: 0,
    };
  }

  reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

const g = globalThis as unknown as { __krikbuzzChatLimiter?: SlidingWindowRateLimiter };

export function getChatRateLimiter(): SlidingWindowRateLimiter {
  if (!g.__krikbuzzChatLimiter) {
    g.__krikbuzzChatLimiter = new SlidingWindowRateLimiter(5, 10_000);
  }
  return g.__krikbuzzChatLimiter;
}
