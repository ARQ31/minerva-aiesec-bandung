// Supabase (PostgREST) store for chat logs and feedback. Uses the service
// role key, so it must only ever run on the server. No SDK: plain fetch.
import { createPostgrest } from "./postgrest";

export function createSupabaseStore({ url, serviceKey, timeoutMs = 8000 }) {
  const call = createPostgrest({ url, serviceKey, timeoutMs });

  return {
    name: "supabase",

    async logChat(entry) {
      const rows = await call("chat_logs?select=id", { method: "POST", body: entry, prefer: "return=representation" });
      return rows?.[0]?.id || null;
    },

    // One feedback per answer; sending again replaces it.
    async saveFeedback({ logId, rating, comment }) {
      await call("feedback?on_conflict=log_id", {
        method: "POST",
        body: { log_id: logId, rating, comment: comment || null, created_at: new Date().toISOString() },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
      return true;
    },

    // Logs since `sinceIso` with their feedback, newest first.
    async listLogs({ sinceIso, limit = 2000 }) {
      const q = new URLSearchParams({
        select: "id,created_at,question,answer,source,is_fallback,fallback_reason,tools,widget,model,latency_ms,had_image,feedback(rating,comment)",
        created_at: `gte.${sinceIso}`,
        order: "created_at.desc",
        limit: String(limit),
      });
      const rows = await call(`chat_logs?${q}`);
      return (rows || []).map((r) => {
        const fb = Array.isArray(r.feedback) ? r.feedback[0] : r.feedback;
        return { ...r, feedback: fb || null };
      });
    },
  };
}
