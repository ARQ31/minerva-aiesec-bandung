import { describe, it, expect, vi, afterEach } from "vitest";
import { rateLimit, getClientIp, trackedKeyCount, consumeDailyBudget, hasDailyTokens, addDailyTokens } from "../lib/rate-limit";

afterEach(() => vi.useRealTimers());

describe("rateLimit", () => {
  it("allows up to the limit then blocks", () => {
    const results = Array.from({ length: 4 }, () => rateLimit("ip-block", { limit: 3 }).ok);
    expect(results).toEqual([true, true, true, false]);
  });

  it("reports a retry-after when blocked", () => {
    rateLimit("ip-retry", { limit: 1 });
    const r = rateLimit("ip-retry", { limit: 1, windowMs: 60_000 });
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBeGreaterThan(0);
  });

  it("tracks keys independently", () => {
    rateLimit("ip-a", { limit: 1 });
    expect(rateLimit("ip-a", { limit: 1 }).ok).toBe(false);
    expect(rateLimit("ip-b", { limit: 1 }).ok).toBe(true);
  });

  it("allows requests again after the window passes", () => {
    vi.useFakeTimers();
    rateLimit("ip-window", { limit: 1, windowMs: 1000 });
    expect(rateLimit("ip-window", { limit: 1, windowMs: 1000 }).ok).toBe(false);
    vi.advanceTimersByTime(1001);
    expect(rateLimit("ip-window", { limit: 1, windowMs: 1000 }).ok).toBe(true);
  });
});

describe("getClientIp", () => {
  const req = (headers) => ({ headers: new Headers(headers) });

  it("uses the entry appended by our proxy, not the client-supplied ones", () => {
    // Client sent "6.6.6.6" itself; the proxy appended the real IP 2.2.2.2.
    expect(getClientIp(req({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" }), {})).toBe("2.2.2.2");
    expect(getClientIp(req({ "x-forwarded-for": "1.1.1.1" }), {})).toBe("1.1.1.1");
  });

  it("honours TRUSTED_PROXY_HOPS for multi-proxy setups", () => {
    const r = req({ "x-forwarded-for": "6.6.6.6, 1.1.1.1, 10.0.0.2" });
    expect(getClientIp(r, { TRUSTED_PROXY_HOPS: "2" })).toBe("1.1.1.1");
  });

  it("falls back to x-real-ip then unknown", () => {
    expect(getClientIp(req({ "x-real-ip": "3.3.3.3" }))).toBe("3.3.3.3");
    expect(getClientIp(req({}))).toBe("unknown");
  });
});

describe("memory cap", () => {
  it("never tracks more than 10k keys, even with many distinct IPs", () => {
    for (let i = 0; i < 10_050; i++) rateLimit(`flood-${i}`, { limit: 5 });
    expect(trackedKeyCount()).toBeLessThanOrEqual(10_000);
  });
});

describe("consumeDailyBudget", () => {
  it("stops at the limit and resets the next day", () => {
    const d1 = new Date("2030-01-01T10:00:00Z");
    expect([1, 2, 3].map(() => consumeDailyBudget(2, d1))).toEqual([true, true, false]);
    expect(consumeDailyBudget(2, new Date("2030-01-02T00:00:01Z"))).toBe(true);
  });

  it("treats 0 as unlimited", () => {
    const d = new Date("2031-01-01T00:00:00Z");
    expect(Array.from({ length: 5 }, () => consumeDailyBudget(0, d)).every(Boolean)).toBe(true);
  });

  it("accepts numeric epoch timestamps for now across budget helpers", () => {
    const ms = new Date("2032-05-01T12:00:00Z").getTime();
    expect(consumeDailyBudget(5, ms)).toBe(true);
    expect(hasDailyTokens(100, ms)).toBe(true);
    expect(addDailyTokens(40, ms)).toBe(40);
    expect(hasDailyTokens(40, ms)).toBe(false);
  });

  it("rolls over daily budget at midnight WIB (17:00 UTC), not midnight UTC", () => {
    // 16:59Z = 23:59 WIB (same day), 17:01Z = 00:01 WIB (next calendar day in WIB)
    expect(consumeDailyBudget(1, new Date("2033-03-10T16:59:00Z"))).toBe(true);
    expect(consumeDailyBudget(1, new Date("2033-03-10T16:59:30Z"))).toBe(false);
    expect(consumeDailyBudget(1, new Date("2033-03-10T17:01:00Z"))).toBe(true);
  });
});
