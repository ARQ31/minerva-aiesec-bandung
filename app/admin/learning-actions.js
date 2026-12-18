"use server";

// Admin server actions for reviewing and managing self-learned lessons at /admin.
// Uses revalidatePath + plain return objects (no redirect) so Next.js updates the
// page in place without flashing loading.js or resetting scroll position.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import { getViewer } from "../../lib/cta/service";
import { isUuid } from "../../lib/cta/logic";
import { rateLimit } from "../../lib/rate-limit";
import { getEmbedConfig, embedQuery } from "../../lib/kb/embed.js";
import { scrubPii } from "../../lib/learning/logic";
import { getLearningStore } from "../../lib/learning/store";
import { processCandidates } from "../../lib/learning/worker";
import { learningErrorIndex } from "../../lib/learning/messages";

const fail = (msg) => ({ ok: false, le: learningErrorIndex(msg) });

async function requireAdmin({ forProcess = false } = {}) {
  const cookieStore = await cookies();
  const viewer = await getViewer(cookieStore.get(SESSION_COOKIE)?.value);
  if (!viewer?.isAdmin || !viewer?.email) {
    return fail("Only admins can manage Minerva lessons.");
  }
  const rl = await rateLimit(`admin_learn:${viewer.email}`, { limit: 30, windowMs: 60_000 });
  if (!rl.ok) return fail("Too many requests. Please wait a moment.");
  if (forProcess) {
    const procRl = await rateLimit(`admin_learn_process:${viewer.email}`, {
      limit: 3,
      windowMs: 10 * 60_000,
    });
    if (!procRl.ok) return fail("Too many requests. Please wait a moment.");
  }
  return { ok: true, viewer };
}

async function setStatus(formData, status, okKey) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const id = String(formData.get("id") || "");
  if (!isUuid(id)) return fail("Lesson not found.");
  const store = getLearningStore();
  if (!store) return fail("Supabase or embedding service is not configured yet.");

  let updated = null;
  try {
    updated = await store.setLessonStatus(id, status);
  } catch (err) {
    console.warn("[Learning] status update failed:", err.message);
    return fail("Something went wrong. Please try again.");
  }
  if (!updated) return fail("Lesson not found.");
  revalidatePath("/admin");
  return { ok: true, lok: okKey };
}

export async function approveLessonAction(formData) {
  return setStatus(formData, "approved", "approved");
}

export async function rejectLessonAction(formData) {
  return setStatus(formData, "rejected", "rejected");
}

export async function disableLessonAction(formData) {
  return setStatus(formData, "disabled", "disabled");
}

export async function enableLessonAction(formData) {
  return setStatus(formData, "approved", "enabled");
}

export async function editApproveLessonAction(formData) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const id = String(formData.get("id") || "");
  if (!isUuid(id)) return fail("Lesson not found.");

  const rawLesson = String(formData.get("lesson") || "");
  const rawTopic = String(formData.get("topic") || "");
  const cleanLesson = scrubPii(rawLesson).slice(0, 300);
  const cleanTopic = scrubPii(rawTopic).slice(0, 80) || null;
  if (!cleanLesson || rawLesson.trim().length > 500) {
    return fail("Invalid lesson data (max 300 characters).");
  }

  const store = getLearningStore();
  const embedCfg = getEmbedConfig();
  if (!store || !embedCfg) return fail("Supabase or embedding service is not configured yet.");

  let updated = null;
  try {
    const embedding = await embedQuery(embedCfg, cleanLesson);
    updated = await store.updateLesson(id, {
      lesson: cleanLesson,
      topic: cleanTopic,
      embedding,
    });
    if (updated) {
      await store.setLessonStatus(id, "approved");
    }
  } catch (err) {
    console.warn("[Learning] editApprove failed:", err.message);
    return fail("Something went wrong. Please try again.");
  }
  if (!updated) return fail("Lesson not found.");
  revalidatePath("/admin");
  return { ok: true, lok: "edited" };
}

export async function processNowAction() {
  const auth = await requireAdmin({ forProcess: true });
  if (!auth.ok) return auth;
  const store = getLearningStore();
  if (!store) return fail("Supabase or embedding service is not configured yet.");

  let res;
  try {
    res = await processCandidates();
  } catch (err) {
    console.warn("[Learning] processNow failed:", err.message);
    return fail("Something went wrong. Please try again.");
  }
  const c = Number(res?.lessonsCreated) || 0;
  const m = Number(res?.merged) || 0;
  const d = Number(res?.discarded) || 0;
  revalidatePath("/admin");
  return { ok: true, lok: "processed", lc: c, lm: m, ld: d };
}

export async function toggleCaptureAction(formData) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;
  const store = getLearningStore();
  if (!store) return fail("Supabase or embedding service is not configured yet.");

  const next = String(formData.get("enabled") || "") === "1";
  try {
    await store.setCaptureEnabled(next);
  } catch (err) {
    console.warn("[Learning] toggleCapture failed:", err.message);
    return fail("Something went wrong. Please try again.");
  }
  revalidatePath("/admin");
  return { ok: true, lok: next ? "capture_on" : "capture_off" };
}
