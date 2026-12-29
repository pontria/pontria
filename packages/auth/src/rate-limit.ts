export type RateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export class FixedWindowLimiter {
  private readonly buckets = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    if (!Number.isInteger(max) || max < 1)
      throw new Error("Rate limit max must be a positive integer");
    if (!Number.isFinite(windowMs) || windowMs < 1)
      throw new Error("Rate limit window must be positive");
  }

  check(key: string): RateLimitDecision {
    const current = this.now();
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= current) {
      this.prune(current);
      this.buckets.set(key, { count: 1, resetAt: current + this.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, this.max - 1),
        retryAfterSeconds: 0,
      };
    }
    if (bucket.count >= this.max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((bucket.resetAt - current) / 1000),
        ),
      };
    }
    bucket.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.max - bucket.count),
      retryAfterSeconds: 0,
    };
  }

  private prune(now: number) {
    if (this.buckets.size < 1024) return;
    for (const [key, bucket] of this.buckets)
      if (bucket.resetAt <= now) this.buckets.delete(key);
  }
}

export function rateLimitConfig() {
  const rawMax = process.env.HA_AUTH_RATE_LIMIT_MAX?.trim();
  const rawWindow = process.env.HA_AUTH_RATE_LIMIT_WINDOW_SECONDS?.trim();
  const max = rawMax ? Number(rawMax) : 10;
  const windowSeconds = rawWindow ? Number(rawWindow) : 60;
  return {
    max: Number.isInteger(max) && max >= 1 && max <= 1000 ? max : 10,
    windowMs:
      Number.isFinite(windowSeconds) &&
      windowSeconds >= 1 &&
      windowSeconds <= 3600
        ? windowSeconds * 1000
        : 60_000,
  };
}
