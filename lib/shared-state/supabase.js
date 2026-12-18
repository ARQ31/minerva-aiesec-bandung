// Supabase PostgREST backend for shared serverless state.
// Uses fixed-window counters (may allow up to 2x across a boundary) and hashes
// every counter/cache key with SHA-256 so raw emails/IPs are never stored.
import { createHash } from "node:crypto";
import { createPostgrest } from "../store/postgrest";

function hashKey(key) {
  return createHash("sha256").update(String(key)).digest("hex");
}

function unwrapRow(res) {
  return Array.isArray(res) ? res[0] : res;
}

export function createSupabaseSharedState({ url, serviceKey, timeoutMs = 1500 }) {
  const db = createPostgrest({ url, serviceKey, timeoutMs });

  return {
    isSupabase: true,

    async hit(key, { limit = 20, windowMs = 60_000 } = {}) {
      const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
      const res = await db("rpc/bump_counter", {
        method: "POST",
        body: { p_key_hash: hashKey(key), p_window_seconds: windowSeconds, p_amount: 1 },
      });
      const row = unwrapRow(res);
      const total = Number(row?.total || 0);
      const resetIn = Math.max(1, Number(row?.reset_in || 1));
      return { ok: total <= limit, retryAfterSec: total <= limit ? 0 : resetIn };
    },

    async addToCounter(key, windowMs, amount = 1) {
      const windowSeconds = windowMs > 0 ? Math.ceil(windowMs / 1000) : 0;
      const res = await db("rpc/bump_counter", {
        method: "POST",
        body: {
          p_key_hash: hashKey(key),
          p_window_seconds: windowSeconds,
          p_amount: Math.max(0, Math.round(Number(amount) || 0)),
        },
      });
      const row = unwrapRow(res);
      return {
        total: Number(row?.total || 0),
        resetInSec: Math.max(0, Number(row?.reset_in || 0)),
      };
    },

    async readCounter(key, windowMs = 0) {
      const windowSeconds = windowMs > 0 ? Math.ceil(windowMs / 1000) : 0;
      const res = await db("rpc/read_counter", {
        method: "POST",
        body: { p_key_hash: hashKey(key), p_window_seconds: windowSeconds },
      });
      return Number(res || 0);
    },

    async cacheGet(key) {
      const nowIso = encodeURIComponent(new Date().toISOString());
      const rows = await db(
        `answer_cache?key_hash=eq.${hashKey(key)}&expires_at=gt.${nowIso}&select=value&limit=1`
      );
      return Array.isArray(rows) && rows.length > 0 ? rows[0].value ?? null : null;
    },

    async cacheSet(key, value, ttlMs) {
      if (!(ttlMs > 0)) return;
      await db("answer_cache?on_conflict=key_hash", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: {
          key_hash: hashKey(key),
          value,
          expires_at: new Date(Date.now() + ttlMs).toISOString(),
        },
      });
    },

    async cacheClear() {
      await db("answer_cache?key_hash=neq.x", { method: "DELETE" });
    },

    async claimOnce(actionId, expSec) {
      if (!actionId) return false;
      const exp = Number(expSec) || Math.floor(Date.now() / 1000) + 900;
      const res = await db("rpc/claim_action", {
        method: "POST",
        body: { p_action_id: String(actionId), p_expires_at: new Date(exp * 1000).toISOString() },
      });
      return Boolean(res);
    },

    async release(actionId) {
      if (!actionId) return;
      await db(`used_actions?action_id=eq.${encodeURIComponent(String(actionId))}`, {
        method: "DELETE",
      });
    },

    async purge() {
      await db("rpc/purge_shared_state", { method: "POST", body: {} });
    },
  };
}
