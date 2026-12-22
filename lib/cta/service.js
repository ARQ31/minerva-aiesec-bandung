// CTA use cases. Every function checks who is calling; pages and routes stay thin.
import { randomBytes, createHash } from "node:crypto";
import { rateLimit } from "../rate-limit";
import { getAuthConfig, readUserSession, isMentor, isAdmin, signToken, verifyToken } from "../admin-auth";
import { getCtaStore } from "./store";
import { getDigestStore } from "./digest-store";
import {
  wibWeekKey,
  wibWeekRangeLabel,
  mentorKey,
  buildMentorDigest,
  buildAdminOverview,
  renderDigestEmail,
} from "./digest";
import {
  validateNewie,
  validateCta,
  buildCtaMessage,
  buildCtaEmailSubject,
  buildCtaEmailHtml,
  buildOpenListMessage,
  normalizeChannel,
  reminderKindFor,
  isUuid,
  buildMentorReviewEmail,
  buildMentorDigestEmail,
} from "./logic";
import { analyzeCtaFolder, classifyFile, isReadableRawmat, rawmatFormat, parseRawmatOwner, driveFolderUrl } from "./drive-tracking";
import {
  getDriveConfig,
  getCtaDriveRoot,
  isDriveId,
  listFilesDeep,
  exportDocText,
  downloadFile,
  folderPathInside,
} from "../drive";
import { docxPlainText } from "../gdocs";
import { notifyNewie } from "../notify";
import { getGmailConfig, sendGmailMessage } from "../gmail";
import { getGcalConfig, buildCtaEvent, createCtaEvent, updateCtaEvent, deleteCtaEvent } from "../gcal";
import { getTelegramConfig, sendTelegramMessage, telegramStartUrl, parseTelegramUpdate } from "../telegram";
import { handleTelegramChatMessage, handleTelegramCallback, TELEGRAM_HELP } from "../telegram-chat";

const LINK_CODE_TTL_MS = 30 * 60 * 1000;
// Telegram link codes are stored hashed: a leaked database row can't be used
// to link someone else's account.
export const hashLinkCode = (code) => createHash("sha256").update(String(code)).digest("base64url");
const NOTIFY_CONCURRENCY = 5;
const appUrl = () => getAuthConfig()?.appUrl || process.env.APP_URL || "";

async function mapLimit(items, concurrency, fn) {
  if (!items.length) return [];
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

// Who is signed in, and as what. `newie` is loaded from the database.
export async function getViewer(cookieValue) {
  const cfg = getAuthConfig();
  const session = readUserSession(cfg, cookieValue);
  if (!session) return { cfg, email: null };
  const store = getCtaStore();
  let newie = null;
  if (store) {
    try {
      newie = await store.findNewieByEmail(session.email);
    } catch (err) {
      console.warn("[CTA] newie lookup failed:", err.message);
    }
  }
  return { cfg, email: session.email, isMentor: isMentor(cfg, session.email), isAdmin: isAdmin(cfg, session.email), newie };
}

function requireStore() {
  const store = getCtaStore();
  if (!store) throw new Error("Supabase is not configured yet.");
  return store;
}

const fail = (error) => ({ ok: false, error });

// ---------------- mentor ----------------
export async function addNewie(viewer, input) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  const v = validateNewie(input);
  if (v.error) return fail(v.error);
  try {
    await requireStore().addNewie({ ...v.value, createdBy: viewer.email });
    return { ok: true };
  } catch (err) {
    if (err.code === "23505") return fail("This email is already registered.");
    console.warn("[CTA] addNewie failed:", err.message);
    return fail("Failed to save member.");
  }
}

export async function removeNewie(viewer, id) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(id)) return fail("Invalid data.");
  await requireStore().removeNewie(id);
  return { ok: true };
}

