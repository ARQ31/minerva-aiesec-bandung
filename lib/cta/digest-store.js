// Supabase storage for weekly mentor digest preferences and sent-once log.
// Mentor emails are never stored raw: callers pass 64-char HMAC keys.
import { createPostgrest, supabaseEnv } from "../store/postgrest";

const enc = encodeURIComponent;

export function createDigestStore(call) {
  return {
    // Missing keys default to true (enabled by default).
    async getPrefs(mentorKeys) {
      const unique = [...new Set((mentorKeys || []).filter(Boolean))];
      const result = new Map(unique.map((k) => [k, true]));
      if (unique.length === 0) return result;
      const inList = unique.map(enc).join(",");
      const rows =
        (await call(`mentor_digest_prefs?select=mentor_key,weekly_enabled&mentor_key=in.(${inList})`)) || [];
      for (const row of rows) {
        if (row?.mentor_key) result.set(row.mentor_key, row.weekly_enabled !== false);
      }
      return result;
    },

    async getPref(mentorKey) {
      if (!mentorKey) return true;
      const map = await this.getPrefs([mentorKey]);
      return map.get(mentorKey) !== false;
    },

    async setWeeklyEnabled(mentorKey, enabled, nowIso = new Date().toISOString()) {
      await call("mentor_digest_prefs?on_conflict=mentor_key", {
        method: "POST",
        body: {
          mentor_key: mentorKey,
          weekly_enabled: Boolean(enabled),
          updated_at: nowIso,
        },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    },

    // Claims the (mentor_key, week_key) slot atomically. Returns true only for
    // the caller that inserted the row; duplicates return false.
    async claimWeek(mentorKey, weekKey, nowIso = new Date().toISOString()) {
      const rows = await call("mentor_digest_log?on_conflict=mentor_key,week_key&select=mentor_key", {
        method: "POST",
        body: {
          mentor_key: mentorKey,
          week_key: weekKey,
          sent_at: nowIso,
        },
        prefer: "resolution=ignore-duplicates,return=representation",
      });
      return (rows || []).length === 1;
    },

    async releaseWeek(mentorKey, weekKey) {
      await call(`mentor_digest_log?mentor_key=eq.${enc(mentorKey)}&week_key=eq.${enc(weekKey)}`, {
        method: "DELETE",
      });
    },

    async purgeLog(beforeIso) {
      await call(`mentor_digest_log?sent_at=lt.${enc(beforeIso)}`, {
        method: "DELETE",
      });
    },
  };
}

export function getDigestStore(env = process.env) {
  const cfg = supabaseEnv(env);
  return cfg ? createDigestStore(createPostgrest(cfg)) : null;
}
