import { readJsonBody } from "../../../../../lib/http";
import { isUuid } from "../../../../../lib/cta/logic";
import { requireAdminKb, jsonNoStore } from "../../../../../lib/kb/admin-route";
import { KB_MESSAGES } from "../../../../../lib/kb/messages";

export const maxDuration = 60;

export async function POST(request) {
  const gate = await requireAdminKb(request, { bucket: "delete", limit: 10, windowMs: 3600_000 });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, 4096);
  const documentId = String(parsed.body?.documentId || "");
  const confirmName = String(parsed.body?.confirmName || "");
  if (!parsed.ok || !isUuid(documentId)) {
    return jsonNoStore({ error: KB_MESSAGES.docNotFound }, 400);
  }

  try {
    const doc = await gate.store.getDocument(documentId);
    if (!doc) return jsonNoStore({ error: KB_MESSAGES.docNotFound }, 404);
    if (confirmName !== doc.name) {
      return jsonNoStore({ error: KB_MESSAGES.confirmNameMismatch }, 400);
    }

    await gate.store.deleteDocument(documentId);
    return jsonNoStore({ ok: true, message: KB_MESSAGES.deleted });
  } catch (err) {
    console.warn("[KB Delete] failed:", err.message);
    return jsonNoStore({ error: KB_MESSAGES.genericError }, 502);
  }
}
