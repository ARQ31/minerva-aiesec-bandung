// Loads the guideline PDFs into the Supabase knowledge base.
//   node --env-file=.env.local scripts/ingest-knowledge.mjs              # all PDFs in "Source Database"
//   node --env-file=.env.local scripts/ingest-knowledge.mjs --force      # re-ingest even if unchanged
//   node --env-file=.env.local scripts/ingest-knowledge.mjs --no-ocr     # skip reading image-only pages
//   node --env-file=.env.local scripts/ingest-knowledge.mjs --dry-run    # read + chunk only, write nothing
//   node --env-file=.env.local scripts/ingest-knowledge.mjs file.pdf ... # only these files
//
// Needs: supabase/schema-kb.sql applied, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// AGENT_LLM_BASE_URL + AGENT_LLM_API_KEY (embeddings, and the vision model for OCR).
import fs from "node:fs";
import path from "node:path";
import { getEmbedConfig, toPgVector } from "../lib/kb/embed.js";
import {
  sha256Hex,
  extractPageTexts,
  ocrPageImage,
  buildChunks,
  embedChunks,
  needsOcr,
  OcrUnavailableError,
} from "../lib/kb/ingest.js";

const SOURCE_DIR = "Source Database";
const args = process.argv.slice(2);
const FORCE = args.includes("--force");
const OCR = !args.includes("--no-ocr");
const DRY = args.includes("--dry-run");
const only = args.filter((a) => !a.startsWith("--"));

const env = process.env;
if (!DRY && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing");
}
const embedCfg = getEmbedConfig(env);
if (!DRY && !embedCfg) {
  throw new Error("AGENT_LLM_BASE_URL / AGENT_LLM_API_KEY missing (needed for embeddings)");
}

// ---- Supabase REST ----
const base = env.SUPABASE_URL
  ? `${env.SUPABASE_URL.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "")}/rest/v1`
  : "";
const key = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
async function sb(pathPart, { method = "GET", body, prefer } = {}) {
  const res = await fetch(`${base}/${pathPart}`, {
    method,
    headers: {
      apikey: key,
      ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status} on ${pathPart.split("?")[0]}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// ---- main ----
const files = fs
  .readdirSync(SOURCE_DIR)
  .filter((f) => f.toLowerCase().endsWith(".pdf"))
  .filter((f) => only.length === 0 || only.some((o) => f.includes(o)));
if (files.length === 0) throw new Error(`No PDFs found in "${SOURCE_DIR}"`);

const existing = DRY ? new Map() : new Map((await sb("kb_documents?select=id,name,sha256")).map((d) => [d.name, d]));
let totalChunks = 0;

for (const file of files) {
  const t0 = Date.now();
  const buf = fs.readFileSync(path.join(SOURCE_DIR, file));
  const sha256 = sha256Hex(buf);
  const name = file.replace(/\.pdf$/i, "");
  const prev = existing.get(name);
  if (prev && prev.sha256 === sha256 && !FORCE) {
    console.log(`= ${name}: unchanged, skipped`);
    continue;
  }

  const { pageCount, pages: rawPages } = await extractPageTexts(buf);
  const pages = [];
  let ocrPages = 0;
  let ocrBroken = false;
  for (const p of rawPages) {
    let text = p.text || "";
    if (OCR && !ocrBroken && needsOcr(text)) {
      try {
        const ocr = await ocrPageImage(env, buf, p.page, name);
        if (ocr) {
          text = ocr;
          ocrPages++;
        }
        process.stdout.write(`  ocr p${p.page}${ocr ? "" : " (empty)"}\r`);
      } catch (err) {
        console.warn(`  ! OCR failed on page ${p.page}: ${err.message}`);
        if (err instanceof OcrUnavailableError) ocrBroken = true;
      }
    }
    pages.push({ page: p.page, text });
  }

  const chunks = buildChunks(pages);
  if (chunks.length === 0) {
    console.warn(`! ${name}: no text found, skipped`);
    continue;
  }

  if (DRY) {
    const avg = Math.round(chunks.reduce((n, c) => n + c.content.length, 0) / chunks.length);
    console.log(`~ ${name}: ${pageCount} pages, ${ocrPages} read by OCR, ${chunks.length} chunks (avg ${avg} chars) [dry run]`);
    const sample = ocrPages > 0 ? chunks[0] : chunks[Math.floor(chunks.length / 2)];
    console.log(`    sample p${sample.page}: ${sample.content.replace(/\s+/g, " ").slice(0, 220)}`);
    totalChunks += chunks.length;
    continue;
  }

  // Embed in batches. The document name goes into the embedded text too, so
  // "menurut BlueBook ..." finds BlueBook chunks.
  const vectors = await embedChunks(embedCfg, name, chunks, { batch: 32, timeoutMs: 60000 });

  // Replace the document (chunks are deleted with it via ON DELETE CASCADE).
  if (prev) await sb(`kb_documents?id=eq.${prev.id}`, { method: "DELETE" });
  const [doc] = await sb("kb_documents?select=id", {
    method: "POST",
    body: { name, filename: file, sha256, pages: pageCount, chunks: chunks.length, ocr_pages: ocrPages },
    prefer: "return=representation",
  });
  for (let i = 0; i < chunks.length; i += 50) {
    await sb("kb_chunks", {
      method: "POST",
      body: chunks.slice(i, i + 50).map((c, j) => ({
        document_id: doc.id,
        chunk_index: c.index,
        page: c.page,
        content: c.content,
        embedding: toPgVector(vectors[i + j]),
      })),
      prefer: "return=minimal",
    });
  }
  totalChunks += chunks.length;
  const avg = Math.round(chunks.reduce((n, c) => n + c.content.length, 0) / chunks.length);
  console.log(`+ ${name}: ${pageCount} pages, ${ocrPages} read by OCR, ${chunks.length} chunks (avg ${avg} chars), ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

console.log(`\nDone. ${totalChunks} chunks ${DRY ? "prepared (dry run, nothing written)" : "written"}.`);
if (!DRY) console.log(`Note: remove documents you deleted from "${SOURCE_DIR}" in Supabase > Table Editor > kb_documents (chunks go with them).`);
