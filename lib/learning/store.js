// Supabase PostgREST access for anonymous learning candidates and admin-reviewed lessons.
import { createPostgrest, supabaseEnv } from "../store/postgrest";
import { toPgVector } from "../kb/embed.js";
import { isUuid } from "../cta/logic";

const enc = encodeURIComponent;
const LESSON_SELECT =
  "id,created_at,updated_at,lesson,topic,status,support_count,conflict_note,examples,reviewed_at";
const VALID_STATUSES = new Set(["pending_review", "approved", "rejected", "disabled"]);
const VERSION_TTL_MS = 5 * 60 * 1000;
const CAPTURE_FLAG_TTL_MS = 60 * 1000;
const CAPTURE_SETTING_KEY = "self_learning_capture";

export function createLearningStore(call) {
  let versionCache = { value: null, expiresAt: 0 };
  let captureCache = { value: null, expiresAt: 0 };

  const invalidateVersion = () => {
    versionCache = { value: null, expiresAt: 0 };
  };

  return {
    async addCandidate(row) {
      await call("learning_candidates", {
        method: "POST",
        body: {
          conv_hash: row.conv_hash ?? null,
          origin: row.origin,
          question: row.question,
          answer_excerpt: row.answer_excerpt,
          correction: row.correction,
          status: "pending",
        },
        prefer: "return=minimal",
      });
    },

    async listDueCandidates(olderThanIso, limit = 40) {
      const cap = Math.max(1, Math.min(Number(limit) || 40, 100));
      return (
        (await call(
          `learning_candidates?select=id,created_at,conv_hash,origin,question,answer_excerpt,correction,status` +
            `&status=eq.pending&created_at=lt.${enc(olderThanIso)}&order=created_at.asc&limit=${cap}`
        )) || []
      );
    },

    async countPendingCandidates() {
      const rows = await call("learning_candidates?select=id&status=eq.pending&limit=500");
      return Array.isArray(rows) ? rows.length : 0;
    },

    async deleteCandidates(ids) {
      const valid = (Array.isArray(ids) ? ids : []).filter(isUuid);
      if (valid.length === 0) return;
      const inList = valid.map(enc).join(",");
      await call(`learning_candidates?id=in.(${inList})`, {
        method: "DELETE",
        prefer: "return=minimal",
      });
    },

    async purgeOldCandidates(beforeIso) {
      await call(`learning_candidates?created_at=lt.${enc(beforeIso)}`, {
        method: "DELETE",
        prefer: "return=minimal",
      });
    },

    async nearestLesson(embedding) {
      const rows = await call("rpc/nearest_learned_lesson", {
        method: "POST",
        body: { query_embedding: toPgVector(embedding) },
      });
      return rows?.[0] || null;
    },

    async insertLesson({ lesson, topic = null, embedding, conflictNote = null, examples = [] }) {
      const rows = await call(`learned_lessons?select=${LESSON_SELECT}`, {
        method: "POST",
        body: {
          lesson,
          topic: topic || null,
          embedding: toPgVector(embedding),
          status: "pending_review",
          support_count: 1,
          conflict_note: conflictNote || null,
          examples: Array.isArray(examples) ? examples.slice(0, 3) : [],
        },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },

    async bumpSupport(id, example) {
      if (!isUuid(id)) return null;
      const rows = await call(`learned_lessons?select=support_count,examples&id=eq.${enc(id)}&limit=1`);
      const current = rows?.[0];
      if (!current) return null;
      const prevExamples = Array.isArray(current.examples) ? current.examples : [];
      const nextExamples = example ? [...prevExamples, example].slice(-3) : prevExamples.slice(-3);
      const nowIso = new Date().toISOString();
      const updated = await call(`learned_lessons?id=eq.${enc(id)}&select=${LESSON_SELECT}`, {
        method: "PATCH",
        body: {
          support_count: (Number(current.support_count) || 1) + 1,
          examples: nextExamples,
          updated_at: nowIso,
        },
        prefer: "return=representation",
      });
      return updated?.[0] || null;
    },

    async listLessons(statuses = null, limit = 100) {
      const cap = Math.max(1, Math.min(Number(limit) || 100, 200));
      const clean = (Array.isArray(statuses) ? statuses : statuses ? [statuses] : []).filter((s) =>
        VALID_STATUSES.has(s)
      );
      const filter = clean.length ? `&status=in.(${clean.map(enc).join(",")})` : "";
      return (
        (await call(
          `learned_lessons?select=${LESSON_SELECT}${filter}&order=updated_at.desc&limit=${cap}`
        )) || []
      );
    },

    async setLessonStatus(id, status) {
      if (!isUuid(id) || !VALID_STATUSES.has(status)) return null;
      const nowIso = new Date().toISOString();
      const rows = await call(`learned_lessons?id=eq.${enc(id)}&select=${LESSON_SELECT}`, {
        method: "PATCH",
        body: {
          status,
          reviewed_at: nowIso,
          updated_at: nowIso,
        },
        prefer: "return=representation",
      });
      invalidateVersion();
      return rows?.[0] || null;
    },

    async updateLesson(id, { lesson, topic = null, embedding }) {
      if (!isUuid(id)) return null;
      const nowIso = new Date().toISOString();
      const rows = await call(`learned_lessons?id=eq.${enc(id)}&select=${LESSON_SELECT}`, {
        method: "PATCH",
        body: {
          lesson,
          topic: topic || null,
          embedding: toPgVector(embedding),
          updated_at: nowIso,
        },
        prefer: "return=representation",
      });
      invalidateVersion();
      return rows?.[0] || null;
    },

    async matchApproved(embedding, k = 3, minSimilarity = 0.75) {
      const rows = await call("rpc/match_learned_lessons", {
        method: "POST",
        body: {
          query_embedding: toPgVector(embedding),
          match_count: k,
          min_similarity: minSimilarity,
        },
      });
      return Array.isArray(rows) ? rows : [];
    },

    async lessonsVersion(now = Date.now()) {
      if (versionCache.value !== null && now < versionCache.expiresAt) {
        return versionCache.value;
      }
      try {
        const rows = await call(
          "learned_lessons?select=updated_at&status=eq.approved&order=updated_at.desc&limit=1"
        );
        const val = rows?.[0]?.updated_at ? String(rows[0].updated_at) : "0";
        versionCache = { value: val, expiresAt: now + VERSION_TTL_MS };
        return val;
      } catch (err) {
        console.warn("[Learning] lessonsVersion failed:", err.message);
        return "0";
      }
    },

    async chatLogById(id) {
      if (!isUuid(id)) return null;
      const rows = await call(`chat_logs?select=question,answer&id=eq.${enc(id)}&limit=1`);
      return rows?.[0] || null;
    },

    async isCaptureEnabled(now = Date.now()) {
      if (captureCache.value !== null && now < captureCache.expiresAt) {
        return captureCache.value;
      }
      try {
        const rows = await call(
          `app_settings?select=value&key=eq.${enc(CAPTURE_SETTING_KEY)}&limit=1`
        );
        const val = rows?.[0] === undefined ? true : rows[0].value !== false;
        captureCache = { value: val, expiresAt: now + CAPTURE_FLAG_TTL_MS };
        return val;
      } catch (err) {
        console.warn("[Learning] isCaptureEnabled failed:", err.message);
        return true;
      }
    },

    async setCaptureEnabled(enabled) {
      const next = Boolean(enabled);
      const nowIso = new Date().toISOString();
      await call("app_settings?on_conflict=key", {
        method: "POST",
        body: {
          key: CAPTURE_SETTING_KEY,
          value: next,
          updated_at: nowIso,
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      captureCache = { value: next, expiresAt: Date.now() + CAPTURE_FLAG_TTL_MS };
      return next;
    },

    _invalidateVersion: invalidateVersion,
  };
}

let cachedKey = null;
let cachedStore = null;

export function getLearningStore(env = process.env) {
  const cfg = supabaseEnv(env);
  if (!cfg) return null;
  const key = `${cfg.url}\0${cfg.serviceKey}`;
  if (cachedStore && cachedKey === key) return cachedStore;
  cachedKey = key;
  cachedStore = createLearningStore(createPostgrest(cfg));
  return cachedStore;
}
