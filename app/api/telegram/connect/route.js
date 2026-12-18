import { NextResponse } from "next/server";
import { SESSION_COOKIE, readCookie } from "../../../../lib/admin-auth";
import { getViewer, startTelegramLink } from "../../../../lib/cta/service";
import { rateLimit, getClientIp } from "../../../../lib/rate-limit";
import { isSameOriginRequest } from "../../../../lib/http";

// POST /api/telegram/connect -> one-time t.me link for the signed-in newie.
// POST only (from the /cta form): a GET could be triggered by a cross-site link.
export async function POST(request) {
  const viewer = await getViewer(readCookie(request, SESSION_COOKIE));
  if (!isSameOriginRequest(request, viewer.cfg?.appUrl, { requireHeaderInProd: true })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await rateLimit(`tg:${getClientIp(request)}`, { limit: 10 })).ok) {
    return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
  }
  const res = await startTelegramLink(viewer);
  if (!res.ok) {
    const back = new URL("/cta", viewer.cfg?.appUrl || request.url);
    back.searchParams.set("error", "telegram");
    return NextResponse.redirect(back, 303);
  }
  const out = NextResponse.redirect(res.url, 303);
  out.headers.set("Cache-Control", "no-store");
  out.headers.set("Referrer-Policy", "no-referrer");
  return out;
}
