// Supabase PostgREST + memory store for Telegram chat memory, pending inline
// actions, and webhook update_id deduplication.
import { createHmac } from "node:crypto";
import { createPostgrest, supabaseEnv } from "./store/postgrest";

export const TG_CONVERSATION_TTL_MS = 30 * 60 * 1000;
export const TG_MAX_MESSAGES = 6;
export const TG_MAX_RECENT_LOG_IDS = 20;

const SEEN_TTL_MS = 24 * 60 * 60 * 1000;

export function chatKey(chatId, secret = process.env.ADMIN_SESSION_SECRET || "") {
  if (!secret) throw new Error("ADMIN_SESSION_SECRET is required for Telegram chat keys.");
  return createHmac("sha256", secret).update(String(chatId)).digest("hex");
}

function capMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }))
    .slice(-TG_MAX_MESSAGES);
}

function capLogIds(ids) {
  if (!Array.isArray(ids)) return [];
  const unique = [];
  for (const id of ids) {
    if (typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) && !unique.includes(id)) {
      unique.push(id);
    }
  }
  return unique.slice(-TG_MAX_RECENT_LOG_IDS);
}

export function createMemoryTelegramChatStore() {
  const conversations = new Map();
  const pendingActions = new Map();
  const seenUpdates = new Map();

  return {
    name: "memory",

    async markUpdateSeen(updateId, nowMs = Date.now()) {
      if (!Number.isFinite(updateId)) return true;
      for (const [id, at] of seenUpdates) {
        if (nowMs - at > SEEN_TTL_MS) seenUpdates.delete(id);
      }
      if (seenUpdates.has(updateId)) return false;
      seenUpdates.set(updateId, nowMs);
      return true;
    },

    async getConversation(key, nowMs = Date.now()) {
      const row = conversations.get(key);
      if (!row) return { messages: [], recentLogIds: [] };
      if (nowMs - row.updatedAt > TG_CONVERSATION_TTL_MS) {
        conversations.delete(key);
        return { messages: [], recentLogIds: [] };
      }
      return {
        messages: row.messages.slice(),
        recentLogIds: row.recentLogIds.slice(),
      };
    },

    async saveConversation(key, { messages, recentLogIds }, nowMs = Date.now()) {
      conversations.set(key, {
        messages: capMessages(messages),
        recentLogIds: capLogIds(recentLogIds),
        updatedAt: nowMs,
      });
    },

    async clearConversation(key) {
      conversations.delete(key);
    },

    async createPendingAction({ id, chatKey: key, token, overrides = null, expiresAt }) {
      pendingActions.set(id, {
        id,
        chat_key: key,
        token,
        overrides,
        expires_at: typeof expiresAt === "string" ? expiresAt : new Date(expiresAt).toISOString(),
      });
    },

    async getPendingAction(id) {
      return pendingActions.get(id) || null;
    },

    async deletePendingAction(id) {
      pendingActions.delete(id);
    },

    async purge(nowMs = Date.now()) {
      for (const [k, row] of conversations) {
        if (nowMs - row.updatedAt > TG_CONVERSATION_TTL_MS) conversations.delete(k);
      }
      for (const [id, row] of pendingActions) {
        if (new Date(row.expires_at).getTime() <= nowMs) pendingActions.delete(id);
      }
      for (const [id, at] of seenUpdates) {
        if (nowMs - at > SEEN_TTL_MS) seenUpdates.delete(id);
      }
    },
  };
}

export function createSupabaseTelegramChatStore({ url, serviceKey, timeoutMs = 4000 }) {
  const db = createPostgrest({ url, serviceKey, timeoutMs });

  return {
    name: "supabase",

    async markUpdateSeen(updateId) {
      if (!Number.isFinite(updateId)) return true;
      try {
        await db("tg_seen_updates", {
          method: "POST",
          prefer: "return=minimal",
          body: { update_id: updateId },
        });
        return true;
      } catch (err) {
        if (err.status === 409 || err.code === "23505") return false;
        throw err;
      }
    },

    async getConversation(key, nowMs = Date.now()) {
      const rows = await db(
        `tg_conversations?chat_key=eq.${encodeURIComponent(key)}&select=messages,recent_log_ids,updated_at&limit=1`
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) return { messages: [], recentLogIds: [] };
      const updatedMs = new Date(row.updated_at).getTime();
      if (!Number.isFinite(updatedMs) || nowMs - updatedMs > TG_CONVERSATION_TTL_MS) {
        await db(`tg_conversations?chat_key=eq.${encodeURIComponent(key)}`, { method: "DELETE" }).catch(() => {});
        return { messages: [], recentLogIds: [] };
      }
      return {
        messages: capMessages(row.messages),
        recentLogIds: capLogIds(row.recent_log_ids),
      };
    },

    async saveConversation(key, { messages, recentLogIds }, nowMs = Date.now()) {
      await db("tg_conversations?on_conflict=chat_key", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: {
          chat_key: key,
          messages: capMessages(messages),
          recent_log_ids: capLogIds(recentLogIds),
          updated_at: new Date(nowMs).toISOString(),
        },
      });
    },

    async clearConversation(key) {
      await db(`tg_conversations?chat_key=eq.${encodeURIComponent(key)}`, { method: "DELETE" });
    },

    async createPendingAction({ id, chatKey: key, token, overrides = null, expiresAt }) {
      await db("tg_pending_actions", {
        method: "POST",
        prefer: "return=minimal",
        body: {
          id,
          chat_key: key,
          token,
          overrides,
          expires_at: typeof expiresAt === "string" ? expiresAt : new Date(expiresAt).toISOString(),
        },
      });
    },

    async getPendingAction(id) {
      const rows = await db(
        `tg_pending_actions?id=eq.${encodeURIComponent(id)}&select=id,chat_key,token,overrides,expires_at&limit=1`
      );
      return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    },

    async deletePendingAction(id) {
      await db(`tg_pending_actions?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    async purge() {
      await db("rpc/purge_telegram_chat", { method: "POST", body: {} });
    },
  };
}

let cachedStore = null;
let testStore = null;

export function getTelegramChatStore(env = process.env) {
  if (testStore) return testStore;
  if (cachedStore) return cachedStore;
  const sb = supabaseEnv(env);
  if (sb && env.NODE_ENV !== "test") {
    cachedStore = createSupabaseTelegramChatStore(sb);
    return cachedStore;
  }
  return null;
}

export function __setTelegramChatStoreForTests(store) {
  testStore = store;
  if (!store) cachedStore = null;
}
