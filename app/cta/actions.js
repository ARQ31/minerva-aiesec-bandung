"use server";

// Newie form actions: mark own CTA done/open, disconnect Telegram, extra upload emails.
// Uses revalidatePath + plain return objects (no redirect) so updates happen in place
// without flashing loading.js or resetting scroll position.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import { getViewer, setMyCtaStatus, unlinkMyTelegram, updateMyAltEmails } from "../../lib/cta/service";
import { errorIndex } from "../../lib/cta/messages";
import { rateLimit } from "../../lib/rate-limit";

async function newieViewer() {
  const store = await cookies();
  const v = await getViewer(store.get(SESSION_COOKIE)?.value);
  if (!v.newie) return { ok: false, e: errorIndex("Registered members only.") };
  if (!(await rateLimit(`cta:${v.email}`, { limit: 30 })).ok) return { ok: false, e: 0 };
  return { ok: true, viewer: v };
}

async function run(fn, okKey) {
  let res;
  try {
    res = await fn();
  } catch (err) {
    console.warn("[CTA] action failed:", err.message);
    res = { ok: false, error: err.message === "Supabase is not configured yet." ? err.message : "Something went wrong. Please try again." };
  }
  if (!res.ok) return { ok: false, e: errorIndex(res.error) };
  revalidatePath("/cta");
  const key = typeof okKey === "function" ? okKey(res) : okKey;
  return { ok: true, okKey: key };
}

export async function markDoneAction(formData) {
  const auth = await newieViewer();
  if (!auth.ok) return auth;
  // On a Drive-tracked CTA this becomes "review" (the mentor confirms).
  return run(
    () => setMyCtaStatus(auth.viewer, formData.get("id"), "done"),
    (res) => (res.status === "review" ? "review_requested" : "done")
  );
}

export async function reopenAction(formData) {
  const auth = await newieViewer();
  if (!auth.ok) return auth;
  return run(() => setMyCtaStatus(auth.viewer, formData.get("id"), "open"), "reopened");
}

export async function unlinkTelegramAction() {
  const auth = await newieViewer();
  if (!auth.ok) return auth;
  return run(() => unlinkMyTelegram(auth.viewer), "tg_unlinked");
}

export async function updateAltEmailsAction(formData) {
  const auth = await newieViewer();
  if (!auth.ok) return auth;
  return run(() => updateMyAltEmails(auth.viewer, formData.get("altEmails")), "alt_emails_saved");
}
