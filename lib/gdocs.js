// Google Docs Raw Material client (create via Drive v3 .docx import + read via Docs v1 REST).
// Zero external packages: reuses Gmail OAuth2 refresh token (needs drive.file + documents.readonly)
// and fills lib/templates/raw-material-template.docx in memory via node:zlib.
import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { fetchWithTimeout } from "./http";
import { getGmailConfig, getAccessToken } from "./gmail";
import { stripAllEmojis } from "./chat-engine";
import { lintCopy } from "./agent/tools/lint-copy";

const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
const DOCS_URL = "https://docs.googleapis.com/v1/documents";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const GDOC_MIME = "application/vnd.google-apps.document";
const DEFAULT_TEMPLATE_PATH = path.join(process.cwd(), "lib", "templates", "raw-material-template.docx");

export const RAW_MATERIAL_TYPES = ["Feeds", "Reels", "Story", "Google Docs", "Google Slides", "Physical", "Others"];
export const RAW_MATERIAL_CHANNELS = ["IG AIESEC Bandung (LC)", "IG AIESEC Indonesia", "IG Hoy.phoenix", "Physical ", "Others"];
export const RAW_MATERIAL_RATIOS = ["4:5", "9:16", "Others"];
export const RAW_MATERIAL_ORIENTATIONS = ["Potrait", "Landscape"];
export const RAW_MATERIAL_ADS = ["No", "Yes"];
export const RAW_MATERIAL_CAPTION_MODES = ["Included Below", "Request to BM", "Request to EWA MKT", "Request to ELD MKT"];
export const RAW_MATERIAL_CAMPAIGNS = ["No campaign needed", "Go Real", "just real.", "Stop Asking What If"];