// Extra Google accounts a probie uploads with: comma/space separated, max 5.
const ALT_EMAILS_ERROR = "Invalid alternate emails (max 5).";
export function parseAltEmails(raw, loginEmail = "") {
  const list = [...new Set(String(raw ?? "").slice(0, 1500).split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const extra = list.filter((e) => e !== String(loginEmail).toLowerCase());
  if (extra.length > 5 || extra.some((e) => validateNewie({ email: e, name: "x" }).error)) return { error: ALT_EMAILS_ERROR };
  return { value: extra };
}

export async function updateNewie(viewer, id, input) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(id)) return fail("Invalid data.");
  const v = validateNewie(input);
  if (v.error) return fail(v.error);
  let altEmails;
  if (input?.altEmails !== undefined && input?.altEmails !== null) {
    const alt = parseAltEmails(input.altEmails, v.value.email);
    if (alt.error) return fail(alt.error);
    altEmails = alt.value;
  }
  try {
    const updated = await requireStore().updateNewie(id, { ...v.value, altEmails });
    if (!updated) return fail("Member not found.");
    return { ok: true };
  } catch (err) {
    if (err.code === "23505") return fail("This email is already registered.");
    console.warn("[CTA] updateNewie failed:", err.message);
    return fail("Failed to update member.");
  }
}

// Creates the CTA, then notifies every assigned probie on selected channels.
export async function createCta(viewer, input, now = Date.now()) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  const v = validateCta(input, now);
  if (v.error) return fail(v.error);
  const channel = normalizeChannel(input?.channel);
  const folder = await resolveDriveFolder(input?.driveFolderId);
  if (folder.error) return fail(folder.error);
  const store = requireStore();
  const { cta, assignments } = await store.createCta(
    { ...v.value, createdBy: viewer.email, driveFolderId: folder.id, driveFolderPath: folder.path },
    v.value.newieIds
  );
  if (!cta) return fail("Something went wrong. Please try again.");
  const flags = await mapLimit(assignments, NOTIFY_CONCURRENCY, (a) => sendReminder(store, a, "created", channel));
  const notified = flags.filter(Boolean).length;
  const calendar = await syncCalendar(store, cta.id);
  return { ok: true, ctaId: cta.id, assigned: assignments.length, notified, calendar };
}

export async function updateCta(viewer, id, input, now = Date.now()) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(id)) return fail("Invalid data.");
  const v = validateCta(input, now);
  if (v.error) return fail(v.error);
  const channel = normalizeChannel(input?.channel);
  const store = requireStore();
  // Drive folder: only looked up again when the mentor picked a different one.
  let drive = {};
  if (input?.driveFolderId !== undefined && input?.driveFolderId !== null) {
    const current = await store.getCta(id);
    if (!current) return fail("CTA not found.");
    const wanted = String(input.driveFolderId).trim();
    if (wanted !== (current.drive_folder_id || "")) {
      const folder = await resolveDriveFolder(wanted);
      if (folder.error) return fail(folder.error);
      drive = { driveFolderId: folder.id, driveFolderPath: folder.path };
    }
  }
  let res;
  try {
    res = await store.updateCta(id, { ...v.value, ...drive }, v.value.newieIds);
  } catch (err) {
    console.warn("[CTA] updateCta failed:", err.message);
    return fail("Failed to update CTA.");
  }
  if (!res) return fail("CTA not found.");
  const added = res.addedAssignments || [];
  const flags = await mapLimit(added, NOTIFY_CONCURRENCY, (a) => sendReminder(store, a, "created", channel));
  const notified = flags.filter(Boolean).length;
  const calendar = await syncCalendar(store, id);
  return { ok: true, ctaId: id, added: added.length, notified, calendar };
}

export async function mentorSetAssignmentStatus(viewer, assignmentId, status) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(assignmentId) || !["open", "done"].includes(status)) return fail("Invalid data.");
  const ok = await requireStore().setAssignmentStatusByMentor(assignmentId, status);
  return ok ? { ok: true } : fail("CTA not found.");
}

