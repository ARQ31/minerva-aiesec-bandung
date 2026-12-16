// Picks the knowledge-base retriever from env. Every retriever has the shape
// { name, search(query, { limit, signal }) -> [{ text, source, score }] }.
//
// RETRIEVER=supabase | astra | local
//   default: astra when its env vars are set, else local. Supabase is opt-in
//   (RETRIEVER=supabase) because it needs supabase/schema-kb.sql + an ingest.
import { createAstraRetriever } from "./astra";
import { createLocalRetriever } from "./local";
import { createSupabaseRetriever } from "./supabase";
import { getEmbedConfig } from "../../kb/embed.js";

export function getRetriever(env = process.env) {
  const astraReady = env.ASTRA_DB_API_ENDPOINT && env.ASTRA_DB_APPLICATION_TOKEN;
  const kind = (env.RETRIEVER || (astraReady ? "astra" : "local")).toLowerCase();

  if (kind === "supabase" && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const embedCfg = getEmbedConfig(env);
    if (embedCfg) {
      return createSupabaseRetriever({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY, embedCfg });
    }
  }
  if (kind === "astra" && astraReady) {
    return createAstraRetriever({
      endpoint: env.ASTRA_DB_API_ENDPOINT,
      token: env.ASTRA_DB_APPLICATION_TOKEN,
      keyspace: env.ASTRA_DB_KEYSPACE || undefined,
      collection: env.ASTRA_DB_COLLECTION || undefined,
    });
  }
  return createLocalRetriever();
}

// Searches with the main retriever and falls back to local data if it fails,
// so one vector-DB outage does not break the whole answer.
export async function searchKnowledge(query, { limit = 5, signal, retriever = getRetriever() } = {}) {
  try {
    const results = await retriever.search(query, { limit, signal });
    return { retriever: retriever.name, results };
  } catch (err) {
    if (retriever.name === "local" || signal?.aborted) throw err;
    console.warn(`[Agent] ${retriever.name} search failed, using local data:`, err.message);
    const results = await createLocalRetriever().search(query, { limit });
    return { retriever: "local", results, degraded: true };
  }
}
