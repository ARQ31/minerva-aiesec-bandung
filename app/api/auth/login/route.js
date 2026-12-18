import { NextResponse } from "next/server";
import { getAuthConfig, startLogin, OAUTH_COOKIE, OAUTH_TTL_SEC, cookieOptions } from "../../../../lib/admin-auth";
import { rateLimit, getClientIp } from "../../../../lib/rate-limit";

// GET /api/auth/login -> redirect to Google sign-in.
export async function GET(request) {
  if (!(await rateLimit(`auth:${getClientIp(request)}`, { limit: 20 })).ok) {
    return NextResponse.json({ error: "Terlalu banyak percobaan login." }, { status: 429 });
  }
  const cfg = getAuthConfig();
  if (!cfg) return NextResponse.json({ error: "Admin sign-in is not configured." }, { status: 503 });
  const next = new URL(request.url).searchParams.get("next");
  const { url, oauthCookie } = startLogin(cfg, undefined, next);
  const res = NextResponse.redirect(url, 302);
  res.cookies.set(OAUTH_COOKIE, oauthCookie, cookieOptions(cfg, OAUTH_TTL_SEC, "/api/auth"));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