export async function nudgeCta(viewer, ctaId, rawChannel = "both") {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(ctaId)) return fail("Invalid data.");
  const channel = normalizeChannel(rawChannel);
  const tgCfg = channel === "telegram" || channel === "both" ? getTelegramConfig() : null;
  const gmailCfg = channel === "gmail" || channel === "both" ? getGmailConfig() : null;

  if (channel === "telegram" && !tgCfg) return fail("Telegram bot is not configured yet.");
  if (channel === "gmail" && !gmailCfg) return fail("Gmail notifications are not configured yet.");
  if (channel === "both" && !tgCfg && !gmailCfg) return fail("Telegram bot is not configured yet.");

  const open = await requireStore().listOpenAssignmentsForCta(ctaId);
  if (open.length === 0) {
    return fail("No open members need a reminder.");
  }
  const targets = open.filter(
    (a) => (Boolean(tgCfg) && a.newie?.telegram_chat_id) || (Boolean(gmailCfg) && a.newie?.email)
  );
  if (targets.length === 0) {
    return fail(
      channel === "gmail"
        ? "No open members available to email."
        : "No members with active Telegram need a reminder."
    );
  }
  const results = await mapLimit(targets, NOTIFY_CONCURRENCY, (a) => {
    const html = buildCtaMessage("nudge", a.cta, { name: a.newie.name, appUrl: appUrl() });
    const emailSubject = buildCtaEmailSubject("nudge", a.cta);
    const emailHtml = buildCtaEmailHtml("nudge", a.cta, { name: a.newie.name, appUrl: appUrl() });
    return notifyNewie(a.newie, { html, emailSubject, emailHtml, channel });
  });
  const sent = results.filter((r) => r?.sent).length;
  if (sent === 0) return fail("Failed to send reminder. Please try again.");
  return { ok: true, sent };
}

export async function deleteCta(viewer, id) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(id)) return fail("Invalid data.");
  const store = requireStore();
  const gcal = getGcalConfig();
  if (gcal) {
    try {
      const eventId = (await store.getCtaForCalendar(id))?.cta.gcal_event_id;
      if (eventId) await deleteCtaEvent(gcal, eventId);
    } catch (err) {
      console.warn("[GCal] delete failed:", err.message);
    }
  }
  await store.deleteCta(id);
  return { ok: true };
}

// Creates or updates the CTA's Google Calendar event (attendees = assigned
// probies). Never fails the CTA itself: returns true when synced.
// ponytail: probies removed via removeNewie stay invited until the CTA is next edited.
async function syncCalendar(store, ctaId) {
  const gcal = getGcalConfig();
  if (!gcal) return false;
  try {
    const data = await store.getCtaForCalendar(ctaId);
    if (!data || data.emails.length === 0) return false;
    const event = buildCtaEvent(data.cta, data.emails, appUrl());
    const prevId = data.cta.gcal_event_id;
    const eventId = prevId ? await updateCtaEvent(gcal, prevId, event) : await createCtaEvent(gcal, event);
    if (eventId !== prevId) await store.setCtaEventId(ctaId, eventId);
    return true;
  } catch (err) {
    console.warn("[GCal] sync failed:", err.message);
    return false;
  }
}

// ---------------- Drive progress tracking ----------------
const FOLDER_ERROR = "Invalid Drive folder or outside the Integrated folder.";
const DRIVE_READ_ERROR = "Failed to read Drive folder. Please try again.";
const RAWMAT_READ_LIMIT = 6;

// Form value -> { id, path } (both null = no tracking), or { error }.
// The folder must be a subfolder of CTA_DRIVE_ROOT_ID (checked with Drive).
async function resolveDriveFolder(raw) {
  const id = String(raw ?? "").trim();
  if (!id) return { id: null, path: null };
  if (!isDriveId(id)) return { error: FOLDER_ERROR };
  const cfg = getDriveConfig();
  const root = getCtaDriveRoot();
  if (!cfg || !root) return { error: "Google Drive is not configured yet." };
  try {
    const names = await folderPathInside(cfg, id, root);
    if (!names || names.length === 0) return { error: FOLDER_ERROR };
    return { id, path: names.join(" / ").slice(0, 300) };
  } catch (err) {
    console.warn("[Drive] folder check failed:", err.message);
    return { error: DRIVE_READ_ERROR };
  }
}

// RESPONSIBLE NAME / EMAIL / TYPE of the rawmat docs (a few per CTA).
async function readRawmatOwners(cfg, files) {
  const owners = new Map();
  const targets = files.filter((f) => isReadableRawmat(f) && classifyFile(f) === "rawmat").slice(0, RAWMAT_READ_LIMIT);
  await mapLimit(targets, 3, async (f) => {
    try {
      const text =
        rawmatFormat(f) === "gdoc" ? await exportDocText(cfg, f.id) : docxPlainText(await downloadFile(cfg, f.id));
      owners.set(f.id, parseRawmatOwner(text));
    } catch (err) {
      console.warn("[Drive] rawmat read failed:", err.message);
    }
  });
  return owners;
}

