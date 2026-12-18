import crypto from "node:crypto";
import { readJsonBody } from "../../../../../lib/http";
import { docNameFromFilename, MAX_PDF_BYTES } from "../../../../../lib/kb/ingest.js";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

export async function POST(request) {
  const gate = await requireAdminKb(request, { bucket: "start", limit: 10, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, 8192);
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object") {
    return jsonNoStore({ error: KB_MESSAGES.invalidFilename }, 400);
  }

  const rawName = String(parsed.body.filename || "").trim();
  const sizeBytes = Number(parsed.body.sizeBytes);
  if (!rawName || !/\.pdf$/i.test(rawName)) {
    return jsonNoStore({ error: KB_MESSAGES.notPdfExt }, 400);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_PDF_BYTES) {
    return jsonNoStore({ error: KB_MESSAGES.tooLarge }, 400);
  }

  const docName = docNameFromFilename(rawName);
  if (!docName) {
    return jsonNoStore({ error: KB_MESSAGES.invalidFilename }, 400);
  }

  try {
    const existing = await gate.store.findDocumentByName(docName);
    const jobId = crypto.randomUUID();
    // Server-generated storage path only — never embed the user's filename.
    const storagePath = `${jobId}/${crypto.randomBytes(12).toString("hex")}.pdf`;
    const baseFilename = (rawName.split(/[\\/]/).pop() || `${docName}.pdf`).slice(0, 200);

    await gate.store.createJob({
      id: jobId,
      docName,
      filename: baseFilename,
      storagePath,
      replacesDocumentId: existing?.id || null,
    });
    const { uploadUrl, token } = await gate.store.createSignedUpload(storagePath);

    return jsonNoStore({
      jobId,
      uploadUrl,
      token,
      docName,
      replaces: existing ? { name: existing.name, updatedAt: existing.updated_at } : null,
    });
  } catch (err) {
    console.warn("[KB Start] failed:", err.message);
    return jsonNoStore({ error: KB_MESSAGES.genericError }, 502);
  }
}
