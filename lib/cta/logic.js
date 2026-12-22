// Pure CTA logic: input validation, WIB dates, which reminder is due, and
// notification texts. No I/O, so it is fully unit-tested.

export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Jakarta, no DST
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

export const isUuid = (v) => typeof v === "string" && UUID.test(v);

// "2026-11-30T19:00" typed by a mentor in WIB -> ISO UTC string, or null.
export function parseWibDateTime(value) {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const utc = Date.UTC(y, mo - 1, d, h, mi) - WIB_OFFSET_MS;
  const check = new Date(utc + WIB_OFFSET_MS);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null; // e.g. 31 Feb
  return new Date(utc).toISOString();
}

// Calendar day in WIB, as a day number (for "how many days until").
const wibDay = (ms) => Math.floor((ms + WIB_OFFSET_MS) / DAY_MS);

export function formatWibDateTimeInput(dueIso) {
  const ms = new Date(dueIso).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 16);
}

export function daysUntil(dueIso, now = Date.now()) {
  return wibDay(new Date(dueIso).getTime()) - wibDay(now);
}

export function getDueStatus(dueIso, status = "open", now = Date.now()) {
  if (status === "done") {
    return { code: "done", label: "Done", tone: "done", isOverdue: false, isSoon: false, daysLeft: 0 };
  }
  const dueMs = new Date(dueIso).getTime();
  const daysLeft = daysUntil(dueIso, now);
  if (dueMs < now) {
    return { code: "overdue", label: "Overdue", tone: "late", isOverdue: true, isSoon: false, daysLeft };
  }
  if (daysLeft === 0) {
    return { code: "today", label: "Today", tone: "soon", isOverdue: false, isSoon: true, daysLeft: 0 };
  }
  if (daysLeft === 1) {
    return { code: "tomorrow", label: "Tomorrow", tone: "soon", isOverdue: false, isSoon: true, daysLeft: 1 };
  }
  if (daysLeft <= 3) {
    return { code: "soon", label: `${daysLeft} days left`, tone: "soon", isOverdue: false, isSoon: true, daysLeft };
  }
  return { code: "upcoming", label: `${daysLeft} days left`, tone: "neutral", isOverdue: false, isSoon: false, daysLeft };
}

// Which scheduled reminder applies today (the daily job runs ~08:00 WIB).
export function reminderKindFor(dueIso, now = Date.now()) {
  if (new Date(dueIso).getTime() <= now) return null; // already past
  const d = daysUntil(dueIso, now);
  return d === 3 ? "h3" : d === 1 ? "h1" : d === 0 ? "d0" : null;
}

export function formatDue(dueIso) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  }).format(new Date(dueIso)) + " WIB";
}

const clean = (v) => (typeof v === "string" ? v.trim() : "");

export function validateNewie({ email, name }) {
  const e = clean(email).toLowerCase();
  const n = clean(name);
  if (!EMAIL.test(e) || e.length > 254) return { error: "Invalid email address." };
  if (!n || n.length > 80) return { error: "Name is required (max 80 characters)." };
  return { value: { email: e, name: n } };
}

export function validateCta({ title, description, link, due, newieIds }, now = Date.now()) {
  const t = clean(title);
  const desc = clean(description);
  const l = clean(link);
  if (!t || t.length > 120) return { error: "Title is required (max 120 characters)." };
  if (desc.length > 1000) return { error: "Description must be 1000 characters or fewer." };
  if (l) {
    let u;
    try {
      u = new URL(l);
    } catch { }
    if (!u || u.protocol !== "https:" || l.length > 300) return { error: "Link must start with https:// (max 300 characters)." };
  }
  const dueAt = parseWibDateTime(due);
  if (!dueAt) return { error: "Invalid deadline." };
  const dueMs = new Date(dueAt).getTime();
  if (dueMs < now + 10 * 60 * 1000) return { error: "Deadline must be at least 10 minutes from now." };
  if (dueMs > now + 366 * DAY_MS) return { error: "Deadline must be within 1 year." };
  const ids = [...new Set((Array.isArray(newieIds) ? newieIds : [newieIds]).filter(isUuid))];
  if (ids.length === 0) return { error: "Select at least one member." };
  if (ids.length > 100) return { error: "Maximum 100 members per CTA." };
  return { value: { title: t, description: desc || null, link: l || null, dueAt, newieIds: ids } };
}

// ---- Telegram texts (HTML parse mode: everything user-written is escaped) ----
export function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const VALID_CHANNELS = ["both", "telegram", "gmail"];

export function normalizeChannel(ch) {
  return VALID_CHANNELS.includes(ch) ? ch : "both";
}

const HEADINGS = {
  created: "<b>New CTA from Team Leader</b>",
  nudge: "<b>CTA reminder from Team Leader</b>",
  h3: "<b>3 days until deadline</b>",
  h1: "<b>Due tomorrow!</b>",
  d0: "<b>Due today!</b>",
};

