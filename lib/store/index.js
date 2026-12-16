// Picks the log/feedback store from env. Same shape for every store:
// { name, logChat(entry) -> id|null, saveFeedback({logId,rating,comment}), listLogs({sinceIso}) }
// Without Supabase env vars the store is disabled: nothing is saved and the
// app works as before.
import { createSupabaseStore } from "./supabase";

const disabled = {
  name: "disabled",
  async logChat() {
    return null;
  },
  async saveFeedback() {
    return false;
  },
  async listLogs() {
    return [];
  },
};

export function getStore(env = process.env) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return createSupabaseStore({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
  }
  return disabled;
}

const clip = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);

// Builds a log row. Only what /admin needs: no IP, no history, no user data.
export function buildLogEntry({ question, answer, source, isFallback, fallbackReason, steps, widgetType, model, latencyMs, hadImage }) {
  return {
    question: clip(question, 1000) || "",
    answer: clip(answer, 8000) || "",
    source: clip(source, 120),
    is_fallback: !!isFallback,
    fallback_reason: clip(fallbackReason, 60),
    tools: Array.isArray(steps) ? [...new Set(steps.map((s) => s.tool).filter(Boolean))].slice(0, 12) : [],
    widget: clip(widgetType, 60),
    model: clip(model, 80),
    latency_ms: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
    had_image: !!hadImage,
  };
}

// Logs without ever failing the chat request. Returns the log id or null.
export async function safeLogChat(entry, store = getStore()) {
  try {
    return await store.logChat(entry);
  } catch (err) {
    console.warn("[Store] logChat failed:", err.message);
    return null;
  }
}
