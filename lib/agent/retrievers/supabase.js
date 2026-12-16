// Supabase knowledge base retriever: embeds the question, then runs the
// hybrid search function (pgvector + full-text) from supabase/schema-kb.sql.
// Falls back to Supabase full-text search + local brand index when embeddings fail.
import { createPostgrest } from "../../store/postgrest";
import { embedQuery, toPgVector } from "../../kb/embed.js";
import { createLocalRetriever, tokenize } from "./local";

const GENERIC_QUERY_TERMS = new Set([
  "warna", "color", "colors", "palet", "palette", "brand", "aiesec",
  "bandung", "guideline", "guidelines", "rule", "rules", "aturan", "hex",
]);

export function expandSupabaseQuery(query) {
  const q = String(query || "").slice(0, 500);
  if (/\b(?:lnp|l\s*&\s*p)\b/i.test(q)) {
    return `${q} Loud Proud`.slice(0, 500);
  }
  return q;
}

function ftsTermsFromQuery(expandedQuery) {
  const seen = new Set();
  for (const t of tokenize(expandedQuery)) {
    if (t.length >= 3) seen.add(t);
    if (seen.size >= 8) break;
  }
  return [...seen];
}

function scoreFtsRow(content, allTerms, specificTerms) {
  const hay = String(content || "").toLowerCase();
  let score = 0;
  for (const t of specificTerms) {
    if (hay.includes(t)) score += 2;
  }
  for (const t of allTerms) {
    if (!specificTerms.includes(t) && hay.includes(t)) score += 0.5;
  }
  return score;
}

export function createSupabaseRetriever({ url, serviceKey, embedCfg, timeoutMs = 12000 }) {
  const call = createPostgrest({ url, serviceKey, timeoutMs });
  const localFallback = createLocalRetriever();

  async function searchFtsFallback(expandedQuery, limit, signal) {
    const allTerms = ftsTermsFromQuery(expandedQuery);
    if (allTerms.length === 0) return [];
    const specificTerms = allTerms.filter((t) => !GENERIC_QUERY_TERMS.has(t));
    const queryGroups = specificTerms.length > 0 ? [specificTerms, allTerms] : [allTerms];

    const seenTexts = new Set();
    const collected = [];
    const cap = Math.max(limit * 3, 18);

    for (const group of queryGroups) {
      const ftsExpr = encodeURIComponent(group.join(" | "));
      const rows = await call(
        `kb_chunks?select=content,page,kb_documents(name)&fts=fts(simple).${ftsExpr}&limit=${cap}`,
        { signal }
      );
      for (const r of rows || []) {
        const text = r.page ? `[hal. ${r.page}] ${r.content}` : r.content;
        if (seenTexts.has(text)) continue;
        seenTexts.add(text);
        collected.push({
          text,
          source: String(r.kb_documents?.name || "AIESEC in Bandung Guidelines").slice(0, 120),
          score: Number(scoreFtsRow(r.content, allTerms, specificTerms).toFixed(3)),
        });
      }
      if (collected.length >= limit && group === specificTerms) break;
    }

    const localHits = await localFallback.search(expandedQuery, { limit: 3 }).catch(() => []);
    for (const hit of localHits) {
      if (!seenTexts.has(hit.text)) {
        collected.push({ ...hit, score: (hit.score || 0) + 1.5 });
      }
    }

    return collected.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, limit);
  }

  return {
    name: "supabase",
    async search(query, { limit = 6, signal } = {}) {
      const expandedQuery = expandSupabaseQuery(query);
      try {
        const embedding = await embedQuery(embedCfg, String(query).slice(0, 2000), { signal, timeoutMs });
        const rows = await call("rpc/match_kb_chunks", {
          method: "POST",
          body: { query_embedding: toPgVector(embedding), query_text: expandedQuery, match_count: limit },
          signal,
        });
        return (rows || []).map((r) => ({
          text: r.page ? `[hal. ${r.page}] ${r.content}` : r.content,
          source: String(r.document_name || "AIESEC in Bandung Guidelines").slice(0, 120),
          score: typeof r.similarity === "number" ? Number(r.similarity.toFixed(3)) : null,
        }));
      } catch (err) {
        if (signal?.aborted) throw err;
        console.warn("[KB] Vector search failed, falling back to Supabase FTS:", err.message);
        const ftsHits = await searchFtsFallback(expandedQuery, limit, signal);
        if (ftsHits.length > 0) return ftsHits;
        throw err;
      }
    },
  };
}
