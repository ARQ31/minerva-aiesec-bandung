import { readJsonBody } from "../../../../../lib/http";
import { isUuid } from "../../../../../lib/cta/logic";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

export async function POST(request) {
  const gate = await requireAdminKb(request, { bucket: "cancel", limit: 30, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, 4096);
  const jobId = String(parsed.body?.jobId || "");
  if (!parsed.ok || !isUuid(jobId)) {
    return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 400);
  }

  try {
    const job = await gate.store.cancelJob(jobId);
    if (!job) return jsonNoStore({ error: KB_MESSAGES.jobNotFound }, 404);
    return jsonNoStore({ ok: true, message: KB_MESSAGES.cancelled });
  } catch (err) {
    console.warn("[KB Cancel] failed:", err.message);
    return jsonNoStore({ error: KB_MESSAGES.genericError }, 502);
  }
}
