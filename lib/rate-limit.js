// Simple in-memory sliding-window rate limiter.
// Note: state is per server instance. On serverless hosts (e.g. Vercel) each
// instance keeps its own counters, so this is best-effort protection, not a
// hard guarantee. Swap for Redis/KV if strict limits are needed.
const persist = process.env.NODE_ENV === "production";
const state = persist
  ? (globalThis.__minervaRateLimit ||= { hits: new Map(), daily: { day: "", count: 0, tokens: 0 } })
  : { hits: new Map(), daily: { day: "", count: 0, tokens: 0 } };
const hits = state.hits;
// Hard cap on tracked keys so a flood of distinct IPs can't grow memory forever.
const MAX_KEYS = 10_000;

export function rateLimit(key, { limit = 20, windowMs = 60_000 } = {}) {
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
    // Still too many active keys: drop the least recently seen ones.
    for (const k of hits.keys()) {
      if (hits.size <= MAX_KEYS) break;
      hits.delete(k);
    }
  }

  return { ok: true, retryAfterSec: 0 };
}

export function trackedKeyCount() {
  return hits.size;
}

// Client IP for rate limiting. Uses the LAST x-forwarded-for entry: that one
// is appended by our own proxy (Vercel, nginx, ...), while everything before it
// is whatever the client sent and can be faked. Behind more than one proxy,
// set TRUSTED_PROXY_HOPS to the number of proxies (default 1).
export function getClientIp(request, env = process.env) {
  if (String(env.TRUSTED_PROXY_HOPS || "").trim() === "0") {
    return "unknown";
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const hops = Math.max(1, Number(env.TRUSTED_PROXY_HOPS) || 1);
    const ip = parts[Math.max(0, parts.length - hops)];
    if (ip && ip.length <= 64) return ip;
  }
  const realIp = (request.headers.get("x-real-ip") || "").trim();
  if (realIp && realIp.length <= 64 && !realIp.includes(",")) return realIp;
  return "unknown";
}

// Daily caps across ALL users of this instance (LLM requests and tokens), so
// a flood of requests can't run up an unlimited bill. Resets at 00:00 WIB.
const daily = state.daily;
const WIB_MS = 7 * 3_600_000;

function rollDay(now) {
  const ms = typeof now === "number" ? now : now.getTime();
  const day = new Date(ms + WIB_MS).toISOString().slice(0, 10);
  if (daily.day !== day) {
    daily.day = day;
    daily.count = 0;
    daily.tokens = 0;
  }
}

export function consumeDailyBudget(limit, now = new Date()) {
  rollDay(now);
  if (limit > 0 && daily.count >= limit) return false;
  daily.count++;
  return true;
}

// True while today's token use is under the limit (0 = unlimited).
export function hasDailyTokens(limit, now = new Date()) {
  rollDay(now);
  return !(limit > 0 && daily.tokens >= limit);
}

export function addDailyTokens(n, now = new Date()) {
  rollDay(now);
  if (Number.isFinite(n) && n > 0) daily.tokens += n;
  return daily.tokens;
}
