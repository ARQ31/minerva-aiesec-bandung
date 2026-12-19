// Telegram Bot API client (no SDK). Env: TELEGRAM_BOT_TOKEN,
// TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET.
import { timingSafeEqual } from "node:crypto";
import { splitTelegramHtml } from "./telegram-format";

const MAX_MESSAGE_TEXT = 1000;
const MAX_REPLY_TEXT = 1500;
const CALLBACK_DATA_RE = /^(?:(?:ok|no):[A-Za-z0-9_-]{16,32}|fb:[0-9a-f-]{36}:(?:1|-1))$/i;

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

export function sendChatAction(cfg, chatId, action = "typing") {
  return api(cfg, "sendChatAction", { chat_id: chatId, action });
}

export async function sendTelegramMessage(
  cfg,
  chatId,
  html,
  { replyMarkup, replyToMessageId } = {}
) {
  const chunks = splitTelegramHtml(html, 3800);
  if (chunks.length === 0) return null;

  let last = null;
  for (let i = 0; i < chunks.length; i++) {
    const payload = {
      chat_id: chatId,
      text: chunks[i],
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    };
    if (i === 0 && replyToMessageId) {
      payload.reply_parameters = { message_id: replyToMessageId };
    }
    if (i === chunks.length - 1 && replyMarkup) {
      payload.reply_markup = replyMarkup;
    }
    last = await api(cfg, "sendMessage", payload);
  }
  return last;
}

export function editMessageText(cfg, chatId, messageId, html, { replyMarkup } = {}) {
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: String(html ?? "").slice(0, 4000),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  };
  if (replyMarkup !== undefined) {
    payload.reply_markup = replyMarkup;
  }
  return api(cfg, "editMessageText", payload);
}

export function answerCallbackQuery(cfg, callbackQueryId, text = "") {
  const payload = { callback_query_id: callbackQueryId };
  if (text) payload.text = String(text).slice(0, 200);
  return api(cfg, "answerCallbackQuery", payload);
}

export function setTelegramWebhook(cfg, url) {
  return api(cfg, "setWebhook", {
    url,
    secret_token: cfg.webhookSecret,
    allowed_updates: ["message", "callback_query"],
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

// Link a member: t.me/<bot>?start=<code>. Telegram allows [A-Za-z0-9_-]{1,64}.
export function telegramStartUrl(cfg, code) {
  return `https://t.me/${cfg.username}?start=${code}`;
}

// Legacy parser: { chatId, username, command, arg } for private text messages, else null.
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

// Extended parser for chat, replies, media, and validated inline callbacks (private chats only).
export function parseTelegramUpdate(update) {
  const cb = update?.callback_query;
  if (cb) {
    const msg = cb.message;
    if (msg?.chat?.type !== "private" || typeof cb.data !== "string" || !CALLBACK_DATA_RE.test(cb.data)) {
      return null;
    }
    return {
      kind: "callback",
      updateId: Number.isFinite(update.update_id) ? update.update_id : null,
      chatId: msg.chat.id,
      messageId: msg.message_id,
      callbackId: cb.id,
      data: cb.data,
    };
  }

  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private") return null;

  const hasPhoto = Array.isArray(msg.photo) && msg.photo.length > 0;
  const hasDocument = Boolean(msg.document);
  const rawText = typeof msg.text === "string" ? msg.text : "";
  if (!rawText && !hasPhoto && !hasDocument) return null;

  const trimmed = rawText.trim();
  const m = trimmed.match(/^\/([a-z]+)(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?/i);
  const replyMsg = msg.reply_to_message;
  const replyToText =
    replyMsg?.from?.is_bot === true && typeof replyMsg.text === "string" && replyMsg.text.trim()
      ? replyMsg.text.trim().slice(0, MAX_REPLY_TEXT)
      : null;

  return {
    kind: "message",
    updateId: Number.isFinite(update.update_id) ? update.update_id : null,
    chatId: msg.chat.id,
    messageId: msg.message_id ?? null,
    username: /^[A-Za-z0-9_]{1,32}$/.test(msg.from?.username || "") ? msg.from.username : null,
    command: m ? m[1].toLowerCase() : null,
    arg: m?.[2] || null,
    text: trimmed.slice(0, MAX_MESSAGE_TEXT),
    replyToText,
    hasPhoto,
    hasDocument,
  };
}
