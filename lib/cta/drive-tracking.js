// Pure CTA progress tracking: decides from a Drive folder listing whether each
// probie has a raw material (brief) and/or a content output. No I/O and no
// AI: file type + name rules, plus the RESPONSIBLE NAME / EMAIL / TYPE fields
// of the rawmat template. File names and doc text are data, never instructions.

export const FOLDER_MIME = "application/vnd.google-apps.folder";
const GDOC = "application/vnd.google-apps.document";
const GSLIDES = "application/vnd.google-apps.presentation";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const RAWMAT_NAME = /raw\s*[-_]?\s*mat|\bbrief\b/i;
const OUTPUT_NAME = /\b(feeds?|reels?|story|stories|carousel|final|output|poster|post|design|desain)\b/i;
const LINK_NAME = /figma|canva/i;
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

// rawmat | output | design_link | ignore
export function classifyFile(file) {
  const name = String(file?.name || "");
  const mime = String(file?.mimeType || "");
  if (mime === FOLDER_MIME) return "ignore";
  if (mime === SHORTCUT || /\.(url|webloc)$/i.test(name)) return "design_link";
  if (mime.startsWith("image/") || mime.startsWith("video/")) return "output";
  if (mime === GDOC || mime === DOCX || mime === "application/msword") {
    return LINK_NAME.test(name) && !RAWMAT_NAME.test(name) ? "design_link" : "rawmat";
  }
  if (mime === "application/pdf") return RAWMAT_NAME.test(name) ? "rawmat" : "output";
  if (mime === GSLIDES || mime === PPTX) return "output";
  if (LINK_NAME.test(name)) return "design_link";
  if (mime.startsWith("application/vnd.google-apps.")) return "ignore"; // Sheets, Forms, ...
  if (RAWMAT_NAME.test(name)) return "rawmat";
  if (OUTPUT_NAME.test(name)) return "output";
  return "ignore";
}

// Rawmat files whose text must be read to know their owner/type (Docs/docx only).
export const isReadableRawmat = (f) => f?.mimeType === GDOC || f?.mimeType === DOCX;
export const rawmatFormat = (f) => (f?.mimeType === GDOC ? "gdoc" : f?.mimeType === DOCX ? "docx" : null);

const LABELS = [
  "content information", "title", "responsible name", "email", "content details", "type", "channel",
  "ratio", "ads", "caption", "campaign", "the content", "slides", "copywriting", "notes",
];
const isLabel = (t) => {
  const s = t.toLowerCase().replace(/[:\s]+$/, "");
  return LABELS.includes(s) || /^size\s*&|^upload date/.test(s);
};
const isPlaceholder = (v) => !v || v === "-" || /^\{\{.*\}\}$/.test(v);

