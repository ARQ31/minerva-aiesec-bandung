// Shared cache for live agent answers.
// Only safe for answers that depend on the question text alone: /api/chat
// skips the cache when a request carries conversation history, and keys agent
// answers by model + prompt + KB/lessons version (lib/agent/cache-key.js).
// In production with Supabase active, uses a small per-process L1 (50 entries,
// 5 min) in front of the shared Supabase L2 table.
import { getSharedState } from "./shared-state";

const l1Store =
  process.env.NODE_ENV === "production"
    ? (globalThis.__minervaAnswerCacheL1 ||= new Map())
    : new Map();
const L1_MAX_ENTRIES = 50;
const L1_MAX_TTL_MS = 5 * 60 * 1000;

export function normalizeQuestion(message) {
  return message.trim().toLowerCase().replace(/\s+/g, " ");
}

// TTL is read per call so it can be changed via env without a code change.
// AGENT_CACHE_TTL_MS=0 (or legacy LANGFLOW_CACHE_TTL_MS=0) disables the cache.
export function getTtlMs() {
  const raw = process.env.AGENT_CACHE_TTL_MS || process.env.LANGFLOW_CACHE_TTL_MS;
  if (raw === undefined || raw === "") return 60 * 60 * 1000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 60 * 60 * 1000;
}

function l1Get(key) {
  const entry = l1Store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    l1Store.delete(key);
    return null;
  }
  l1Store.delete(key);
  l1Store.set(key, entry);
  return entry.value;
}

function l1Set(key, value, ttlMs) {
  const effectiveTtl = Math.min(ttlMs, L1_MAX_TTL_MS);
  if (!(effectiveTtl > 0)) return;
  l1Store.delete(key);
  if (l1Store.size >= L1_MAX_ENTRIES) {
    l1Store.delete(l1Store.keys().next().value);
  }
  l1Store.set(key, { value, expiresAt: Date.now() + effectiveTtl });
}

export async function getCached(message) {
  const ttl = getTtlMs();
  if (ttl === 0) return null;
  const key = normalizeQuestion(message);
  const state = getSharedState();
  if (state.isSupabase) {
    const localHit = l1Get(key);
    if (localHit !== null) return localHit;
    const remote = await state.cacheGet(key);
    if (remote !== null) l1Set(key, remote, ttl);
    return remote;
  }
  return state.cacheGet(key);
}

export async function setCached(message, value) {
  const ttl = getTtlMs();
  if (ttl === 0) return;
  const key = normalizeQuestion(message);
  const state = getSharedState();
  if (state.isSupabase) {
    l1Set(key, value, ttl);
  }
  await state.cacheSet(key, value, ttl);
}

export async function clearCache() {
  l1Store.clear();
  await getSharedState().cacheClear();
}
