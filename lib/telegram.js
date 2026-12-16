// Telegram Bot API client (no SDK). Env: TELEGRAM_BOT_TOKEN,
// TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET.
import { timingSafeEqual } from "node:crypto";

export function getTelegramConfig(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const username = String(env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "");
  if (!token || !username) return null;
  return { token, username, webhookSecret: env.TELEGRAM_WEBHOOK_SECRET || "" };
}

async function api(cfg, method, body, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${cfg.token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    // Never put the token (it is in the URL) into errors or logs.
    if (!data.ok) throw new Error(`Telegram ${method} failed: ${data.error_code || res.status} ${String(data.description || "").slice(0, 120)}`);
    return data.result;
  } finally {
    clearTimeout(timer);
  }
}

export function sendTelegramMessage(cfg, chatId, html) {
  return api(cfg, "sendMessage", {
    chat_id: chatId,
    text: html.slice(0, 4000),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  });
}

export function setTelegramWebhook(cfg, url) {
  return api(cfg, "setWebhook", {
    url,
    secret_token: cfg.webhookSecret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
}

// Telegram sends the secret in this header on every webhook call.
export function verifyWebhookSecret(cfg, headerValue) {
  if (!cfg?.webhookSecret || cfg.webhookSecret.length < 16) return false;
  const a = Buffer.from(String(headerValue || ""));
  const b = Buffer.from(cfg.webhookSecret);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Link a newie: t.me/<bot>?start=<code>. Telegram allows [A-Za-z0-9_-]{1,64}.
export function telegramStartUrl(cfg, code) {
  return `https://t.me/${cfg.username}?start=${code}`;
}

// { chatId, username, command, arg } for private text messages, else null.
export function parseUpdate(update) {
  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private" || typeof msg.text !== "string") return null;
  const m = msg.text.trim().match(/^\/([a-z]+)(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?/i);
  return {
    chatId: msg.chat.id,
    // Telegram usernames are 5-32 of [A-Za-z0-9_]; anything else is dropped.
    username: /^[A-Za-z0-9_]{1,32}$/.test(msg.from?.username || "") ? msg.from.username : null,
    command: m ? m[1].toLowerCase() : null,
    arg: m?.[2] || null,
  };
}
