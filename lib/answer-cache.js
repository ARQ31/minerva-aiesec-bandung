// In-memory cache for live agent answers.
// Per-instance and lost on restart; fine for a best-effort speed-up.
// Only safe for answers that depend on the question text alone: /api/chat
// skips the cache when a request carries conversation history, and keys agent
// answers by model + prompt version (lib/agent/cache-key.js).
const store =
  process.env.NODE_ENV === "production"
    ? (globalThis.__minervaAnswerCache ||= new Map())
    : new Map();
const MAX_ENTRIES = 200;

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

export function getCached(message) {
  const key = normalizeQuestion(message);
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  // Refresh Map insertion order so active entries stay (LRU eviction).
  store.delete(key);
  store.set(key, entry);
  return entry.value;
}

export function setCached(message, value) {
  const ttl = getTtlMs();
  if (ttl === 0) return;
  const key = normalizeQuestion(message);
  store.delete(key);
  if (store.size >= MAX_ENTRIES) {
    // Maps iterate in insertion order, so the first key is the least recently used.
    store.delete(store.keys().next().value);
  }
  store.set(key, { value, expiresAt: Date.now() + ttl });
}

export function clearCache() {
  store.clear();
}
