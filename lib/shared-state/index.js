// Backend selector and resilient wrapper for shared serverless state.
// Rate limits, daily budget, and cache fail open to memory on Supabase errors;
// claimOnce fails closed so replay protection is never bypassed.
import { supabaseEnv } from "../store/postgrest";
import { createMemorySharedState } from "./memory";
import { createSupabaseSharedState } from "./supabase";

const LOG_INTERVAL_MS = 60_000;

let defaultMemory = null;
let cachedBackend = null;
let testOverride = null;
let lastWarnAt = 0;

function warnFallback(op, err) {
  const now = Date.now();
  if (now - lastWarnAt < LOG_INTERVAL_MS) return;
  lastWarnAt = now;
  console.warn(`[SharedState] ${op} fallback: ${err?.message || "unknown error"}`);
}

export function resolveSharedStateMode(env = process.env) {
  const explicit = String(env.SHARED_STATE || "").trim().toLowerCase();
  if (explicit === "memory") return "memory";
  if (explicit === "supabase") return supabaseEnv(env) ? "supabase" : "memory";
  return env.NODE_ENV === "production" && supabaseEnv(env) ? "supabase" : "memory";
}

export function getMemorySharedState() {
  if (!defaultMemory) {
    defaultMemory = createMemorySharedState();
  }
  return defaultMemory;
}

function wrapResilient(primary, fallback) {
  async function withFallback(op, primaryFn, fallbackFn) {
    try {
      return await primaryFn();
    } catch (err) {
      warnFallback(op, err);
      return fallbackFn();
    }
  }

  return {
    isSupabase: Boolean(primary.isSupabase),
    trackedKeyCount: () => fallback.trackedKeyCount(),
    hit: (key, opts) => withFallback("hit", () => primary.hit(key, opts), () => fallback.hit(key, opts)),
    addToCounter: (key, windowMs, amount) =>
      withFallback(
        "addToCounter",
        () => primary.addToCounter(key, windowMs, amount),
        () => fallback.addToCounter(key, windowMs, amount)
      ),
    readCounter: (key, windowMs) =>
      withFallback(
        "readCounter",
        () => primary.readCounter(key, windowMs),
        () => fallback.readCounter(key, windowMs)
      ),
    cacheGet: (key) => withFallback("cacheGet", () => primary.cacheGet(key), () => fallback.cacheGet(key)),
    cacheSet: (key, value, ttlMs) =>
      withFallback(
        "cacheSet",
        () => primary.cacheSet(key, value, ttlMs),
        () => fallback.cacheSet(key, value, ttlMs)
      ),
    cacheClear: () =>
      withFallback("cacheClear", () => primary.cacheClear(), () => fallback.cacheClear()),
    // Fail closed: never swallow replay-guard errors.
    claimOnce: (actionId, expSec, nowSec) => primary.claimOnce(actionId, expSec, nowSec),
    release: (actionId) => primary.release(actionId),
    purge: () => primary.purge(),
  };
}

export function getSharedState(env = process.env) {
  if (testOverride) return testOverride;
  if (cachedBackend) return cachedBackend;

  const memory = getMemorySharedState();
  if (resolveSharedStateMode(env) === "supabase") {
    const dbEnv = supabaseEnv(env);
    if (dbEnv) {
      cachedBackend = wrapResilient(createSupabaseSharedState(dbEnv), memory);
      return cachedBackend;
    }
  }
  cachedBackend = memory;
  return cachedBackend;
}

export function __setSharedStateForTests(backend) {
  testOverride = backend;
  if (!backend) cachedBackend = null;
}