function mentorRecipients(cta) {
  const creator = String(cta?.created_by || "").trim().toLowerCase();
  if (creator.includes("@")) return [creator];
  return [...(getAuthConfig()?.adminEmails || [])].slice(0, 5);
}

async function emailMentors(cta, { subject, html }) {
  const gmail = getGmailConfig();
  const to = mentorRecipients(cta);
  if (!gmail || to.length === 0) return false;
  const sent = await Promise.all(
    to.map((addr) =>
      sendGmailMessage(gmail, { to: addr, subject, html })
        .then(() => true)
        .catch((err) => {
          console.warn("[CTA] mentor email failed:", err.message);
          return false;
        })
    )
  );
  return sent.some(Boolean);
}

// One "siap direview" email per CTA for the probies not reported yet.
async function notifyMentorReview(store, cta, items) {
  if (!getGmailConfig() || items.length === 0) return false;
  const claimed = [];
  for (const it of items) if (await store.claimReminder(it.a.id, "review")) claimed.push(it);
  if (claimed.length === 0) return false;
  const email = buildMentorReviewEmail(
    cta,
    claimed.map(({ a, r }) => ({ name: a.newie.name, result: r })),
    { appUrl: appUrl(), driveUrl: driveFolderUrl(cta.drive_folder_id) }
  );
  const ok = await emailMentors(cta, email);
  if (!ok) await Promise.all(claimed.map((it) => store.releaseReminder(it.a.id, "review")));
  return ok;
}

const timeOf = (v) => {
  const t = Date.parse(v || "");
  return Number.isFinite(t) ? t : 0;
};

/**
 * Lists the CTA's Drive folder, saves what was found for each probie, and
 * moves "open" -> "review" when an output is there (newer than the mentor's
 * last "Kembalikan"). The mentor is emailed once per probie.
 * Returns null when Drive or the folder isn't set up.
 */
export async function checkCtaDrive(store, cta, { now = Date.now() } = {}) {
  const cfg = getDriveConfig();
  if (!cfg || !cta?.drive_folder_id) return null;
  const list = await store.listAssignmentsForCta(cta.id);
  const perAssignment = new Map();
  if (list.length === 0) return { perAssignment, newlyReview: 0, files: 0, unattributed: 0 };

  const files = await listFilesDeep(cfg, cta.drive_folder_id);
  const owners = await readRawmatOwners(cfg, files);
  const { perNewie, unattributed } = analyzeCtaFolder(files, list.map((a) => a.newie), owners);
  const nowIso = new Date(now).toISOString();
  const toNotify = [];
  let newlyReview = 0;

  await mapLimit(list, NOTIFY_CONCURRENCY, async (a) => {
    const r = perNewie.get(a.newie.id);
    await store.saveDriveResult(a.id, { status: r.status, summary: r.summary }, nowIso);
    let status = a.status;
    const fresh = !a.returned_at || timeOf(r.latestOutputAt) > timeOf(a.returned_at);
    if (status === "open" && r.status === "output_found" && fresh && (await store.moveToReview(a.id, nowIso))) {
      status = "review";
      newlyReview++;
    }
    if (status === "review" && !a.review_notified_at) toNotify.push({ a, r });
    perAssignment.set(a.id, { ...r, assignmentStatus: status, name: a.newie.name });
  });

  await notifyMentorReview(store, cta, toNotify);
  return { perAssignment, newlyReview, files: files.length, unattributed: unattributed.length };
}

// Mentor's "Cek sekarang" button (and the chat tool).
export async function checkCtaNow(viewer, ctaId) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!isUuid(ctaId)) return fail("Invalid data.");
  if (!getDriveConfig()) return fail("Google Drive is not configured yet.");
  const store = requireStore();
  const cta = await store.getCta(ctaId);
  if (!cta) return fail("CTA not found.");
  if (!cta.drive_folder_id) return fail("This CTA is not linked to a Drive folder yet.");
  let res;
  try {
    res = await checkCtaDrive(store, cta);
  } catch (err) {
    console.warn("[Drive] check failed:", err.message);
    return fail(DRIVE_READ_ERROR);
  }
  return {
    ok: true,
    ctaId,
    title: cta.title,
    folder: cta.drive_folder_path,
    files: res.files,
    newlyReview: res.newlyReview,
    unattributedFiles: res.unattributed,
    probies: [...res.perAssignment.values()].map((p) => ({
      name: p.name,
      status: p.assignmentStatus,
      driveStatus: p.status,
      hasRawmat: p.hasRawmat,
      outputCount: p.outputCount,
      freestyle: p.freestyle,
      typeMismatch: p.typeMismatch,
      confidence: p.confidence,
    })),
  };
}