const ANYONE_ROLES = ["commenter", "reader", "writer", "none"];
const DOC_URL_RE = /^https:\/\/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]{20,80})(?:[/?#]|$)/i;
const DOC_ID_RE = /^[A-Za-z0-9_-]{20,80}$/;

let cachedTemplate = null;
function loadTemplateBuffer() {
  cachedTemplate ||= readFileSync(DEFAULT_TEMPLATE_PATH);
  return cachedTemplate;
}

export function getGdocsConfig(env = process.env) {
  if (!/^(1|true|yes)$/i.test(String(env.GDOCS_ENABLED || "").trim())) return null;
  const gmail = getGmailConfig(env);
  if (!gmail) return null;
  const rawRole = String(env.GDOCS_ANYONE_ROLE || "commenter").trim().toLowerCase();
  return {
    ...gmail,
    folderId: String(env.GDOCS_FOLDER_ID || "").trim() || null,
    anyoneRole: ANYONE_ROLES.includes(rawRole) ? rawRole : "commenter",
  };
}

const cleanStr = (v, max) => stripAllEmojis(String(v ?? "").trim()).slice(0, max);

function pickOption(raw, allowed, fallback, aliases = {}) {
  const s = cleanStr(raw, 80).toLowerCase();
  if (!s) return fallback;
  if (aliases[s]) return aliases[s];
  const exact = allowed.find((opt) => opt.trim().toLowerCase() === s);
  if (exact) return exact;
  const partial = allowed.find((opt) => opt.trim().toLowerCase().includes(s) || s.includes(opt.trim().toLowerCase()));
  return partial || fallback;
}

export function validateRawMaterial(input, { fallbackName = "", fallbackEmail = "" } = {}) {
  if (!input || typeof input !== "object") return { error: "Invalid Raw Material data." };

  const title = cleanStr(input.title, 120);
  if (!title) return { error: "Raw Material title is required (max 120 characters)." };

  const type = pickOption(input.type, RAW_MATERIAL_TYPES, "Feeds", {
    carousel: "Feeds",
    "instagram feeds": "Feeds",
    "instagram carousel": "Feeds",
    "instagram reels": "Reels",
    "instagram story": "Story",
    tiktok: "Reels",
  });
  const channel = pickOption(input.channel, RAW_MATERIAL_CHANNELS, "IG AIESEC Bandung (LC)", {
    ig: "IG AIESEC Bandung (LC)",
    instagram: "IG AIESEC Bandung (LC)",
    "ig aiesec bandung": "IG AIESEC Bandung (LC)",
    physical: "Physical ",
  });
  const defaultRatio = type === "Reels" || type === "Story" ? "9:16" : "4:5";
  const ratio = pickOption(input.ratio, RAW_MATERIAL_RATIOS, defaultRatio);
  const orientation = pickOption(input.orientation, RAW_MATERIAL_ORIENTATIONS, "Potrait", {
    portrait: "Potrait",
  });
  const ads = pickOption(input.ads, RAW_MATERIAL_ADS, "No");
  const campaign = pickOption(input.campaign, RAW_MATERIAL_CAMPAIGNS, "No campaign needed");

  const rawSlides = Array.isArray(input.slides) ? input.slides : [];
  if (rawSlides.length === 0 || rawSlides.length > 20) {
    return { error: "Raw Material must contain between 1 and 20 slides/sections." };
  }
  const slides = [];
  for (let i = 0; i < rawSlides.length; i++) {
    const s = rawSlides[i];
    if (!s || typeof s !== "object") return { error: `Slide ${i + 1} format is invalid.` };
    const copywriting = cleanStr(s.copywriting, 1500);
    if (!copywriting) return { error: `Copywriting on slide ${i + 1} cannot be empty.` };
    slides.push({
      slideNumber: i + 1,
      copywriting,
      notes: cleanStr(s.notes, 600),
    });
  }

  const caption = cleanStr(input.caption, 2200);
  const captionMode = pickOption(
    input.captionMode,
    RAW_MATERIAL_CAPTION_MODES,
    caption ? "Included Below" : "Request to BM"
  );

  const responsibleName = cleanStr(input.responsibleName, 80) || cleanStr(fallbackName, 80) || "-";
  const email = cleanStr(input.email, 254).toLowerCase() || cleanStr(fallbackEmail, 254).toLowerCase() || "-";
  const size = cleanStr(input.size, 60) || "-";
  const uploadDate = cleanStr(input.uploadDate, 60) || "-";

  const lintTarget = [...slides.flatMap((s) => [s.copywriting, s.notes]), caption].filter(Boolean).join("\n\n");
  const lint = lintCopy({ text: lintTarget });

  return {
    value: {
      title,
      responsibleName,
      email,
      type,
      channel,
      ratio,
      size,
      orientation,
      ads,
      captionMode,
      uploadDate,
      campaign,
      slides,
      caption,
    },
    lint,
  };
}

// ---- Minimal stdlib ZIP helper (no external zip library needed) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function findEocdOffset(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error("Invalid .docx template (EOCD not found).");
}

function parseZipEntries(buf) {
  const eocd = findEocdOffset(buf);
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let ptr = cdOffset;

  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error("Corrupt .docx central directory.");
    const verMade = buf.readUInt16LE(ptr + 4);
    const verNeed = buf.readUInt16LE(ptr + 6);
    const flags = buf.readUInt16LE(ptr + 8) & ~0x0008;
    const method = buf.readUInt16LE(ptr + 10);
    const modTime = buf.readUInt16LE(ptr + 12);
    const modDate = buf.readUInt16LE(ptr + 14);
    const crc = buf.readUInt32LE(ptr + 16);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const fnLen = buf.readUInt16LE(ptr + 28);
    const exLen = buf.readUInt16LE(ptr + 30);
    const cmtLen = buf.readUInt16LE(ptr + 32);
    const extAttrs = buf.readUInt32LE(ptr + 38);
    const localOff = buf.readUInt32LE(ptr + 42);
    const nameBuf = buf.subarray(ptr + 46, ptr + 46 + fnLen);
    const name = nameBuf.toString("utf8");
    const cmtBuf = buf.subarray(ptr + 46 + fnLen + exLen, ptr + 46 + fnLen + exLen + cmtLen);
    ptr += 46 + fnLen + exLen + cmtLen;

    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`Corrupt local header for ${name}.`);
    const lFnLen = buf.readUInt16LE(localOff + 26);
    const lExLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lFnLen + lExLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);

    entries.push({
      name,
      nameBuf,
      verMade,
      verNeed,
      flags,
      method,
      modTime,
      modDate,
      crc,
      compSize,
      uncompSize,
      extAttrs,
      cmtBuf,
      compressed,
    });
  }
  return entries;
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

// Plain text of a .docx (word/document.xml only). Table cells are joined with
// " | " and paragraphs with newlines, so "LABEL | value" rows stay on one line.
// Size-capped so a crafted file (zip bomb) can't exhaust memory.
export function docxPlainText(buf, maxChars = 20000) {
  const entry = parseZipEntries(buf).find((e) => e.name === "word/document.xml");
  if (!entry) throw new Error("word/document.xml not found.");
  const xml = (
    entry.method === 8 ? inflateRawSync(entry.compressed, { maxOutputLength: 5 * 1024 * 1024 }) : entry.compressed
  ).toString("utf8");
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:(p|tr)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => XML_ENTITIES[k])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) % 0x110000))
    .slice(0, maxChars);
}

