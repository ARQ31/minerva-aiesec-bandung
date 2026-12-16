// Google sign-in for /admin (OAuth 2.0 authorization code + PKCE), with an
// email allowlist and an HMAC-signed session cookie. No auth library.
// Env: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, ADMIN_EMAILS
//      (comma-separated), ADMIN_SESSION_SECRET (32+ chars), APP_URL.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { fetchWithTimeout } from "./http";

export const SESSION_COOKIE = "minerva_admin";
export const OAUTH_COOKIE = "minerva_oauth";
export const SESSION_TTL_SEC = 8 * 60 * 60;
export const OAUTH_TTL_SEC = 10 * 60;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export function getAuthConfig(env = process.env) {
  const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret, ADMIN_SESSION_SECRET: sessionSecret } = env;
  const list = (v) =>
    new Set(
      String(v || "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );
  const adminEmails = list(env.ADMIN_EMAILS);
  // Mentors manage CTAs (/mentor). Admins are always mentors too.
  const mentorEmails = new Set([...list(env.MENTOR_EMAILS), ...adminEmails]);
  if (!clientId || !clientSecret || !sessionSecret || sessionSecret.length < 32 || mentorEmails.size === 0) return null;
  const appUrl = String(env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return { clientId, clientSecret, sessionSecret, adminEmails, mentorEmails, appUrl, redirectUri: `${appUrl}/api/auth/callback`, secure: appUrl.startsWith("https://") };
}

// Pages a sign-in may return to (never an arbitrary URL: no open redirect).
export const LOGIN_TARGETS = ["/", "/admin", "/mentor", "/cta"];
export const safeNext = (next) => (LOGIN_TARGETS.includes(next) ? next : "/admin");

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const hmac = (secret, data) => createHmac("sha256", secret).update(data).digest("base64url");

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// value.signature, where value is base64url JSON with an `exp` (seconds).
export function signToken(payload, secret) {
  const value = b64url(JSON.stringify(payload));
  return `${value}.${hmac(secret, value)}`;
}

export function verifyToken(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [value, sig] = parts;
  if (!value || !sig || !safeEqual(sig, hmac(secret, value))) return null;
  try {
    const payload = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!payload || typeof payload.exp !== "number" || payload.exp < nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

export function startLogin(cfg, nowSec = Math.floor(Date.now() / 1000), next = "/admin") {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const url = `${AUTH_URL}?${new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: "openid email",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  })}`;
  const oauthCookie = signToken({ state, verifier, next: safeNext(next), exp: nowSec + OAUTH_TTL_SEC }, cfg.sessionSecret);
  return { url, oauthCookie };
}

// Returns { email, next } for an allowed account, or { error, next }.
// `isAllowed(email)` decides who may sign in (default: admins only).
export async function finishLogin(cfg, { code, state, oauthCookie, isAllowed, timeoutMs = 8000 }) {
  const pending = verifyToken(oauthCookie, cfg.sessionSecret);
  if (!pending || !state || !safeEqual(state, pending.state)) return { error: "invalid_state" };
  const next = safeNext(pending.next);
  if (typeof code !== "string" || !code) return { error: "missing_code", next };

  const tokenRes = await fetchWithTimeout(
    TOKEN_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: cfg.redirectUri,
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
      }),
    },
    timeoutMs
  );
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.access_token) return { error: "token_exchange_failed", next };

  // Ask Google who this is (Google verifies the token; no local JWT parsing).
  const infoRes = await fetchWithTimeout(
    USERINFO_URL,
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    timeoutMs
  );
  const info = await infoRes.json().catch(() => ({}));
  const email = String(info.email || "").toLowerCase();
  if (!infoRes.ok || !email || info.email_verified !== true) return { error: "unverified_email", next };
  const allowed = isAllowed ? await isAllowed(email) : cfg.adminEmails.has(email);
  if (!allowed) return { error: "not_allowed", next };
  return { email, next };
}

export function createSession(cfg, email, nowSec = Math.floor(Date.now() / 1000)) {
  return signToken({ email, exp: nowSec + SESSION_TTL_SEC }, cfg.sessionSecret);
}

// The allowlist is checked again on every request, so removing an email from
// ADMIN_EMAILS revokes access immediately.
export function readSession(cfg, cookieValue, nowSec) {
  if (!cfg) return null;
  const payload = verifyToken(cookieValue, cfg.sessionSecret, nowSec);
  if (!payload || typeof payload.email !== "string" || !cfg.adminEmails.has(payload.email)) return null;
  return { email: payload.email };
}

// Any signed-in account (admin, mentor or newie). Roles are checked by the
// page: isMentor() here, newies against the database.
export function readUserSession(cfg, cookieValue, nowSec) {
  if (!cfg) return null;
  const payload = verifyToken(cookieValue, cfg.sessionSecret, nowSec);
  return payload && typeof payload.email === "string" ? { email: payload.email } : null;
}

export const isAdmin = (cfg, email) => !!cfg && cfg.adminEmails.has(String(email || "").toLowerCase());
export const isMentor = (cfg, email) => !!cfg && cfg.mentorEmails.has(String(email || "").toLowerCase());

export function cookieOptions(cfg, maxAge, path = "/") {
  return { httpOnly: true, secure: cfg.secure, sameSite: "lax", path, maxAge };
}

// Reads a cookie from the raw Cookie header (works for Request and NextRequest).
export function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