const EMAIL_SUBJECT_PREFIX = {
  created: "[Minerva New CTA]",
  nudge: "[CTA Reminder]",
  h3: "[D-3 Deadline]",
  h1: "[Due Tomorrow]",
  d0: "[Due Today]",
};

export function buildCtaEmailSubject(kind, { title }) {
  const prefix = EMAIL_SUBJECT_PREFIX[kind] || "[Minerva CTA]";
  const cleanTitle = String(title || "").replace(/[\r\n]+/g, " ").trim();
  return `${prefix} ${cleanTitle}`;
}

export function buildCtaEmailHtml(kind, { title, description, link, due_at }, { name, appUrl, driveUrl = null }) {
  const safeName = escapeHtml(name || "Member");
  const safeTitle = escapeHtml(title);
  const safeDue = escapeHtml(formatDue(due_at));
  const intro =
    kind === "created"
      ? `Hi ${safeName}, you have a new onboarding task from your mentor:`
      : `Hi ${safeName}, this is a reminder to complete the following onboarding task:`;

  return [
    `<div style="font-family: 'Lato', Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0a2540; line-height: 1.6;">`,
    `  <p style="margin: 0 0 12px;">${intro}</p>`,
    `  <div style="border: 1px solid #dbe4f0; border-radius: 12px; padding: 16px 20px; background: #f8fafc;">`,
    `    <h2 style="margin: 0 0 6px; font-size: 18px; color: #037ef3;">${safeTitle}</h2>`,
    `    <p style="margin: 0 0 8px; font-size: 13px; color: #475569;"><strong>Deadline:</strong> ${safeDue}</p>`,
    ...(description ? [`    <p style="margin: 8px 0 0; font-size: 14px; color: #1e293b;">${escapeHtml(description)}</p>`] : []),
    ...(link ? [`    <p style="margin: 12px 0 0;"><a href="${escapeHtml(link)}" style="color: #037ef3; font-weight: 600;">Open reference document</a></p>`] : []),
    ...(driveUrl
      ? [`    <p style="margin: 12px 0 0; font-size: 14px; color: #b45309;">Minerva has not found a content output in <a href="${escapeHtml(driveUrl)}" style="color: #037ef3; font-weight: 600;">this CTA's Drive folder</a> yet. Please upload your work there.</p>`]
      : []),
    `  </div>`,
    ...(appUrl
      ? [
        `  <p style="margin: 18px 0 0;"><a href="${escapeHtml(appUrl)}/cta" style="display: inline-block; background: #037ef3; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 8px;">Open CTA Page</a></p>`,
      ]
      : []),
    `  <p style="margin: 18px 0 0; font-size: 12px; color: #64748b;">Minerva · AIESEC in Bandung Onboarding Buddy</p>`,
    `</div>`,
  ].join("\n");
}

export function buildCtaMessage(kind, { title, description, link, due_at }, { name, appUrl, driveUrl = null }) {
  const lines = [
    HEADINGS[kind],
    "",
    `Hi ${escapeHtml(name)}! ${kind === "created" ? "You have a new CTA:" : "Don't forget this CTA:"}`,
    `<b>${escapeHtml(title)}</b>`,
    `Deadline: ${escapeHtml(formatDue(due_at))}`,
  ];
  if (description && kind === "created") lines.push("", escapeHtml(description));
  if (link) lines.push("", `Reference link: ${escapeHtml(link)}`);
  if (driveUrl) lines.push("", `Minerva has not found a content output in this CTA's Drive folder yet. Upload here: ${escapeHtml(driveUrl)}`);
  if (appUrl) lines.push("", `Mark as done at: ${escapeHtml(appUrl)}/cta`);
  return lines.join("\n");
}

export function buildOpenListMessage(name, assignments, appUrl) {
  const open = assignments.filter((a) => a.status === "open" || a.status === "review");
  if (open.length === 0) return `Hi ${escapeHtml(name)}! All your CTAs are completed.`;
  const items = open.slice(0, 15).map((a) => `• <b>${escapeHtml(a.cta.title)}</b>\n   ${escapeHtml(formatDue(a.cta.due_at))}`);
  return [`Hi ${escapeHtml(name)}! Here are your open CTAs:`, "", ...items, ...(appUrl ? ["", `Details: ${escapeHtml(appUrl)}/cta`] : [])].join("\n");
}

// ---- Drive tracking emails (to mentors) ----
const DRIVE_STATUS_TEXT = {
  no_files: "no files yet",
  rawmat_only: "rawmat only, no output yet",
  output_found: "output found",
};
export const driveStatusText = (s) => DRIVE_STATUS_TEXT[s] || "not checked yet";

export const cleanLine = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();
const DEFAULT_MENTOR_FOOTER =
  "Minerva · AIESEC in Bandung Onboarding Buddy. Results come from automatic checks of Drive file names &amp; types; please verify by opening the files.";
