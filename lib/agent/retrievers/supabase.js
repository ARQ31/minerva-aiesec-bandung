// Supabase knowledge base retriever: embeds the question, then runs the
// hybrid search function (pgvector + full-text) from supabase/schema-kb.sql.
// Same { name, search } shape as the other retrievers.
import { createPostgrest } from "../../store/postgrest";
import { embedQuery, toPgVector } from "../../kb/embed.js";

export function createSupabaseRetriever({ url, serviceKey, embedCfg, timeoutMs = 12000 }) {
  const call = createPostgrest({ url, serviceKey, timeoutMs });
  return {
    name: "supabase",
    async search(query, { limit = 6, signal } = {}) {
      const embedding = await embedQuery(embedCfg, String(query).slice(0, 2000), { signal, timeoutMs });
      const rows = await call("rpc/match_kb_chunks", {
        method: "POST",
        body: { query_embedding: toPgVector(embedding), query_text: String(query).slice(0, 500), match_count: limit },
      });
      return (rows || []).map((r) => ({
        text: r.page ? `[hal. ${r.page}] ${r.content}` : r.content,
        source: String(r.document_name || "AIESEC in Bandung Guidelines").slice(0, 120),
        score: typeof r.similarity === "number" ? Number(r.similarity.toFixed(3)) : null,
      }));
    },
  };
}
