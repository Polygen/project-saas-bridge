import { describe, expect, it } from "vitest";
import { createRateLimiter, getClientKey } from "@/lib/security/rate-limit";

describe("rate-limit", () => {
  it("allows requests within the limit and blocks once exceeded", () => {
    let currentTime = 1_000;
    const limiter = createRateLimiter({
      limit: 3,
      windowMs: 10_000,
      now: () => currentTime,
    });

    const r1 = limiter.check("user:1");
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(2);
    expect(r1.retryAfterMs).toBe(0);

    currentTime += 1_000;
    expect(limiter.check("user:1").remaining).toBe(1);

    currentTime += 1_000;
    expect(limiter.check("user:1").remaining).toBe(0);

    currentTime += 1_000;
    const blocked = limiter.check("user:1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(7_000);
    expect(blocked.resetAt).toBe(11_000);
  });

  it("slides the window and allows requests after oldest expires", () => {
    let currentTime = 0;
    const limiter = createRateLimiter({
      limit: 2,
      windowMs: 5_000,
      now: () => currentTime,
    });

    expect(limiter.check("ip:1.2.3.4").allowed).toBe(true);
    currentTime = 2_000;
    expect(limiter.check("ip:1.2.3.4").allowed).toBe(true);
    currentTime = 3_000;
    expect(limiter.check("ip:1.2.3.4").allowed).toBe(false);

    // First request at t=0 expires at t=5000
    currentTime = 5_000;
    const allowedAgain = limiter.check("ip:1.2.3.4");
    expect(allowedAgain.allowed).toBe(true);
    expect(allowedAgain.remaining).toBe(0);
  });

  it("isolates keys independently and supports reset", () => {
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: () => 1_000,
    });

    expect(limiter.check("user:a").allowed).toBe(true);
    expect(limiter.check("user:a").allowed).toBe(false);
    expect(limiter.check("user:b").allowed).toBe(true);

    limiter.reset("user:a");
    expect(limiter.check("user:a").allowed).toBe(true);

    limiter.reset();
    expect(limiter.check("user:b").allowed).toBe(true);
  });

  it("validates configuration", () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1_000 })).toThrow();
    expect(() => createRateLimiter({ limit: 5, windowMs: 0 })).toThrow();
  });

  it("builds client keys preferring userId over IP", () => {
    expect(getClientKey("u-123", "1.2.3.4")).toBe("user:u-123");
    expect(getClientKey(null, "1.2.3.4")).toBe("ip:1.2.3.4");
    expect(getClientKey(undefined, undefined)).toBe("ip:unknown");
  });
});