export const wrapEmail = (inner, footerHtml = DEFAULT_MENTOR_FOOTER) =>
  [
    `<div style="font-family: 'Lato', Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0a2540; line-height: 1.6;">`,
    ...inner,
    `  <p style="margin: 18px 0 0; font-size: 12px; color: #64748b;">${footerHtml}</p>`,
    `</div>`,
  ].join("\n");
export const button = (href, label) =>
  `  <p style="margin: 16px 0 0;"><a href="${escapeHtml(href)}" style="display: inline-block; background: #037ef3; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 8px;">${escapeHtml(label)}</a></p>`;

// items: [{ name, result: { outputCount, hasRawmat, freestyle, typeMismatch, confidence, rawmatType, summary } }]
export function buildMentorReviewEmail(cta, items, { appUrl, driveUrl }) {
  const subject = `[Minerva] Ready for review: ${cleanLine(cta.title)}`;
  const rows = items.map(({ name, result }) => {
    const notes = [
      `${result.outputCount} output`,
      result.hasRawmat ? `rawmat present${result.rawmatType ? ` (${result.rawmatType})` : ""}` : "without rawmat (freestyle)",
      ...(result.typeMismatch ? ["Reels rawmat but no video yet"] : []),
      ...(result.confidence === "perkiraan" ? ["file owner: estimated"] : []),
    ];
    const files = (result.summary?.files || [])
      .filter((f) => f.kind !== "rawmat")
      .slice(0, 5)
      .map((f) => (f.link ? `<a href="${escapeHtml(f.link)}" style="color: #037ef3;">${escapeHtml(f.name)}</a>` : escapeHtml(f.name)))
      .join(", ");
    return `    <li style="margin: 0 0 8px;"><strong>${escapeHtml(name)}</strong>: ${escapeHtml(notes.join(" · "))}${files ? `<br><span style="font-size: 13px;">${files}</span>` : ""}</li>`;
  });
  const html = wrapEmail([
    `  <p style="margin: 0 0 12px;">Hi Team Leader, Minerva found content outputs for the CTA below. Status is now <strong>Awaiting Team Leader review</strong>.</p>`,
    `  <div style="border: 1px solid #dbe4f0; border-radius: 12px; padding: 16px 20px; background: #f8fafc;">`,
    `    <h2 style="margin: 0 0 6px; font-size: 18px; color: #037ef3;">${escapeHtml(cta.title)}</h2>`,
    `    <p style="margin: 0 0 8px; font-size: 13px; color: #475569;"><strong>Deadline:</strong> ${escapeHtml(formatDue(cta.due_at))}${cta.drive_folder_path ? ` · ${escapeHtml(cta.drive_folder_path)}` : ""}</p>`,
    `    <ul style="margin: 8px 0 0; padding-left: 18px; font-size: 14px;">`,
    ...rows,
    `    </ul>`,
    `  </div>`,
    ...(driveUrl ? [`  <p style="margin: 12px 0 0;"><a href="${escapeHtml(driveUrl)}" style="color: #037ef3; font-weight: 600;">Open Drive folder</a></p>`] : []),
    ...(appUrl ? [button(`${appUrl}/mentor`, "Mark as done in Minerva")] : []),
  ]);
  return { subject, html };
}

// groups: [{ cta, driveUrl, items: [{ name, driveStatus }] }]
export function buildMentorDigestEmail(kind, groups, { appUrl }) {
  const when = kind === "d0" ? "today" : "tomorrow";
  const subject = `[Minerva] Members missing output uploads (due ${when})`;
  const blocks = groups.flatMap(({ cta, driveUrl, items }) => [
    `  <div style="border: 1px solid #dbe4f0; border-radius: 12px; padding: 14px 18px; background: #f8fafc; margin: 0 0 12px;">`,
    `    <h3 style="margin: 0 0 4px; font-size: 16px; color: #037ef3;">${escapeHtml(cta.title)}</h3>`,
    `    <p style="margin: 0 0 6px; font-size: 13px; color: #475569;">Deadline: ${escapeHtml(formatDue(cta.due_at))}</p>`,
    `    <ul style="margin: 0; padding-left: 18px; font-size: 14px;">`,
    ...items.map((i) => `      <li><strong>${escapeHtml(i.name)}</strong>: ${escapeHtml(driveStatusText(i.driveStatus))}</li>`),
    `    </ul>`,
    ...(driveUrl ? [`    <p style="margin: 8px 0 0; font-size: 13px;"><a href="${escapeHtml(driveUrl)}" style="color: #037ef3;">Open Drive folder</a></p>`] : []),
    `  </div>`,
  ]);
  const html = wrapEmail([
    `  <p style="margin: 0 0 12px;">Hi Team Leader, the deadline is ${when}. The members below have not uploaded a content output to their CTA Drive folder yet. Minerva has reminded them.</p>`,
    ...blocks,
    ...(appUrl ? [button(`${appUrl}/mentor`, "Open Team Leader Workspace")] : []),
  ]);
  return { subject, html };
}
