// In-memory shared-state backend (sliding window rate limits, daily counters,
// LRU answer cache, and single-use action claims). Used in dev, tests, and as
// a fail-open fallback when Supabase is unreachable.

const MAX_KEYS = 10_000;
const MAX_CACHE_ENTRIES = 200;
const MAX_CLAIMED_ACTIONS = 5_000;
const DEFAULT_ACTION_TTL_SEC = 15 * 60;

export function createMemorySharedState({ persist = process.env.NODE_ENV === "production" } = {}) {
  const rlState = persist
    ? (globalThis.__minervaRateLimit ||= { hits: new Map(), counters: new Map() })
    : { hits: new Map(), counters: new Map() };
  if (!(rlState.counters instanceof Map)) rlState.counters = new Map();

  const cacheStore = persist
    ? (globalThis.__minervaAnswerCache ||= new Map())
    : new Map();

  const claimedActions = persist
    ? (globalThis.__minervaExecutedActions ||= new Map())
    : new Map();

  const hits = rlState.hits;
  const counters = rlState.counters;

  function pruneExpiredCounters(nowMs) {
    for (const [k, entry] of counters) {
      if (entry.expiresAt <= nowMs) counters.delete(k);
    }
  }

  return {
    isSupabase: false,

    async hit(key, { limit = 20, windowMs = 60_000 } = {}) {
      const now = Date.now();
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);

      if (recent.length >= limit) {
        hits.set(key, recent);
        const retryAfterSec = Math.ceil((windowMs - (now - recent[0])) / 1000);
        return { ok: false, retryAfterSec };
      }

      recent.push(now);
      // Re-insert so Map order stays "least recently seen first".
      hits.delete(key);
      hits.set(key, recent);

      if (hits.size > MAX_KEYS) {
        for (const [k, v] of hits) {
          if (!v.some((t) => now - t < windowMs)) hits.delete(k);
        }
        for (const k of hits.keys()) {
          if (hits.size <= MAX_KEYS) break;
          hits.delete(k);
        }
      }

      return { ok: true, retryAfterSec: 0 };
    },

    trackedKeyCount() {
      return hits.size;
    },

    async addToCounter(key, windowMs, amount = 1) {
      const now = Date.now();
      const ttlMs = windowMs > 0 ? windowMs : 2 * 86_400_000;
      const existing = counters.get(key);
      let entry = existing && existing.expiresAt > now ? existing : null;
      if (!entry) {
        if (counters.size > MAX_KEYS) pruneExpiredCounters(now);
        entry = { total: 0, expiresAt: now + ttlMs };
        counters.set(key, entry);
      }
      const inc = Number.isFinite(amount) && amount > 0 ? amount : 0;
      entry.total += inc;
      const resetInSec = Math.max(0, Math.ceil((entry.expiresAt - now) / 1000));
      return { total: entry.total, resetInSec };
    },

    async readCounter(key) {
      const now = Date.now();
      const entry = counters.get(key);
      if (!entry || entry.expiresAt <= now) {
        if (entry) counters.delete(key);
        return 0;
      }
      return entry.total;
    },

    async cacheGet(key) {
      const entry = cacheStore.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        cacheStore.delete(key);
        return null;
      }
      cacheStore.delete(key);
      cacheStore.set(key, entry);
      return entry.value;
    },

    async cacheSet(key, value, ttlMs) {
      if (!(ttlMs > 0)) return;
      cacheStore.delete(key);
      if (cacheStore.size >= MAX_CACHE_ENTRIES) {
        cacheStore.delete(cacheStore.keys().next().value);
      }
      cacheStore.set(key, { value, expiresAt: Date.now() + ttlMs });
    },

    async cacheClear() {
      cacheStore.clear();
    },

    async claimOnce(actionId, expSec, nowSec = Math.floor(Date.now() / 1000)) {
      if (!actionId) return false;
      for (const [k, exp] of claimedActions) {
        if (exp < nowSec) claimedActions.delete(k);
      }
      if (claimedActions.has(actionId)) return false;
      claimedActions.set(actionId, Number(expSec) || nowSec + DEFAULT_ACTION_TTL_SEC);
      while (claimedActions.size > MAX_CLAIMED_ACTIONS) {
        const oldest = claimedActions.keys().next().value;
        if (!oldest) break;
        claimedActions.delete(oldest);
      }
      return true;
    },

    async release(actionId) {
      if (actionId) claimedActions.delete(actionId);
    },

    async purge() {},
  };
}
