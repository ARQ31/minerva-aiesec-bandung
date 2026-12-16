import { NextResponse } from "next/server";
import { getAuthConfig, SESSION_COOKIE, cookieOptions, safeNext } from "../../../../lib/admin-auth";
import { isSameOriginRequest } from "../../../../lib/http";

// POST /api/auth/logout?next=/ -> clears the session, back to that page.
export async function POST(request) {
  const cfg = getAuthConfig();
  if (!isSameOriginRequest(request, cfg?.appUrl, { requireHeaderInProd: true })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const next = safeNext(new URL(request.url).searchParams.get("next") || "/");
  const res = NextResponse.redirect(new URL(next, cfg?.appUrl || request.url), 303);
  res.cookies.set(SESSION_COOKIE, "", cfg ? cookieOptions(cfg, 0) : { path: "/", maxAge: 0 });
  return res;
}
