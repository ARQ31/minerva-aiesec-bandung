// Minimal Gmail REST API client (server-only, uses OAuth2 refresh token + fetch).
// Zero external packages; works on serverless platforms where SMTP is blocked.
import { fetchWithTimeout } from "./http";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

const cached = { token: null, expiresAt: 0, inFlight: null };

export function clearGmailTokenCache() {
  cached.token = null;
  cached.expiresAt = 0;
  cached.inFlight = null;
}

export function getGmailConfig(env = process.env) {
  const clientId = String(env.GMAIL_CLIENT_ID || env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(env.GMAIL_CLIENT_SECRET || env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  const refreshToken = String(env.GMAIL_REFRESH_TOKEN || "").trim();
  const senderEmail = String(env.GMAIL_SENDER_EMAIL || "").trim() || "me";
  if (!clientId || !clientSecret || !refreshToken) return null;
  return { clientId, clientSecret, refreshToken, senderEmail };
}

function encodeSubjectUtf8(subject) {
  const clean = String(subject || "").replace(/[\r\n]+/g, " ").trim();
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export function buildRawEmail({ fromEmail, fromName = "Minerva - AIESEC in Bandung", to, subject, html }) {
  const cleanFromEmail = String(fromEmail || "").replace(/[\r\n<>",;]+/g, "").trim();
  const cleanTo = String(to || "").replace(/[\r\n<>",;]+/g, "").trim();
  const safeFromName = String(fromName || "Minerva").replace(/[\r\n"]+/g, "").trim();
  const fromHeader =
    cleanFromEmail && cleanFromEmail !== "me" ? `"${safeFromName}" <${cleanFromEmail}>` : `"${safeFromName}"`;
  const bodyBase64 = (
    Buffer.from(String(html || ""), "utf8").toString("base64").match(/.{1,76}/g) || []
  ).join("\r\n");
  const lines = [
    ...(cleanFromEmail && cleanFromEmail !== "me" ? [`From: ${fromHeader}`] : []),
    `To: ${cleanTo}`,
    `Subject: ${encodeSubjectUtf8(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    bodyBase64,
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

// Shared with lib/gcal.js (same refresh token, same cache).
export async function getAccessToken(cfg, now = Date.now(), timeoutMs = 8000) {
  if (cached.token && cached.expiresAt - 60_000 > now) return cached.token;
  if (cached.inFlight) return cached.inFlight;
  cached.inFlight = (async () => {
    const res = await fetchWithTimeout(
      TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          refresh_token: cfg.refreshToken,
          grant_type: "refresh_token",
        }),
      },
      timeoutMs
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`Gmail OAuth ${res.status}: ${data.error_description || data.error || "token failed"}`);
    }
    cached.token = data.access_token;
    cached.expiresAt = Date.now() + (Number(data.expires_in) || 3500) * 1000;
    return cached.token;
  })();
  try {
    return await cached.inFlight;
  } finally {
    cached.inFlight = null;
  }
}

export async function sendGmailMessage(cfg, { to, subject, html, timeoutMs = 8000 }) {
  if (!cfg || !to) throw new Error("Gmail config or recipient missing");
  const accessToken = await getAccessToken(cfg, Date.now(), timeoutMs);
  const raw = buildRawEmail({ fromEmail: cfg.senderEmail, to, subject, html });
  const res = await fetchWithTimeout(
    SEND_URL,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    },
    timeoutMs
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gmail API ${res.status}: ${errText.slice(0, 200)}`);
  }
  return res.json().catch(() => ({ ok: true }));
}
