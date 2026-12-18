import { readJsonBody } from "../../../../../lib/http";
import { isUuid } from "../../../../../lib/cta/logic";
import { getEmbedConfig } from "../../../../../lib/kb/embed.js";
import {
  isPdf,
  sha256Hex,
  extractPageTexts,
  ocrPageImage,
  buildChunks,
  embedChunks,
  needsOcr,
  OcrUnavailableError,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
} from "../../../../../lib/kb/ingest.js";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES, duplicatePdfMessage } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

const STALE_MS = 2 * 3600_000;
const STEP_BUDGET_MS = 42_000;
const OCR_PER_STEP = 3;
const EMBED_PER_STEP = 64;
const FINAL_STATUSES = new Set(["ready", "published", "failed", "cancelled"]);

// Per-instance guard preventing concurrent /step calls for the same jobId;
// PostgREST expectedStatus / expectedUpdatedAt guards cover multi-instance races.
const inFlightJobs = new Set();

function isTransientError(err) {
  if (!err) return false;
  if (err.name === "AbortError") return true;
  const status = Number(err.status);
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  if (/timeout|timed out|ECONNRESET|ETIMEDOUT|fetch failed|502|503|504/i.test(String(err.message || ""))) {
    return true;
  }
  return false;
}

function formatStepResponse(job, extra = {}) {
  const status = job.status;
  let done = 0;
  let total = 0;
  if (status === "ocr") {
    const remaining = Array.isArray(job.ocr_queue) ? job.ocr_queue.length : 0;
    const processed = (Number(job.ocr_pages) || 0) + (Array.isArray(job.ocr_failed) ? job.ocr_failed.length : 0);
    done = processed;
    total = processed + remaining;
  } else if (status === "embedding") {
    done = Number(job.embedded_count) || 0;
    total = Number(job.chunk_count) || 0;
  } else if (status === "ready" || status === "published") {
    done = Number(job.chunk_count) || 0;
    total = Number(job.chunk_count) || 0;
  }
  return {
    status,
    progress: { phase: status, done, total },
    ready: status === "ready",
    error: job.error || null,
    ...extra,
  };
}

async function failJob(store, job, message, { removePdf = true } = {}) {
  const shortMsg = String(message || KB_MESSAGES.genericError).slice(0, 300);
  if (removePdf && job.storage_path) {
    await store.removeObject(job.storage_path);
  }
  const updated =
    (await store.updateJob(job.id, { status: "failed", error: shortMsg, page_texts: [], ocr_queue: [] })) || {
      ...job,
      status: "failed",
      error: shortMsg,
    };
  return jsonNoStore(formatStepResponse(updated));
}

