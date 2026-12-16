import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { normalizeQuestion, getCached, setCached, clearCache, getTtlMs } from "../lib/answer-cache";

beforeEach(() => {
  clearCache();
  delete process.env.LANGFLOW_CACHE_TTL_MS;
});

afterEach(() => vi.useRealTimers());

describe("normalizeQuestion", () => {
  it("ignores case and extra whitespace", () => {
    expect(normalizeQuestion("  Apa   WARNA\nresmi? ")).toBe("apa warna resmi?");
  });
});

describe("answer cache", () => {
  it("returns a stored value for an equivalent question", () => {
    setCached("Apa warna resmi?", { reply: "biru" });
    expect(getCached("  apa warna  RESMI?")).toEqual({ reply: "biru" });
  });

  it("returns null for unknown questions", () => {
    expect(getCached("belum pernah ditanya")).toBeNull();
  });

  it("expires entries after the TTL", () => {
    vi.useFakeTimers();
    process.env.LANGFLOW_CACHE_TTL_MS = "1000";
    setCached("q", { reply: "a" });
    vi.advanceTimersByTime(1001);
    expect(getCached("q")).toBeNull();
  });

  it("stores nothing when TTL is 0", () => {
    process.env.LANGFLOW_CACHE_TTL_MS = "0";
    setCached("q", { reply: "a" });
    expect(getCached("q")).toBeNull();
  });

  it("evicts the oldest entry beyond 200 entries", () => {
    for (let i = 0; i < 201; i++) setCached(`q${i}`, { reply: String(i) });
    expect(getCached("q0")).toBeNull();
    expect(getCached("q200")).toEqual({ reply: "200" });
  });

  it("keeps recently read entries when evicting (LRU)", () => {
    for (let i = 0; i < 200; i++) setCached(`q${i}`, { reply: String(i) });
    expect(getCached("q0")).toEqual({ reply: "0" });
    setCached("q200", { reply: "200" });
    expect(getCached("q0")).toEqual({ reply: "0" });
    expect(getCached("q1")).toBeNull();
  });

  it("falls back to 1 hour for invalid TTL values", () => {
    process.env.LANGFLOW_CACHE_TTL_MS = "abc";
    expect(getTtlMs()).toBe(3600000);
  });
});
