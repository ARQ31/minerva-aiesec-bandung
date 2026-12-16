// Embeddings for the knowledge base (ingest + search). Uses any
// OpenAI-compatible /embeddings endpoint; by default the same Flaz gateway and
// key as the agent, with Google's gemini-embedding-001 (multilingual).
//
// Self-contained (no extensionless imports) so scripts/ can import it with Node.

export const EMBED_DIMS = 768;

export function getEmbedConfig(env = process.env) {
  const baseUrl = env.KB_EMBED_BASE_URL || env.AGENT_LLM_BASE_URL;
  const apiKey = env.KB_EMBED_API_KEY || env.AGENT_LLM_API_KEY;
  if (!baseUrl || !apiKey) return null;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    model: env.KB_EMBED_MODEL || "gemini/gemini-embedding-001",
  };
}

// gemini-embedding-001 is trained so its first N dimensions still work as an
// embedding (Matryoshka); after cutting, re-normalize to unit length.
export function shorten(vector, dims = EMBED_DIMS) {
  const v = vector.slice(0, dims);
  const norm = Math.sqrt(v.reduce((n, x) => n + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

// pgvector text format: "[0.1,0.2,...]"
export const toPgVector = (v) => `[${v.map((x) => Number(x.toFixed(7))).join(",")}]`;

// texts: string[] -> number[][] (shortened). Throws on HTTP errors.
export async function embedTexts(cfg, texts, { signal, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(`${cfg.baseUrl}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, input: texts }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.data)) {
      throw new Error(`Embedding HTTP ${res.status}: ${String(data.error?.message || "").slice(0, 160)}`);
    }
    return data.data
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((d) => shorten(d.embedding));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

const QUERY_CACHE_MAX = 100;
const queryCache = new Map();

export function clearEmbedQueryCache() {
  queryCache.clear();
}

// Single-query embedding with promise deduplication + small LRU cache (~100 entries).
// Parallel callers for the same model+text share one HTTP call; rejections are evicted.
export function embedQuery(cfg, text, opts = {}) {
  const clean = String(text || "").slice(0, 2000);
  const key = `${cfg.model}\0${clean}`;
  if (queryCache.has(key)) {
    const existing = queryCache.get(key);
    queryCache.delete(key);
    queryCache.set(key, existing);
    return existing;
  }
  const promise = embedTexts(cfg, [clean], opts)
    .then((vecs) => vecs[0])
    .catch((err) => {
      if (queryCache.get(key) === promise) queryCache.delete(key);
      throw err;
    });
  if (queryCache.size >= QUERY_CACHE_MAX) {
    const oldest = queryCache.keys().next().value;
    if (oldest !== undefined) queryCache.delete(oldest);
  }
  queryCache.set(key, promise);
  return promise;
}
