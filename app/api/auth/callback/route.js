import { NextResponse } from "next/server";
import {
  getAuthConfig,
  finishLogin,
  createSession,
  SESSION_COOKIE,
  SESSION_TTL_SEC,
  OAUTH_COOKIE,
  cookieOptions,
  readCookie,
} from "../../../../lib/admin-auth";
import { rateLimit, getClientIp } from "../../../../lib/rate-limit";
import { isMentor } from "../../../../lib/admin-auth";
import { getCtaStore } from "../../../../lib/cta/store";

// Admins and mentors come from env; newies must be registered by a mentor.
async function isAllowedAccount(cfg, email) {
  if (isMentor(cfg, email)) return true;
  const store = getCtaStore();
  if (!store) return false;
  try {
    return !!(await store.findNewieByEmail(email));
  } catch (err) {
    console.warn("[Auth] newie lookup failed:", err.message);
    return false;
  }
}

// GET /api/auth/callback?code&state -> session cookie for allowed admins.
export async function GET(request) {
  if (!(await rateLimit(`auth:${getClientIp(request)}`, { limit: 20 })).ok) {
    return NextResponse.json({ error: "Terlalu banyak percobaan login." }, { status: 429 });
  }
  const cfg = getAuthConfig();
  if (!cfg) return NextResponse.json({ error: "Admin sign-in is not configured." }, { status: 503 });

  const url = new URL(request.url);
  let result;
  try {
    result = await finishLogin(cfg, {
      code: url.searchParams.get("code"),
      state: url.searchParams.get("state"),
      oauthCookie: readCookie(request, OAUTH_COOKIE),
      isAllowed: (email) => isAllowedAccount(cfg, email),
    });
  } catch (err) {
    console.warn("[Auth] Google login failed:", err.message);
    result = { error: "google_unreachable" };
  }

  const nextPath =
    result.email && !result.error && result.next === "/cta" && isMentor(cfg, result.email)
      ? "/mentor"
      : result.next || "/admin";
  const target = new URL(nextPath, cfg.appUrl);
  if (result.error) {
    if (result.error === "not_allowed") console.warn("[Auth] Sign-in refused for an unregistered account.");
    target.searchParams.set("error", result.error);
  }
  const res = NextResponse.redirect(target, 302);
  res.cookies.set(OAUTH_COOKIE, "", cookieOptions(cfg, 0, "/api/auth"));
  if (result.email) res.cookies.set(SESSION_COOKIE, createSession(cfg, result.email), cookieOptions(cfg, SESSION_TTL_SEC));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
