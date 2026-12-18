import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { normalizeQuestion, getCached, setCached, clearCache, getTtlMs } from "../lib/answer-cache";

beforeEach(async () => {
  await clearCache();
  delete process.env.LANGFLOW_CACHE_TTL_MS;
});

afterEach(() => vi.useRealTimers());

describe("normalizeQuestion", () => {
  it("ignores case and extra whitespace", () => {
    expect(normalizeQuestion("  Apa   WARNA\nresmi? ")).toBe("apa warna resmi?");
  });
});

describe("answer cache", () => {
  it("returns a stored value for an equivalent question", async () => {
    await setCached("Apa warna resmi?", { reply: "biru" });
    expect(await getCached("  apa warna  RESMI?")).toEqual({ reply: "biru" });
  });

  it("returns null for unknown questions", async () => {
    expect(await getCached("belum pernah ditanya")).toBeNull();
  });

  it("expires entries after the TTL", async () => {
    vi.useFakeTimers();
    process.env.LANGFLOW_CACHE_TTL_MS = "1000";
    await setCached("q", { reply: "a" });
    vi.advanceTimersByTime(1001);
    expect(await getCached("q")).toBeNull();
  });

  it("stores nothing when TTL is 0", async () => {
    process.env.LANGFLOW_CACHE_TTL_MS = "0";
    await setCached("q", { reply: "a" });
    expect(await getCached("q")).toBeNull();
  });

  it("evicts the oldest entry beyond 200 entries", async () => {
    for (let i = 0; i < 201; i++) await setCached(`q${i}`, { reply: String(i) });
    expect(await getCached("q0")).toBeNull();
    expect(await getCached("q200")).toEqual({ reply: "200" });
  });

  it("keeps recently read entries when evicting (LRU)", async () => {
    for (let i = 0; i < 200; i++) await setCached(`q${i}`, { reply: String(i) });
    expect(await getCached("q0")).toEqual({ reply: "0" });
    await setCached("q200", { reply: "200" });
    expect(await getCached("q0")).toEqual({ reply: "0" });
    expect(await getCached("q1")).toBeNull();
  });

  it("falls back to 1 hour for invalid TTL values", () => {
    process.env.LANGFLOW_CACHE_TTL_MS = "abc";
    expect(getTtlMs()).toBe(3600000);
  });
});
