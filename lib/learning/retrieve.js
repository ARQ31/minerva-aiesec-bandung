// Retrieval of top-3 admin-approved lessons for the agent's up-front context.
// Shares embedQuery's in-flight promise with the Supabase KB retriever so both
// parallel lookups make only one HTTP embedding call.
import { getEmbedConfig, embedQuery } from "../kb/embed.js";
import { getLearningStore } from "./store";

export async function findLessons(query, { signal, env = process.env, store, embedFn } = {}) {
  if ((env.RETRIEVER || "").toLowerCase() !== "supabase") return [];
  const clean = String(query || "").slice(0, 2000).trim();
  if (!clean) return [];

  const activeStore = store || getLearningStore(env);
  if (!activeStore) return [];

  const embedCfg = embedFn ? null : getEmbedConfig(env);
  if (!embedFn && !embedCfg) return [];

  try {
    const embedding = embedFn
      ? await embedFn(clean)
      : await embedQuery(embedCfg, clean, { signal, timeoutMs: 12000 });
    if (!Array.isArray(embedding) || embedding.length === 0) return [];
    const rows = await activeStore.matchApproved(embedding, 3, 0.75);
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn("[Learning] findLessons failed:", err.message);
    return [];
  }
}
