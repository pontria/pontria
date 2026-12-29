import { describe, expect, it } from "vitest";
import { FixedWindowLimiter } from "./rate-limit";

describe("FixedWindowLimiter", () => {
  it("limits per key and resets after the window", () => {
    let now = 1_000;
    const limiter = new FixedWindowLimiter(2, 1_000, () => now);
    expect(limiter.check("alice").allowed).toBe(true);
    expect(limiter.check("alice").allowed).toBe(true);
    const blocked = limiter.check("alice");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    // Another key is isolated.
    expect(limiter.check("bob").allowed).toBe(true);
    now += 1_000;
    expect(limiter.check("alice").allowed).toBe(true);
  });

  it("reports remaining attempts and rejects invalid config", () => {
    const limiter = new FixedWindowLimiter(3, 60_000, () => 0);
    expect(limiter.check("k").remaining).toBe(2);
    expect(limiter.check("k").remaining).toBe(1);
    expect(limiter.check("k").remaining).toBe(0);
    expect(limiter.check("k").allowed).toBe(false);
    expect(() => new FixedWindowLimiter(0, 1_000)).toThrow();
    expect(() => new FixedWindowLimiter(1, 0)).toThrow();
  });
});
