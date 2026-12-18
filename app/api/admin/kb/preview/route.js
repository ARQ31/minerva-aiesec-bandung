import { isUuid } from "../../../../../lib/cta/logic";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

export async function GET(request) {
  const gate = await requireAdminKb(request, { bucket: "preview", limit: 60, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const jobId = String(new URL(request.url).searchParams.get("jobId") || "");
  if (!isUuid(jobId)) {
    return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 400);
  }

  try {
    const job = await gate.store.getJob(jobId);
    if (!job) return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 404);
    const { avgChunkLength, samples } = await gate.store.stagingStats(jobId, 5);
    const existing = await gate.store.findDocumentByName(job.doc_name);

    return jsonNoStore({
      jobId: job.id,
      status: job.status,
      docName: job.doc_name,
      filename: job.filename,
      pageCount: Number(job.page_count) || 0,
      ocrPages: Number(job.ocr_pages) || 0,
      ocrFailed: Array.isArray(job.ocr_failed) ? job.ocr_failed : [],
      chunkCount: Number(job.chunk_count) || 0,
      avgChunkLength,
      samples,
      replaces: existing ? { name: existing.name, updatedAt: existing.updated_at } : null,
    });
  } catch (err) {
    console.warn("[KB Preview] failed:", err.message);
    return jsonNoStore({ error: KB_MESSAGES.genericError }, 502);
  }
}
