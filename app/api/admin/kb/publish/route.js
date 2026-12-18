import { readJsonBody } from "../../../../../lib/http";
import { isUuid } from "../../../../../lib/cta/logic";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

export async function POST(request) {
  const gate = await requireAdminKb(request, { bucket: "publish", limit: 10, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, 4096);
  const jobId = String(parsed.body?.jobId || "");
  if (!parsed.ok || !isUuid(jobId)) {
    return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 400);
  }

  try {
    const job = await gate.store.getJob(jobId);
    if (!job) return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 404);
    if (job.status !== "ready") {
      return jsonNoStore({ error: KB_MESSAGES.notReady }, 409);
    }

    const documentId = await gate.store.publishJob(jobId);
    // Source PDF is no longer needed once chunks are live; remove to keep storage small.
    await gate.store.removeObject(job.storage_path);

    return jsonNoStore({
      ok: true,
      documentId,
      docName: job.doc_name,
      message: KB_MESSAGES.published,
    });
  } catch (err) {
    console.warn("[KB Publish] failed:", err.message);
    return jsonNoStore({ error: KB_MESSAGES.genericError }, 502);
  }
}
