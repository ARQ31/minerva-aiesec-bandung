// Shared auth, same-origin CSRF, rate-limit, and no-store JSON helper for /api/admin/kb/*.
import { NextResponse } from "next/server";
import { getAuthConfig, readSession, readCookie, SESSION_COOKIE } from "../admin-auth";
import { isSameOriginRequest } from "../http";
import { rateLimit } from "../rate-limit";
import { getKbUploadStore } from "./upload-store";
import { KB_MESSAGES } from "./messages";

export function jsonNoStore(data, status = 200, extraHeaders = {}) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

export async function requireAdminKb(request, { bucket, limit, windowMs = 3600_000 }) {
  const cfg = getAuthConfig();
  if (!isSameOriginRequest(request, cfg?.appUrl || process.env.APP_URL, { requireHeaderInProd: true })) {
    return { ok: false, response: jsonNoStore({ error: "Forbidden" }, 403) };
  }
  const session = readSession(cfg, readCookie(request, SESSION_COOKIE));
  if (!session) {
    return { ok: false, response: jsonNoStore({ error: KB_MESSAGES.forbidden }, 403) };
  }
  const rl = await rateLimit(`admin_kb:${bucket}:${session.email}`, { limit, windowMs });
  if (!rl.ok) {
    return {
      ok: false,
      response: jsonNoStore(
        { error: KB_MESSAGES.rateLimited },
        429,
        { "Retry-After": String(rl.retryAfterSec) }
      ),
    };
  }
  const store = getKbUploadStore();
  if (!store) {
    return { ok: false, response: jsonNoStore({ error: KB_MESSAGES.unconfigured }, 503) };
  }
  return { ok: true, session, store };
}