export async function POST(request) {
  const gate = await requireAdminKb(request, { bucket: "step", limit: 120, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, 4096);
  const jobId = String(parsed.body?.jobId || "");
  if (!parsed.ok || !isUuid(jobId)) {
    return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 400);
  }

  const store = gate.store;
  const job = await store.getJob(jobId);
  if (!job) return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 404);
  if (FINAL_STATUSES.has(job.status)) {
    return jsonNoStore(formatStepResponse(job));
  }

  // Expire jobs stuck in a non-final state for over 2 hours.
  const updatedMs = Date.parse(job.updated_at || job.created_at || "");
  if (Number.isFinite(updatedMs) && Date.now() - updatedMs > STALE_MS) {
    return failJob(store, job, KB_MESSAGES.expired);
  }

  if (inFlightJobs.has(jobId)) {
    return jsonNoStore(formatStepResponse(job));
  }
  inFlightJobs.add(jobId);
  const startedAt = Date.now();

  try {
    // Phase 1: awaiting_upload -> extracting -> ocr | embedding
    if (job.status === "awaiting_upload") {
      const claimed = await store.updateJob(
        jobId,
        { status: "extracting" },
        { expectedStatus: "awaiting_upload" }
      );
      if (!claimed) {
        const latest = (await store.getJob(jobId)) || job;
        return jsonNoStore(formatStepResponse(latest));
      }

      let buf;
      try {
        buf = await store.downloadObject(claimed.storage_path, { maxBytes: MAX_PDF_BYTES });
      } catch (err) {
        if (err.code === "TOO_LARGE") {
          return failJob(store, claimed, KB_MESSAGES.tooLarge);
        }
        if (isTransientError(err)) {
          const reverted =
            (await store.updateJob(jobId, { status: "awaiting_upload" }, { expectedStatus: "extracting" })) ||
            { ...claimed, status: "awaiting_upload" };
          return jsonNoStore(formatStepResponse(reverted, { retrying: true }));
        }
        return failJob(store, claimed, KB_MESSAGES.uploadFailed);
      }

      if (!isPdf(buf)) {
        return failJob(store, claimed, KB_MESSAGES.invalidPdfBytes);
      }

      const sha = sha256Hex(buf);
      const dup = await store.findDocumentBySha(sha);
      if (dup) {
        return failJob(store, claimed, duplicatePdfMessage(dup.name));
      }

      let extracted;
      try {
        extracted = await extractPageTexts(buf);
      } catch (err) {
        console.warn("[KB Step] extract failed:", err.message);
        return failJob(store, claimed, KB_MESSAGES.invalidPdfBytes);
      }

      if (extracted.pageCount > MAX_PDF_PAGES) {
        return failJob(store, claimed, KB_MESSAGES.tooManyPages);
      }

      const ocrQueue = extracted.pages.filter((p) => needsOcr(p.text)).map((p) => p.page);
      const nextStatus = ocrQueue.length > 0 ? "ocr" : "embedding";
      const updated =
        (await store.updateJob(
          jobId,
          {
            status: nextStatus,
            size_bytes: buf.byteLength,
            sha256: sha,
            page_count: extracted.pageCount,
            page_texts: extracted.pages,
            ocr_queue: ocrQueue,
            ocr_pages: 0,
            ocr_failed: [],
          },
          { expectedStatus: "extracting" }
        )) || claimed;
      return jsonNoStore(formatStepResponse(updated));
    }

    // Another worker is still extracting
    if (job.status === "extracting" || job.status === "publishing") {
      return jsonNoStore(formatStepResponse(job));
    }

    // Phase 2: ocr (up to 3 pages per step, bounded under 45s)
    if (job.status === "ocr") {
      const queue = Array.isArray(job.ocr_queue) ? [...job.ocr_queue] : [];
      if (queue.length === 0) {
        const moved =
          (await store.updateJob(
            jobId,
            { status: "embedding" },
            { expectedStatus: "ocr", expectedUpdatedAt: job.updated_at }
          )) || (await store.getJob(jobId)) || job;
        return jsonNoStore(formatStepResponse(moved));
      }

      let buf;
      try {
        buf = await store.downloadObject(job.storage_path, { maxBytes: MAX_PDF_BYTES });
      } catch (err) {
        if (isTransientError(err)) {
          return jsonNoStore(formatStepResponse(job, { retrying: true }));
        }
        return failJob(store, job, KB_MESSAGES.genericError);
      }

      const pages = Array.isArray(job.page_texts) ? job.page_texts.map((p) => ({ ...p })) : [];
      const pageMap = new Map(pages.map((p) => [p.page, p]));
      const failed = Array.isArray(job.ocr_failed) ? [...job.ocr_failed] : [];
      let ocrPages = Number(job.ocr_pages) || 0;
      let retrying = false;

      let processedThisCall = 0;
      while (queue.length > 0 && processedThisCall < OCR_PER_STEP) {
        if (processedThisCall > 0 && Date.now() - startedAt > STEP_BUDGET_MS) break;
        const pageNo = queue[0];
        try {
          const text = await ocrPageImage(process.env, buf, pageNo, job.doc_name);
          queue.shift();
          processedThisCall += 1;
          if (text) {
            const entry = pageMap.get(pageNo);
            if (entry) entry.text = text;
            else pages.push({ page: pageNo, text });
            ocrPages += 1;
          }
        } catch (err) {
          if (err instanceof OcrUnavailableError) {
            failed.push(...queue);
            queue.length = 0;
            break;
          }
          if (isTransientError(err)) {
            retrying = true;
            break;
          }
          console.warn(`[KB Step] OCR failed on page ${pageNo}:`, err.message);
          queue.shift();
          processedThisCall += 1;
          failed.push(pageNo);
        }
      }

      const nextStatus = queue.length === 0 ? "embedding" : "ocr";
      const updated =
        (await store.updateJob(
          jobId,
          {
            status: nextStatus,
            page_texts: pages,
            ocr_queue: queue,
            ocr_pages: ocrPages,
            ocr_failed: failed,
          },
          { expectedStatus: "ocr", expectedUpdatedAt: job.updated_at }
        )) || (await store.getJob(jobId)) || job;
      return jsonNoStore(formatStepResponse(updated, retrying ? { retrying: true } : {}));
    }

    // Phase 3: embedding (call 1 builds chunks; subsequent calls embed up to 64 chunks)
    if (job.status === "embedding") {
      if ((Number(job.chunk_count) || 0) === 0) {
        const chunks = buildChunks(Array.isArray(job.page_texts) ? job.page_texts : []);
        if (chunks.length === 0) {
          return failJob(store, job, KB_MESSAGES.noReadableText);
        }
        await store.insertStagingChunks(jobId, chunks);
        const updated =
          (await store.updateJob(
            jobId,
            { chunk_count: chunks.length, embedded_count: 0 },
            { expectedStatus: "embedding", expectedUpdatedAt: job.updated_at }
          )) || (await store.getJob(jobId)) || job;
        return jsonNoStore(formatStepResponse(updated));
      }

      const unembedded = await store.listUnembeddedChunks(jobId, EMBED_PER_STEP);
      if (unembedded.length === 0) {
        const readyJob =
          (await store.updateJob(
            jobId,
            { status: "ready", embedded_count: job.chunk_count },
            { expectedStatus: "embedding", expectedUpdatedAt: job.updated_at }
          )) || (await store.getJob(jobId)) || job;
        return jsonNoStore(formatStepResponse(readyJob));
      }

      const embedCfg = getEmbedConfig();
      if (!embedCfg) {
        return failJob(store, job, KB_MESSAGES.unconfigured);
      }

      let vectors;
      try {
        vectors = await embedChunks(embedCfg, job.doc_name, unembedded, {
          batch: 32,
          timeoutMs: 40_000,
        });
      } catch (err) {
        if (isTransientError(err)) {
          return jsonNoStore(formatStepResponse(job, { retrying: true }));
        }
        console.warn("[KB Step] embedding failed:", err.message);
        return failJob(store, job, KB_MESSAGES.genericError);
      }

      await store.setChunkEmbeddings(
        jobId,
        unembedded.map((row, idx) => ({
          chunkIndex: row.chunk_index,
          page: row.page,
          content: row.content,
          embedding: vectors[idx],
        }))
      );

      const nextEmbedded = Math.min(job.chunk_count, (Number(job.embedded_count) || 0) + unembedded.length);
      const remaining =
        nextEmbedded >= job.chunk_count ? [] : await store.listUnembeddedChunks(jobId, 1);
      const nextStatus = remaining.length === 0 ? "ready" : "embedding";

      const updated =
        (await store.updateJob(
          jobId,
          { status: nextStatus, embedded_count: nextStatus === "ready" ? job.chunk_count : nextEmbedded },
          { expectedStatus: "embedding", expectedUpdatedAt: job.updated_at }
        )) || (await store.getJob(jobId)) || job;
      return jsonNoStore(formatStepResponse(updated));
    }

    return jsonNoStore(formatStepResponse(job));
  } catch (err) {
    if (isTransientError(err)) {
      return jsonNoStore(formatStepResponse(job, { retrying: true }));
    }
    console.warn("[KB Step] unexpected error:", err.message);
    return failJob(store, job, KB_MESSAGES.genericError);
  } finally {
    inFlightJobs.delete(jobId);
  }
}
