export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  reset(key?: string): void;
}

export function getClientKey(
  userId: string | null | undefined,
  ip: string | null | undefined,
): string {
  const normalizedUser = userId?.trim();
  if (normalizedUser) {
    return `user:${normalizedUser}`;
  }
  const normalizedIp = ip?.trim();
  return `ip:${normalizedIp || "unknown"}`;
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const { limit, windowMs, now = Date.now } = options;

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new RangeError("Rate limit must be a positive integer");
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("Rate limit windowMs must be a positive number");
  }

  const hitsByKey = new Map<string, number[]>();

  return {
    check(key: string): RateLimitResult {
      const current = now();
      const windowStart = current - windowMs;
      const existing = hitsByKey.get(key) ?? [];
      const active = existing.filter((ts) => ts > windowStart);

      if (active.length >= limit) {
        hitsByKey.set(key, active);
        const oldest = active[0];
        const resetAt = oldest + windowMs;
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfterMs: Math.max(0, resetAt - current),
        };
      }

      active.push(current);
      hitsByKey.set(key, active);

      const oldest = active[0];
      return {
        allowed: true,
        remaining: limit - active.length,
        resetAt: oldest + windowMs,
        retryAfterMs: 0,
      };
    },

    reset(key?: string): void {
      if (key === undefined) {
        hitsByKey.clear();
      } else {
        hitsByKey.delete(key);
      }
    },
  };
}