// H-1 / day-of: one email per mentor listing probies without an output.
async function sendMentorDigests(store, entries) {
  if (!getGmailConfig() || entries.length === 0) return 0;
  const groups = new Map(); // `${kind}|${mentor}` -> Map ctaId -> { cta, items }
  for (const e of entries) {
    for (const mentor of mentorRecipients(e.a.cta)) {
      const key = `${e.kind}|${mentor}`;
      if (!groups.has(key)) groups.set(key, { kind: e.kind, mentor, ctas: new Map(), claimed: [] });
      const g = groups.get(key);
      if (!g.ctas.has(e.a.cta.id)) g.ctas.set(e.a.cta.id, { cta: e.a.cta, driveUrl: driveFolderUrl(e.a.cta.drive_folder_id), items: [] });
      g.ctas.get(e.a.cta.id).items.push({ name: e.a.newie.name, driveStatus: e.driveStatus, a: e.a });
    }
  }
  let sent = 0;
  for (const g of groups.values()) {
    // Claim per assignment so a rerun of the job never repeats the digest.
    const ctaGroups = [];
    for (const c of g.ctas.values()) {
      const items = [];
      for (const it of c.items) if (await store.claimReminder(it.a.id, `mentor_${g.kind}`)) items.push(it);
      if (items.length) ctaGroups.push({ ...c, items });
    }
    if (ctaGroups.length === 0) continue;
    const email = buildMentorDigestEmail(g.kind, ctaGroups, { appUrl: appUrl() });
    const ok = await sendGmailMessage(getGmailConfig(), { to: g.mentor, ...email })
      .then(() => true)
      .catch((err) => {
        console.warn("[CTA] mentor digest failed:", err.message);
        return false;
      });
    if (ok) sent++;
    else for (const c of ctaGroups) for (const it of c.items) await store.releaseReminder(it.a.id, `mentor_${g.kind}`);
  }
  return sent;
}

// ---------------- newie ----------------
// On a Drive-tracked CTA a probie can't close it themselves: "done" becomes
// "review" and the mentor confirms.
export async function setMyCtaStatus(viewer, assignmentId, status) {
  if (!viewer?.newie) return fail("Registered members only.");
  if (!isUuid(assignmentId) || !["open", "done"].includes(status)) return fail("Invalid data.");
  const store = requireStore();
  let target = status;
  if (status === "done") {
    const mine = (await store.listAssignmentsForNewie(viewer.newie.id)).find((a) => a.id === assignmentId);
    if (!mine) return fail("CTA not found.");
    if (mine.cta?.drive_folder_id) target = "review";
  }
  const ok = await store.setAssignmentStatus(assignmentId, viewer.newie.id, target);
  return ok ? { ok: true, status: target } : fail("CTA not found.");
}

export async function updateMyAltEmails(viewer, raw) {
  if (!viewer?.newie) return fail("Registered members only.");
  const alt = parseAltEmails(raw, viewer.newie.email);
  if (alt.error) return fail(alt.error);
  const store = requireStore();
  // Another probie's login email can't be claimed as an extra email.
  for (const e of alt.value) {
    const other = await store.findNewieByEmail(e);
    if (other && other.id !== viewer.newie.id) return fail(ALT_EMAILS_ERROR);
  }
  const ok = await store.setAltEmails(viewer.newie.id, alt.value);
  return ok ? { ok: true } : fail("Member not found.");
}

