// Async rate limiter and daily LLM budget backed by lib/shared-state.
// Uses Supabase fixed-window counters in production (may allow up to 2x across
// a window boundary) and falls back to the in-memory sliding-window backend
// on errors or in local development/tests.
import { getMemorySharedState, getSharedState } from "./shared-state";

export async function rateLimit(key, opts = {}) {
  return getSharedState().hit(key, opts);
}

export function trackedKeyCount() {
  return getMemorySharedState().trackedKeyCount();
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

// Daily caps across ALL users (LLM requests and tokens), so a flood of
// requests can't run up an unlimited bill. Keyed by WIB date so day resets at 00:00 WIB.
const WIB_MS = 7 * 3_600_000;

function wibDateKey(now) {
  const ms = typeof now === "number" ? now : now.getTime();
  return new Date(ms + WIB_MS).toISOString().slice(0, 10);
}

export async function consumeDailyBudget(limit, now = new Date()) {
  if (!(limit > 0)) return true;
  const { total } = await getSharedState().addToCounter(`daily:req:${wibDateKey(now)}`, 0, 1);
  return total <= limit;
}

// True while today's token use is under the limit (0 = unlimited).
export async function hasDailyTokens(limit, now = new Date()) {
  if (!(limit > 0)) return true;
  const used = await getSharedState().readCounter(`daily:tok:${wibDateKey(now)}`, 0);
  return used < limit;
}

export async function addDailyTokens(n, now = new Date()) {
  const key = `daily:tok:${wibDateKey(now)}`;
  if (!(Number.isFinite(n) && n > 0)) {
    return getSharedState().readCounter(key, 0);
  }
  const { total } = await getSharedState().addToCounter(key, 0, Math.round(n));
  return total;
}
