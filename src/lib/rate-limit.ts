export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, Bucket>();
  private lastCleanup = Date.now();

  constructor(options: { maxRequests: number; windowMs: number }) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    if (now - this.lastCleanup < this.windowMs && this.buckets.size < 500) {
      return;
    }
    this.lastCleanup = now;
    for (const [key, bucket] of this.buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        this.buckets.delete(key);
      }
    }
  }

  private getActiveTimestamps(key: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(key);
    if (!bucket) return [];
    const active = bucket.timestamps.filter((ts) => ts > cutoff);
    bucket.timestamps = active;
    if (active.length === 0) {
      this.buckets.delete(key);
    }
    return active;
  }

  /**
   * Checks whether the key is currently allowed WITHOUT consuming a slot.
   * Useful for login brute-force tracking where only failed attempts count.
   */
  check(key: string, now = Date.now()): RateLimitResult {
    this.prune(now);
    const active = this.getActiveTimestamps(key, now);
    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1000, this.windowMs - (now - oldest));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  /**
   * Records an event against the key (e.g., a failed login attempt).
   */
  record(key: string, now = Date.now()): RateLimitResult {
    this.prune(now);
    const active = this.getActiveTimestamps(key, now);
    active.push(now);
    this.buckets.set(key, { timestamps: active });
    const allowed = active.length < this.maxRequests;
    const oldest = active[0] ?? now;
    const retryAfterSeconds = allowed
      ? 0
      : Math.ceil(Math.max(1000, this.windowMs - (now - oldest)) / 1000);
    return {
      allowed,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds,
    };
  }

  /**
   * Atomically checks and consumes a slot if allowed.
   */
  consume(key: string, now = Date.now()): RateLimitResult {
    const status = this.check(key, now);
    if (!status.allowed) {
      return status;
    }
    const active = this.getActiveTimestamps(key, now);
    active.push(now);
    this.buckets.set(key, { timestamps: active });
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

// Max 5 failed login attempts per 15 minutes per IP.
export const loginRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 5,
  windowMs: 15 * 60 * 1000,
});

// Max 20 new uncached AI calls per minute globally (single-user quota protection).
export const aiSearchRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60 * 1000,
});

// Separate lightweight quota for live spelling-correction suggestions (30/min).
export const spellSuggestRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

// Quiz AI generation & evaluation rate limit (25 calls/min).
export const quizAiRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 25,
  windowMs: 60 * 1000,
});

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local-client";
}