// Returns the t.me link that connects this newie's Telegram (one-time code).
export async function startTelegramLink(viewer, now = Date.now()) {
  if (!viewer?.newie) return fail("Registered members only.");
  const tg = getTelegramConfig();
  if (!tg) return fail("Telegram bot is not configured yet.");
  const code = randomBytes(24).toString("base64url"); // 32 chars, fits Telegram's 64
  try {
    await requireStore().setLinkCode(viewer.newie.id, hashLinkCode(code), new Date(now + LINK_CODE_TTL_MS).toISOString());
  } catch (err) {
    console.warn("[CTA] setLinkCode failed:", err.message);
    return fail("Failed to connect Telegram. Please try again.");
  }
  return { ok: true, url: telegramStartUrl(tg, code) };
}

export async function unlinkMyTelegram(viewer) {
  if (!viewer?.newie) return fail("Registered members only.");
  await requireStore().unlinkNewie(viewer.newie.id);
  return { ok: true };
}

// ---------------- notifications ----------------
// Claims the reminder slot first so it is sent at most once; frees it again
// if sending fails, so the next run can retry.
async function sendReminder(store, assignment, kind, channel = "both", { driveUrl = null } = {}) {
  const canTg = (channel === "telegram" || channel === "both") && getTelegramConfig() && assignment.newie?.telegram_chat_id;
  const canGmail = (channel === "gmail" || channel === "both") && getGmailConfig() && assignment.newie?.email;
  if (!canTg && !canGmail) return false;
  if (!(await store.claimReminder(assignment.id, kind))) return false;
  const opts = { name: assignment.newie.name, appUrl: appUrl(), driveUrl };
  const html = buildCtaMessage(kind, assignment.cta, opts);
  const emailSubject = buildCtaEmailSubject(kind, assignment.cta);
  const emailHtml = buildCtaEmailHtml(kind, assignment.cta, opts);
  const res = await notifyNewie(assignment.newie, { html, emailSubject, emailHtml, channel });
  if (!res.sent) await store.releaseReminder(assignment.id, kind);
  return res.sent;
}

// Daily job (~08:00 WIB): H-3, H-1 and day-of reminders, plus "new CTA"
// messages that could not be sent before (e.g. Telegram connected later).
// H-1 and day-of on a Drive-tracked CTA: the folder is checked first. Output
// there -> "review" + mentor email, no nag. No output -> the probie reminder
// links the folder, and the mentor gets one digest of who isn't done.
export async function runReminders(now = Date.now()) {
  const store = requireStore();
  const open = await store.listOpenAssignments();
  const result = { checked: open.length, sent: 0, skipped: 0, review: 0, mentorDigests: 0 };
  const driveOn = Boolean(getDriveConfig());
  const checks = new Map(); // one Drive check per CTA per run
  const checkOnce = (cta) => {
    if (!checks.has(cta.id)) {
      checks.set(
        cta.id,
        checkCtaDrive(store, cta, { now }).catch((err) => {
          console.warn("[Drive] check failed:", err.message);
          return null;
        })
      );
    }
    return checks.get(cta.id);
  };
  const digest = [];

  await mapLimit(open, NOTIFY_CONCURRENCY, async (a) => {
    let sentCreated = false;
    if (!a.notified_created_at) {
      sentCreated = await sendReminder(store, a, "created", "telegram");
      if (sentCreated) result.sent++;
      else result.skipped++;
    }
    const due = reminderKindFor(a.cta.due_at, now);
    let driveUrl = null;
    if ((due === "h1" || due === "d0") && driveOn && a.cta.drive_folder_id) {
      const r = (await checkOnce(a.cta))?.perAssignment.get(a.id);
      if (r?.assignmentStatus === "review") {
        result.review++;
        return;
      }
      if (r && r.status !== "output_found") {
        driveUrl = driveFolderUrl(a.cta.drive_folder_id);
        if (!a[`mentor_alert_${due}_at`]) digest.push({ kind: due, a, driveStatus: r.status });
      }
    }
    if (!sentCreated && due && !a[{ h3: "reminded_h3_at", h1: "reminded_h1_at", d0: "reminded_d0_at" }[due]]) {
      if (await sendReminder(store, a, due, "both", { driveUrl })) result.sent++;
      else result.skipped++;
    }
  });
  result.mentorDigests = await sendMentorDigests(store, digest);
  return result;
}

