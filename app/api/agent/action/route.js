// Human-in-the-Loop action execution endpoint for Minerva Action Agent.
// Validates CSRF, fresh session, body size, and rate limits, then delegates
// token verification, replay protection, and execution to executeAction().
import { NextResponse } from "next/server";
import { SESSION_COOKIE, readCookie } from "../../../../lib/admin-auth";
import { getViewer } from "../../../../lib/cta/service";
import { rateLimit } from "../../../../lib/rate-limit";
import { readJsonBody, isSameOriginRequest } from "../../../../lib/http";
import { executeAction } from "../../../../lib/agent/execute-action";

export const maxDuration = 60;
const MAX_ACTION_BODY = 16384;

const noStore = (body, status = 200, headers = {}) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });

export async function POST(request) {
  const cookieVal = readCookie(request, SESSION_COOKIE);
  const viewer = await getViewer(cookieVal);

  if (!isSameOriginRequest(request, viewer.cfg?.appUrl, { requireHeaderInProd: true })) {
    return noStore({ ok: false, error: "Forbidden" }, 403);
  }

  const parsed = await readJsonBody(request, MAX_ACTION_BODY);
  if (parsed.tooLarge) return noStore({ ok: false, error: "Request payload is too large." }, 413);
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object") {
    return noStore({ ok: false, error: "Invalid request format." }, 400);
  }

  if (!viewer?.email || !viewer?.cfg) {
    return noStore({ ok: false, error: "Sign-in session required." }, 401);
  }

  const rl = await rateLimit(`agent_action:${viewer.email}`, { limit: 20 });
  if (!rl.ok) {
    return noStore(
      { ok: false, error: "Too many actions in one minute. Please try again shortly." },
      429,
      { "Retry-After": String(rl.retryAfterSec) }
    );
  }

  const { token, channel, overrides } = parsed.body;
  const result = await executeAction(viewer, { token, channel, overrides });
  const { status, ...body } = result;
  return noStore(body, status);
}