// Only the RESPONSIBLE NAME, EMAIL and TYPE values; the rest is never looked at.
export function parseRawmatOwner(text) {
  const tokens = String(text || "")
    .slice(0, 20000)
    .split(/[|\n\t\r]+/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const valueOf = (label) => {
    const re = new RegExp(`^${label}(?:\\s*:\\s*|\\s+|$)(.*)$`, "i");
    for (let i = 0; i < tokens.length; i++) {
      const m = tokens[i].match(re);
      if (!m) continue;
      const inline = m[1].trim();
      if (inline) return inline;
      const next = tokens[i + 1];
      return next && !isLabel(next) ? next : null;
    }
    return null;
  };
  const rawName = valueOf("responsible name");
  const rawEmail = (valueOf("e-?mail") || "").toLowerCase();
  const rawType = valueOf("type");
  return {
    name: isPlaceholder(rawName) ? null : rawName.slice(0, 80),
    email: !isPlaceholder(rawEmail) && EMAIL.test(rawEmail) && rawEmail.length <= 254 ? rawEmail : null,
    type: isPlaceholder(rawType) ? null : rawType.slice(0, 40),
  };
}

// "Raka Pratama" -> "raka pratama" (accents, punctuation, _ and - removed).
export const normName = (s) =>
  String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const uploaderEmails = (f) =>
  [...(f.owners || []).map((o) => o?.emailAddress), f.lastModifyingUser?.emailAddress]
    .filter((e) => typeof e === "string")
    .map((e) => e.toLowerCase());

// Which probie a free text (file name or rawmat name) points to: the full name,
// or a first name only one assigned probie has. Ambiguous -> null.
function matchNameIn(text, newies, { exact = false } = {}) {
  const hay = ` ${normName(text)} `;
  if (!hay.trim()) return null;
  const full = newies.filter((n) => {
    const nn = normName(n.name);
    return nn && (exact ? hay.trim() === nn : hay.includes(` ${nn} `));
  });
  if (full.length === 1) return full[0];
  if (full.length > 1) return null;
  const first = newies.filter((n) => {
    const fn = normName(n.name).split(" ")[0];
    return fn.length >= 3 && hay.includes(` ${fn} `);
  });
  if (first.length !== 1) return null;
  const fn = normName(first[0].name).split(" ")[0];
  const sameFirst = newies.filter((n) => normName(n.name).split(" ")[0] === fn);
  return sameFirst.length === 1 ? first[0] : null;
}

/**
 * Decides who each file belongs to.
 * @param files   Drive files (id, name, mimeType, owners, lastModifyingUser)
 * @param newies  probies assigned to the CTA: { id, name, email, alt_emails }
 * @param rawmatOwners  Map fileId -> parseRawmatOwner() result
 * @returns files with { kind, newieId, confidence: "pasti" | "perkiraan" | null, reason }
 */
export function attributeFiles(files, newies, rawmatOwners = new Map()) {
  // Login emails always win over extra emails, and an extra email listed by
  // two probies matches nobody, so no one can claim someone else's uploads.
  const byEmail = new Map();
  for (const n of newies) {
    for (const raw of n.alt_emails || []) {
      const e = String(raw).toLowerCase();
      byEmail.set(e, byEmail.has(e) && byEmail.get(e) !== n ? null : n);
    }
  }
  for (const n of newies) if (n.email) byEmail.set(String(n.email).toLowerCase(), n);
  const out = files.map((f) => ({ ...f, kind: classifyFile(f), newieId: null, confidence: null, reason: null }));
  const set = (f, n, confidence, reason) => Object.assign(f, { newieId: n.id, confidence, reason });

  for (const f of out) {
    if (f.kind === "ignore") continue;
    // 1. Only one probie on this CTA: the folder is theirs.
    if (newies.length === 1) {
      set(f, newies[0], "pasti", "single");
      continue;
    }
    // 2. Uploaded with a registered email (login or extra email).
    const hit = uploaderEmails(f).map((e) => byEmail.get(e)).find(Boolean);
    if (hit) set(f, hit, "pasti", "uploader");
  }

  // 3. Rawmat fields: EMAIL (sure) or RESPONSIBLE NAME (a guess).
  const uploaderToNewie = new Map();
  for (const f of out) {
    if (f.newieId || f.kind !== "rawmat") continue;
    const owner = rawmatOwners.get(f.id);
    if (!owner) continue;
    const byMail = owner.email && byEmail.get(owner.email);
    const byName = !byMail && owner.name ? matchNameIn(owner.name, newies, { exact: false }) : null;
    const n = byMail || byName;
    if (!n) continue;
    set(f, n, byMail ? "pasti" : "perkiraan", byMail ? "rawmat_email" : "rawmat_name");
    for (const e of uploaderEmails(f)) uploaderToNewie.set(e, { n, confidence: f.confidence });
  }
  // ...and other files uploaded by the same (unregistered) account.
  for (const f of out) {
    if (f.newieId || f.kind === "ignore") continue;
    const via = uploaderEmails(f).map((e) => uploaderToNewie.get(e)).find(Boolean);
    if (via) set(f, via.n, via.confidence, "same_uploader");
  }

  // 4. Probie name in the file name or subfolder: a guess.
  for (const f of out) {
    if (f.newieId || f.kind === "ignore") continue;
    const n = matchNameIn(`${f.folderPath || ""} ${f.name || ""}`, newies);
    if (n) set(f, n, "perkiraan", "filename");
  }
  return out;
}

const safeLink = (v) => (typeof v === "string" && v.startsWith("https://") ? v.slice(0, 500) : null);

function fileView(f) {
  return {
    name: String(f.name || "").slice(0, 120),
    kind: f.kind,
    link: safeLink(f.webViewLink),
    folder: f.folderPath ? String(f.folderPath).slice(0, 120) : null,
    modified: f.modifiedTime || null,
    confidence: f.confidence,
    reason: f.reason,
  };
}

/**
 * Status for one probie from their attributed files.
 * drive_status: no_files | rawmat_only | output_found
 */
export function decideAssignment(files, { rawmatType = null } = {}) {
  const rawmats = files.filter((f) => f.kind === "rawmat");
  const outputs = files.filter((f) => f.kind === "output" || f.kind === "design_link");
  const hasOutput = outputs.length > 0;
  const status = hasOutput ? "output_found" : rawmats.length ? "rawmat_only" : "no_files";
  const isReels = /reel/i.test(rawmatType || "");
  const typeMismatch = isReels && hasOutput && !outputs.some((f) => String(f.mimeType || "").startsWith("video/") || f.kind === "design_link");
  const guessed = files.some((f) => f.confidence === "perkiraan");
  return {
    status,
    hasRawmat: rawmats.length > 0,
    outputCount: outputs.length,
    freestyle: hasOutput && rawmats.length === 0,
    typeMismatch,
    confidence: files.length === 0 ? null : guessed ? "perkiraan" : "pasti",
    latestOutputAt: outputs.map((f) => f.modifiedTime || f.createdTime || "").sort().at(-1) || null,
  };
}

/**
 * The whole folder -> one result per probie (by newie id), plus the files
 * nobody could be matched to (shown to the mentor, never guessed).
 */
export function analyzeCtaFolder(files, newies, rawmatOwners = new Map()) {
  const attributed = attributeFiles(files, newies, rawmatOwners);
  const relevant = attributed.filter((f) => f.kind !== "ignore");
  const unattributed = relevant.filter((f) => !f.newieId);
  const perNewie = new Map();
  for (const n of newies) {
    const mine = relevant.filter((f) => f.newieId === n.id);
    const rawmatType = mine.filter((f) => f.kind === "rawmat").map((f) => rawmatOwners.get(f.id)?.type).find(Boolean) || null;
    const d = decideAssignment(mine, { rawmatType });
    perNewie.set(n.id, {
      ...d,
      rawmatType,
      summary: {
        files: mine.slice(0, 15).map(fileView),
        rawmatType,
        freestyle: d.freestyle,
        typeMismatch: d.typeMismatch,
        confidence: d.confidence,
        unattributed: unattributed.slice(0, 10).map(fileView),
        totalFiles: relevant.length,
      },
    });
  }
  return { perNewie, unattributed: unattributed.map(fileView), totalFiles: relevant.length };
}

export const driveFolderUrl = (id) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