// ---------------- Telegram bot commands ----------------
export async function handleTelegramUpdate(update) {
  const parsed = parseTelegramUpdate(update);
  const tg = getTelegramConfig();
  if (!parsed || !tg) return { handled: false };
  // Anyone can message the bot: cap work and replies per chat.
  if (!(await rateLimit(`tgchat:${parsed.chatId}`, { limit: 20 })).ok) return { handled: true, limited: true };
  const store = requireStore();

  if (parsed.kind === "callback") {
    return handleTelegramCallback(parsed, { tg, ctaStore: store, authCfg: getAuthConfig() });
  }

  const msg = parsed;
  const reply = (html) => sendTelegramMessage(tg, msg.chatId, html).catch((err) => console.warn("[Telegram] reply failed:", err.message));

  if (msg.command === "start" && msg.arg) {
    const newie = await store.consumeLinkCode(hashLinkCode(msg.arg), { chatId: msg.chatId, username: msg.username });
    if (!newie) {
      await reply("This link is expired or invalid. Open the CTA page in Minerva and click <b>Connect Telegram</b> again.");
      return { handled: true, linked: false };
    }
    const assignments = await store.listAssignmentsForNewie(newie.id);
    // The summary covers every open CTA, so their "new CTA" message is done.
    for (const a of assignments) if (a.status === "open" && !a.notified_created_at) await store.claimReminder(a.id, "created");
    await reply(`Telegram connected to Minerva!\n\n${buildOpenListMessage(newie.name, assignments, appUrl())}`);
    return { handled: true, linked: true };
  }

  if (msg.command === "cta") {
    const newie = await store.findNewieByChat(msg.chatId);
    if (newie) {
      await reply(buildOpenListMessage(newie.name, await store.listAssignmentsForNewie(newie.id), appUrl()));
      return { handled: true };
    }
    await reply(TELEGRAM_HELP);
    return { handled: true };
  }

  if (msg.command === "stop") {
    const newie = await store.findNewieByChat(msg.chatId);
    if (newie) {
      await store.unlinkChat(msg.chatId);
      await reply("Telegram disconnected from Minerva. You will no longer receive reminders.");
      return { handled: true };
    }
    await reply(TELEGRAM_HELP);
    return { handled: true };
  }

  return handleTelegramChatMessage(msg, { tg, ctaStore: store, authCfg: getAuthConfig() });
}


// ---------------- weekly mentor digest ----------------
const DIGEST_CONCURRENCY = 3;
const DIGEST_UNSUB_TTL_SEC = 60 * 24 * 60 * 60;
const DIGEST_LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const DIGEST_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export function buildUnsubscribeUrl(cfg, email, nowMs = Date.now()) {
  if (!cfg?.sessionSecret || !cfg?.appUrl) return "";
  const k = mentorKey(email, cfg.sessionSecret);
  const token = signToken(
    { p: "digest_unsub", k, exp: Math.floor(nowMs / 1000) + DIGEST_UNSUB_TTL_SEC },
    cfg.sessionSecret
  );
  return `${cfg.appUrl.replace(/\/+$/, "")}/mentor/digest?t=${encodeURIComponent(token)}`;
}

export function verifyUnsubscribeToken(token, nowMs = Date.now(), cfg = getAuthConfig()) {
  if (!cfg?.sessionSecret || typeof token !== "string" || !token) return null;
  const payload = verifyToken(token, cfg.sessionSecret, Math.floor(nowMs / 1000));
  if (!payload || payload.p !== "digest_unsub" || typeof payload.k !== "string" || !/^[0-9a-f]{64}$/.test(payload.k)) {
    return null;
  }
  return payload;
}

export async function getWeeklyDigestPref(viewer, { digestStore = getDigestStore() } = {}) {
  if (!viewer?.isMentor || !viewer?.cfg?.sessionSecret || !digestStore) return true;
  try {
    return await digestStore.getPref(mentorKey(viewer.email, viewer.cfg.sessionSecret));
  } catch (err) {
    console.warn("[Digest] pref load failed:", err.message);
    return true;
  }
}

export async function setWeeklyDigestPref(viewer, enabled, { digestStore = getDigestStore() } = {}) {
  if (!viewer?.isMentor) return fail("Team Leaders only.");
  if (!digestStore) return fail("Supabase is not configured yet.");
  await digestStore.setWeeklyEnabled(mentorKey(viewer.email, viewer.cfg.sessionSecret), Boolean(enabled));
  return { ok: true, enabled: Boolean(enabled) };
}

