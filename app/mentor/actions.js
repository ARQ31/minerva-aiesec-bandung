"use server";

// Mentor form actions. Each one re-checks the session (getViewer) before
// touching data; Next.js also rejects cross-site action calls (Origin check).
// Uses revalidatePath + plain return objects (no redirect) so updates happen
// in place without flashing loading.js or resetting scroll position.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import {
  getViewer,
  addNewie,
  updateNewie,
  removeNewie,
  createCta,
  updateCta,
  deleteCta,
  mentorSetAssignmentStatus,
  nudgeCta,
  checkCtaNow,
  setWeeklyDigestPref,
  sendWeeklyDigests,
} from "../../lib/cta/service";
import { getGmailConfig } from "../../lib/gmail";
import { errorIndex } from "../../lib/cta/messages";
import { rateLimit } from "../../lib/rate-limit";

async function viewer() {
  const store = await cookies();
  return getViewer(store.get(SESSION_COOKIE)?.value);
}

function done(res, okKey, extra = {}) {
  if (!res.ok) return { ok: false, e: errorIndex(res.error) };
  revalidatePath("/mentor");
  return { ok: true, okKey, ...extra };
}

async function guard(v) {
  if (!v.isMentor) return { ok: false, e: errorIndex("Team Leaders only.") };
  if (!(await rateLimit(`mentor:${v.email}`, { limit: 30 })).ok) return { ok: false, e: 0 };
  return null;
}

async function safe(fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn("[Mentor] action failed:", err.message);
    return { ok: false, error: err.message === "Supabase is not configured yet." ? err.message : "Something went wrong. Please try again." };
  }
}

export async function addNewieAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const res = await safe(() => addNewie(v, { email: formData.get("email"), name: formData.get("name") }));
  return done(res, "newie_added");
}

export async function updateNewieAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const res = await safe(() =>
    updateNewie(v, formData.get("id"), {
      email: formData.get("email"),
      name: formData.get("name"),
      altEmails: formData.get("altEmails"),
    })
  );
  return done(res, "newie_updated");
}

export async function removeNewieAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  return done(await safe(() => removeNewie(v, formData.get("id"))), "newie_removed");
}

export async function createCtaAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const res = await safe(() =>
    createCta(v, {
      title: formData.get("title"),
      description: formData.get("description"),
      link: formData.get("link"),
      due: formData.get("due"),
      newieIds: formData.getAll("newieIds"),
      channel: formData.get("channel"),
      driveFolderId: formData.get("driveFolderId"),
    })
  );
  return done(
    res,
    "cta_created",
    res.ok ? { a: res.assigned, n: res.notified, ...(res.calendar ? { c: 1 } : {}) } : {}
  );
}

export async function updateCtaAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const res = await safe(() =>
    updateCta(v, formData.get("id"), {
      title: formData.get("title"),
      description: formData.get("description"),
      link: formData.get("link"),
      due: formData.get("due"),
      newieIds: formData.getAll("newieIds"),
      channel: formData.get("channel"),
      driveFolderId: formData.get("driveFolderId"),
    })
  );
  return done(res, "cta_updated", res.ok && res.notified ? { n: res.notified } : {});
}

export async function toggleAssignmentByMentorAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const res = await safe(() =>
    mentorSetAssignmentStatus(v, formData.get("assignmentId"), formData.get("status"))
  );
  return done(res, "assignment_toggled");
}

export async function nudgeCtaAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const channel = formData.get("channel");
  const res = await safe(() => nudgeCta(v, formData.get("id"), channel));
  const okKey =
    channel === "gmail"
      ? "cta_nudged_gmail"
      : channel === "telegram"
        ? "cta_nudged_telegram"
        : "cta_nudged";
  return done(res, okKey, res.ok ? { n: res.sent } : {});
}

export async function deleteCtaAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  return done(await safe(() => deleteCta(v, formData.get("id"))), "cta_deleted");
}

// Mentor's decision on a "Menunggu review mentor" assignment: done or back to open.
export async function reviewAssignmentAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const status = formData.get("status");
  const res = await safe(() => mentorSetAssignmentStatus(v, formData.get("assignmentId"), status));
  return done(res, status === "done" ? "review_done" : "review_returned");
}

// "Check now": reads the CTA's Drive folder right away.
export async function checkCtaNowAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  if (!(await rateLimit(`drive_check:${v.email}`, { limit: 10 })).ok) return { ok: false, e: 0 };
  const res = await safe(() => checkCtaNow(v, formData.get("id")));
  return done(res, res.ok && res.newlyReview > 0 ? "drive_review" : "drive_checked");
}

export async function setWeeklyDigestAction(formData) {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  const enabled = String(formData.get("enabled") || "") === "true";
  const res = await safe(() => setWeeklyDigestPref(v, enabled));
  return done(res, enabled ? "digest_on" : "digest_off");
}

export async function sendDigestPreviewAction() {
  const v = await viewer();
  const blocked = await guard(v);
  if (blocked) return blocked;
  if (!getGmailConfig()) {
    return { ok: false, e: errorIndex("Gmail notifications are not configured yet.") };
  }
  if (!(await rateLimit(`digest_preview:${v.email}`, { limit: 5, windowMs: 3_600_000 })).ok) {
    return { ok: false, e: errorIndex("Preview limit reached (max 5 per hour). Please try again later.") };
  }
  const res = await safe(async () => {
    const out = await sendWeeklyDigests(Date.now(), { onlyEmail: v.email, force: true });
    if (out.skipped === "not_configured") return { ok: false, error: "Gmail notifications are not configured yet." };
    if (out.skippedEmpty > 0) return { ok: false, error: "Nothing to report in the weekly digest right now." };
    if (out.sent < 1) return { ok: false, error: "Something went wrong. Please try again." };
    return { ok: true };
  });
  return done(res, "digest_preview_sent");
}
