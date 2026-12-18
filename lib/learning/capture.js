// Fire-and-forget anonymous capture of signed-in user corrections (chat + thumbs-down).
import { rateLimit } from "../rate-limit";
import { looksLikeCorrection, buildCandidate, convHash } from "./logic";
import { getLearningStore } from "./store";

const DAY_MS = 86_400_000;
const DAILY_CAPTURE_LIMIT = 20;

export async function captureCorrection({
  viewer,
  message,
  history,
  conversationId,
  store = getLearningStore(),
  secret = process.env.ADMIN_SESSION_SECRET,
} = {}) {
  if (!store || !viewer?.email) return false;
  if (!Array.isArray(history) || history.length === 0) return false;
  if (!looksLikeCorrection(message)) return false;

  const candidate = buildCandidate({ message, history, origin: "chat" });
  if (!candidate) return false;

  // Email is used strictly as a rate-limit key (hashed in Supabase) and is never stored.
  const limit = await rateLimit(`learn:${viewer.email}`, { limit: DAILY_CAPTURE_LIMIT, windowMs: DAY_MS });
  if (!limit.ok) return false;

  const row = {
    ...candidate,
    conv_hash: convHash(conversationId, secret),
  };

  (async () => {
    if (typeof store.isCaptureEnabled === "function" && !(await store.isCaptureEnabled())) {
      return;
    }
    await store.addCandidate(row);
  })().catch((err) => console.warn("[Learning] capture failed:", err.message));
  return true;
}

export async function captureThumbsCorrection({
  viewer,
  logId,
  rating,
  comment,
  store = getLearningStore(),
} = {}) {
  if (!store || !viewer?.email) return false;
  if (rating !== -1) return false;
  if (typeof comment !== "string" || comment.trim().length < 5) return false;

  const limit = await rateLimit(`learn:${viewer.email}`, { limit: DAILY_CAPTURE_LIMIT, windowMs: DAY_MS });
  if (!limit.ok) return false;

  (async () => {
    if (typeof store.isCaptureEnabled === "function" && !(await store.isCaptureEnabled())) {
      return;
    }
    const log = await store.chatLogById(logId);
    if (!log?.answer) return;
    const candidate = buildCandidate({
      message: comment,
      history: [
        { role: "user", content: log.question || "" },
        { role: "assistant", content: log.answer },
      ],
      origin: "thumbs",
    });
    if (!candidate) return;
    await store.addCandidate({ ...candidate, conv_hash: null });
  })().catch((err) => console.warn("[Learning] thumbs capture failed:", err.message));

  return true;
}