export async function unsubscribeDigestByToken(
  token,
  { nowMs = Date.now(), cfg = getAuthConfig(), digestStore = getDigestStore() } = {}
) {
  const payload = verifyUnsubscribeToken(token, nowMs, cfg);
  if (!payload) return fail("Invalid or expired unsubscribe link.");
  if (!digestStore) return fail("Supabase is not configured yet.");
  await digestStore.setWeeklyEnabled(payload.k, false, new Date(nowMs).toISOString());
  return { ok: true };
}

export async function purgeOldDigestLogs(nowMs = Date.now(), { digestStore = getDigestStore() } = {}) {
  if (!digestStore) return false;
  try {
    await digestStore.purgeLog(new Date(nowMs - DIGEST_LOG_RETENTION_MS).toISOString());
    return true;
  } catch (err) {
    console.warn("[Digest] log purge failed:", err.message);
    return false;
  }
}

export async function sendWeeklyDigests(
  now = Date.now(),
  {
    onlyEmail = null,
    force = false,
    cfg = getAuthConfig(),
    gmail = getGmailConfig(),
    store = getCtaStore(),
    digestStore = getDigestStore(),
    sendEmail = sendGmailMessage,
  } = {}
) {
  if (!cfg || !gmail || !store || !digestStore) {
    return { skipped: "not_configured", sent: 0, skippedDisabled: 0, skippedEmpty: 0, failed: 0 };
  }

  const recipients = onlyEmail
    ? [String(onlyEmail).trim().toLowerCase()].filter(Boolean)
    : [...new Set([...(cfg.mentorEmails || []), ...(cfg.adminEmails || [])].map((e) => String(e).trim().toLowerCase()).filter(Boolean))];

  const result = { sent: 0, skippedDisabled: 0, skippedEmpty: 0, failed: 0 };
  if (recipients.length === 0) return result;

  const sinceIso = new Date(now - DIGEST_WINDOW_MS).toISOString();
  const ctas = await store.listCtasForDigest(sinceIso);

  const assignmentIds = [];
  for (const cta of ctas) {
    if (!cta.drive_folder_id) continue;
    for (const a of cta.assignments || []) {
      if (a?.id) assignmentIds.push(a.id);
    }
  }
  const brandVerdicts =
    assignmentIds.length > 0 && typeof store.latestBrandVerdicts === "function"
      ? await store.latestBrandVerdicts(assignmentIds)
      : new Map();

  const keys = recipients.map((email) => mentorKey(email, cfg.sessionSecret));
  const prefs = force ? new Map() : await digestStore.getPrefs(keys);
  const weekKey = wibWeekKey(now);
  const weekLabel = wibWeekRangeLabel(now);
  const nowIso = new Date(now).toISOString();

  await mapLimit(recipients, DIGEST_CONCURRENCY, async (email) => {
    const key = mentorKey(email, cfg.sessionSecret);
    if (!force && prefs.get(key) === false) {
      result.skippedDisabled++;
      return;
    }

    const ownCtas = ctas.filter((c) => String(c.created_by || "").trim().toLowerCase() === email);
    const mentorSections = buildMentorDigest(ownCtas, { nowMs: now, appUrl: cfg.appUrl, brandVerdicts });
    const adminOverview = isAdmin(cfg, email) ? buildAdminOverview(ctas, { nowMs: now }) : null;

    if (!mentorSections && !adminOverview) {
      result.skippedEmpty++;
      return;
    }

    if (!force) {
      const claimed = await digestStore.claimWeek(key, weekKey, nowIso);
      if (!claimed) return;
    }

    const { subject, html } = renderDigestEmail({
      mentorSections,
      adminOverview,
      appUrl: cfg.appUrl,
      unsubscribeUrl: buildUnsubscribeUrl(cfg, email, now),
      weekLabel,
    });

    try {
      await sendEmail(gmail, { to: email, subject, html });
      result.sent++;
    } catch (err) {
      console.warn("[Digest] send failed:", err.message);
      if (!force) {
        await digestStore.releaseWeek(key, weekKey).catch(() => {});
      }
      result.failed++;
    }
  });

  return result;
}