export function replaceZipEntry(zipBuf, targetName, newDataBuf) {
  const entries = parseZipEntries(zipBuf);
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  let replaced = false;

  for (const e of entries) {
    let comp = e.compressed;
    let method = e.method;
    let crc = e.crc;
    let compSize = e.compSize;
    let uncompSize = e.uncompSize;

    if (e.name === targetName) {
      replaced = true;
      comp = deflateRawSync(newDataBuf);
      method = 8;
      crc = crc32(newDataBuf);
      compSize = comp.length;
      uncompSize = newDataBuf.length;
    }

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(e.verNeed, 4);
    lfh.writeUInt16LE(e.flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(e.modTime, 10);
    lfh.writeUInt16LE(e.modDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compSize, 18);
    lfh.writeUInt32LE(uncompSize, 22);
    lfh.writeUInt16LE(e.nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, e.nameBuf, comp);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(e.verMade, 4);
    cdh.writeUInt16LE(e.verNeed, 6);
    cdh.writeUInt16LE(e.flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(e.modTime, 12);
    cdh.writeUInt16LE(e.modDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compSize, 20);
    cdh.writeUInt32LE(uncompSize, 24);
    cdh.writeUInt16LE(e.nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(e.cmtBuf.length, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(e.extAttrs, 38);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, e.nameBuf, e.cmtBuf);
    offset += 30 + e.nameBuf.length + comp.length;
  }

  if (!replaced) throw new Error(`Entry ${targetName} not found in template.`);
  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function xmlEscapeRuns(val) {
  const safe = stripAllEmojis(String(val ?? ""))
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
  return safe.split("\n").join('</w:t><w:br/><w:t xml:space="preserve">');
}

export function renderRawMaterialDocx(rawMaterial, templateBuf = loadTemplateBuffer()) {
  const entries = parseZipEntries(templateBuf);
  const docEntry = entries.find((e) => e.name === "word/document.xml");
  if (!docEntry) throw new Error("word/document.xml not found.");

  const rawXmlBuf = docEntry.method === 8 ? inflateRawSync(docEntry.compressed) : docEntry.compressed;
  let xml = rawXmlBuf.toString("utf8");

  const startTag = "<!--SLIDE_ROW_START-->";
  const endTag = "<!--SLIDE_ROW_END-->";
  const sIdx = xml.indexOf(startTag);
  const eIdx = xml.indexOf(endTag);
  if (sIdx === -1 || eIdx === -1 || eIdx < sIdx) {
    throw new Error("Invalid .docx slide template markers.");
  }
  const rowTemplate = xml.slice(sIdx + startTag.length, eIdx);
  const slideRows = rawMaterial.slides
    .map((s) =>
      rowTemplate
        .replaceAll("{{SLIDE_NO}}", xmlEscapeRuns(s.slideNumber))
        .replaceAll("{{SLIDE_COPY}}", xmlEscapeRuns(s.copywriting))
        .replaceAll("{{SLIDE_NOTES}}", xmlEscapeRuns(s.notes || ""))
    )
    .join("");
  xml = xml.slice(0, sIdx) + slideRows + xml.slice(eIdx + endTag.length);

  const scalars = {
    "{{TITLE}}": rawMaterial.title,
    "{{RESPONSIBLE_NAME}}": rawMaterial.responsibleName,
    "{{EMAIL}}": rawMaterial.email,
    "{{TYPE}}": rawMaterial.type,
    "{{CHANNEL}}": rawMaterial.channel,
    "{{RATIO}}": rawMaterial.ratio,
    "{{SIZE}}": rawMaterial.size,
    "{{ORIENTATION}}": rawMaterial.orientation,
    "{{ADS}}": rawMaterial.ads,
    "{{CAPTION_MODE}}": rawMaterial.captionMode,
    "{{UPLOAD_DATE}}": rawMaterial.uploadDate,
    "{{CAMPAIGN}}": rawMaterial.campaign,
    "{{CAPTION}}": rawMaterial.caption || "",
  };
  for (const [k, v] of Object.entries(scalars)) {
    xml = xml.replaceAll(k, xmlEscapeRuns(v));
  }

  return replaceZipEntry(templateBuf, "word/document.xml", Buffer.from(xml, "utf8"));
}

async function grantPermission(fileId, token, body, { sendEmail = false, timeoutMs = 8000 } = {}) {
  const qs = sendEmail ? "sendNotificationEmail=true" : "sendNotificationEmail=false";
  const res = await fetchWithTimeout(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}/permissions?${qs}&supportsAllDrives=true`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Drive permission ${res.status}: ${errText.slice(0, 180)}`);
  }
}

export async function createRawMaterialDoc(cfg, rawMaterial, { ownerEmail = "", timeoutMs = 15000 } = {}) {
  if (!cfg) throw new Error("Google Docs integration is not configured.");
  const docxBuf = renderRawMaterialDocx(rawMaterial);
  const token = await getAccessToken(cfg, Date.now(), timeoutMs);

  const metadata = {
    name: `Raw Material - ${rawMaterial.title}`,
    mimeType: GDOC_MIME,
    ...(cfg.folderId ? { parents: [cfg.folderId] } : {}),
  };

  const boundary = `minerva_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${DOCX_MIME}\r\n\r\n`,
    "utf8"
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const multipartBody = Buffer.concat([preamble, docxBuf, epilogue]);

  const res = await fetchWithTimeout(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
    timeoutMs
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Drive upload ${res.status}: ${errText.slice(0, 200)}`);
  }
  const file = await res.json();
  const docId = file?.id;
  if (!docId) throw new Error("Drive API did not return a document ID.");

  let ownerShared = false;
  let anyoneShared = false;
  const cleanOwner = cleanStr(ownerEmail, 254).toLowerCase();
  const sender = cleanStr(cfg.senderEmail, 254).toLowerCase();

  if (cleanOwner && cleanOwner.includes("@") && cleanOwner !== sender) {
    try {
      await grantPermission(docId, token, { type: "user", role: "writer", emailAddress: cleanOwner });
      ownerShared = true;
    } catch (err) {
      console.warn("[GDocs] owner permission failed:", err.message);
    }
  }
  if (cfg.anyoneRole && cfg.anyoneRole !== "none") {
    try {
      await grantPermission(docId, token, { type: "anyone", role: cfg.anyoneRole });
      anyoneShared = true;
    } catch (err) {
      console.warn("[GDocs] anyone permission failed:", err.message);
    }
  }

  return {
    docId,
    url: `https://docs.google.com/document/d/${docId}/edit`,
    ownerShared,
    anyoneShared,
  };
}

export function extractGoogleDocId(urlOrId) {
  const s = String(urlOrId || "").trim();
  if (!s) return null;
  if (DOC_ID_RE.test(s)) return s;
  const m = s.match(DOC_URL_RE);
  return m ? m[1] : null;
}

export function extractDocsPlainText(docJson, maxChars = 12000) {
  const chunks = [];
  const readPara = (p) =>
    (p?.elements || [])
      .map((el) => el.textRun?.content || "")
      .join("")
      .replace(/\n+$/, "");

  const walkElements = (elements = []) => {
    for (const el of elements) {
      if (el.paragraph) {
        const line = readPara(el.paragraph);
        if (line.trim()) chunks.push(line);
      } else if (el.table) {
        for (const row of el.table.tableRows || []) {
          const cells = (row.tableCells || []).map((cell) => {
            const inner = [];
            for (const sub of cell.content || []) {
              if (sub.paragraph) {
                const t = readPara(sub.paragraph).trim();
                if (t) inner.push(t);
              }
            }
            return inner.join("\n");
          });
          if (cells.some(Boolean)) chunks.push(cells.join(" | "));
        }
      }
    }
  };

  walkElements(docJson?.body?.content || []);
  return chunks.join("\n").slice(0, maxChars);
}

export async function readGoogleDoc(cfg, urlOrId, { timeoutMs = 10000 } = {}) {
  if (!cfg) return { error: "Google Docs integration is not configured." };
  const docId = extractGoogleDocId(urlOrId);
  if (!docId) {
    return { error: "Invalid Google Docs link. Use a https://docs.google.com/document/d/... URL." };
  }
  const token = await getAccessToken(cfg, Date.now(), timeoutMs);
  const res = await fetchWithTimeout(
    `${DOCS_URL}/${encodeURIComponent(docId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
    timeoutMs
  );
  if (res.status === 403 || res.status === 404) {
    return {
      error:
        "Document is not accessible. Make sure sharing is set to 'Anyone with the link can view' or shared with Minerva's account.",
    };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Docs API ${res.status}: ${errText.slice(0, 200)}`);
  }
  const doc = await res.json();
  return {
    docId,
    title: String(doc.title || "Google Docs").slice(0, 200),
    url: `https://docs.google.com/document/d/${docId}/edit`,
    text: extractDocsPlainText(doc),
  };
}
