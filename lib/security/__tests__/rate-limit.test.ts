import { describe, it, expect, vi, afterEach } from "vitest";
import { createRateLimiter } from "../rate-limit";

describe("createRateLimiter (18.4)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("מאשר עד limit בקשות בחלון ואז חוסם", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });

    expect(limiter.hit("1.1.1.1")).toBe(true);
    expect(limiter.hit("1.1.1.1")).toBe(true);
    expect(limiter.hit("1.1.1.1")).toBe(false);
    expect(limiter.hit("1.1.1.1")).toBe(false);
  });

  it("מפתח אחר (IP אחר) אינו מושפע", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    expect(limiter.hit("1.1.1.1")).toBe(true);
    expect(limiter.hit("1.1.1.1")).toBe(false);
    expect(limiter.hit("2.2.2.2")).toBe(true);
  });

  it("החלון מתנקה אחרי windowMs", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    expect(limiter.hit("3.3.3.3")).toBe(true);
    expect(limiter.hit("3.3.3.3")).toBe(false);

    vi.setSystemTime(new Date("2026-12-03T10:01:00Z"));
    expect(limiter.hit("3.3.3.3")).toBe(true);
  });

  it("שומר על תקרת maxKeys בלי לזרוק שגיאה", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });

    expect(limiter.hit("a")).toBe(true);
    expect(limiter.hit("b")).toBe(true);
    expect(limiter.hit("c")).toBe(true);
    // "a" הוסר כוותיק ביותר, ולכן נספר מחדש
    expect(limiter.hit("a")).toBe(true);
  });
});
