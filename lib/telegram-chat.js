// Telegram chat handler for linked members: reuses runAgent, shared rate limits,
// anonymous chat logs, self-learning correction capture, and shared executeAction.
// All bot system copy and button labels stay full English with zero emojis.
import { randomBytes, randomUUID } from "node:crypto";
import { isAdmin, isMentor } from "./admin-auth";
import { getAgentConfig } from "./agent/llm";
import { runAgent } from "./agent/run-agent";
import { executeAction } from "./agent/execute-action";
import { verifyActionToken } from "./agent/action-token";
import { extractWidgetTag, stripAllEmojis, getFallbackResponse } from "./chat-engine";
import { sanitizeHistory } from "./history";
import { captureCorrection } from "./learning/capture";
import { rateLimit, consumeDailyBudget, hasDailyTokens, addDailyTokens } from "./rate-limit";
import { getStore } from "./store";
import {
  sendChatAction,
  sendTelegramMessage,
  editMessageText,
  answerCallbackQuery,
} from "./telegram";
import {
  escapeTelegramHtml,
  markdownToTelegramHtml,
  widgetFallbackText,
} from "./telegram-format";
import { chatKey, getTelegramChatStore } from "./telegram-chat-store";

const WIB_MS = 7 * 3_600_000;
const TYPING_INTERVAL_MS = 4500;
const MAX_ACTION_CARDS = 3;

export const TELEGRAM_HELP = [
  "Hi! I am Minerva, the AIESEC in Bandung Brand and Marketing assistant.",
  "",
  "Connect your account from the CTA page in Minerva (click <b>Connect Telegram</b>) to ask brand questions and manage your CTAs directly here.",
  "",
  "Commands:",
  "/new - start a fresh conversation",
  "/cta - view your open CTAs",
  "/stop - disconnect Telegram from Minerva",
  "/help - show this guide",
].join("\n");

function wibDateKey(nowMs) {
  return new Date(nowMs + WIB_MS).toISOString().slice(0, 10);
}

function getDailyChatLimit(env = process.env) {
  const raw = env.TELEGRAM_CHAT_DAILY_LIMIT;
  if (raw === undefined || raw === "") return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

function getTelegramMaxOutputTokens(env = process.env) {
  const n = Number(env.TELEGRAM_MAX_OUTPUT_TOKENS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 900;
}

function buildViewer(authCfg, newie) {
  const email = String(newie.email || "").toLowerCase();
  return {
    cfg: authCfg,
    email,
    isMentor: isMentor(authCfg, email),
    isAdmin: isAdmin(authCfg, email),
    newie,
  };
}

function formatActionCardHtml(widget, appUrl) {
  const p = widget?.payload || {};
  const lines = [`<b>${escapeTelegramHtml(p.title || "Confirm Action")}</b>`];
  if (p.summary) lines.push(escapeTelegramHtml(p.summary));
  if (Array.isArray(p.details) && p.details.length > 0) {
    lines.push("");
    for (const d of p.details.slice(0, 8)) {
      if (d?.label && d?.value) {
        lines.push(`<b>${escapeTelegramHtml(d.label)}:</b> ${escapeTelegramHtml(d.value)}`);
      }
    }
  }
  if (p.editable && appUrl) {
    lines.push("");
    lines.push(`To edit details before confirming, use the web app: ${escapeTelegramHtml(appUrl)}`);
  }
  return lines.join("\n");
}

function randomActionRowId() {
  return randomBytes(14).toString("base64url");
}

async function sendActionCards({ widgets, tg, chatId, key, authCfg, chatStore, appUrl }) {
  const actionWidgets = (widgets || [])
    .filter((w) => w?.type === "AGENT_ACTION_WIDGET" && w?.payload?.token)
    .slice(0, MAX_ACTION_CARDS);

  for (const widget of actionWidgets) {
    const token = widget.payload.token;
    const verified = verifyActionToken(authCfg, token);
    if (!verified.ok) continue;

    const id = randomActionRowId();
    const expiresAt = new Date(verified.claims.exp * 1000).toISOString();
    await chatStore.createPendingAction({
      id,
      chatKey: key,
      token,
      overrides: null,
      expiresAt,
    });

    const html = formatActionCardHtml(widget, appUrl);
    await sendTelegramMessage(tg, chatId, html, {
      replyMarkup: {
        inline_keyboard: [
          [
            { text: "Confirm", callback_data: `ok:${id}` },
            { text: "Cancel", callback_data: `no:${id}` },
          ],
        ],
      },
    }).catch((err) => console.warn("[Telegram] action card send failed:", err.message));
  }
}

export async function handleTelegramChatMessage(
  msg,
  { tg, ctaStore, chatStore = getTelegramChatStore(), authCfg, now = Date.now() }
) {
  const appUrl = String(authCfg?.appUrl || process.env.APP_URL || "").replace(/\/+$/, "");
  const send = (html, opts) =>
    sendTelegramMessage(tg, msg.chatId, html, opts).catch((err) =>
      console.warn("[Telegram] reply failed:", err.message)
    );

  if (msg.command === "help" || msg.command === "bantuan") {
    await send(TELEGRAM_HELP);
    return { handled: true, command: "help" };
  }

  const newie = await ctaStore.findNewieByChat(msg.chatId);
  if (!newie) {
    await send(TELEGRAM_HELP);
    return { handled: true, linked: false };
  }

  const secret = authCfg?.sessionSecret || process.env.ADMIN_SESSION_SECRET || "";
  const canPersistChat = Boolean(chatStore && secret);
  const key = canPersistChat ? chatKey(msg.chatId, secret) : null;

  if (msg.command === "new" || msg.command === "baru" || (msg.command === "start" && !msg.arg)) {
    if (canPersistChat) await chatStore.clearConversation(key);
    await send("Started a fresh conversation.");
    return { handled: true, command: "new" };
  }

  if (msg.hasPhoto || msg.hasDocument) {
    const dest = appUrl ? ` ${escapeTelegramHtml(appUrl)}` : " the web app.";
    await send(
      `Design review from photos or documents is not available on Telegram yet. Upload your design on the web:${dest}`
    );
    return { handled: true, mediaSkipped: true };
  }

  if (!msg.text) {
    await send(TELEGRAM_HELP);
    return { handled: true };
  }

  const viewer = buildViewer(authCfg, newie);
  const agentConfig = getAgentConfig();
  const telegramAgentConfig = agentConfig
    ? {
        ...agentConfig,
        maxOutputTokens: Math.min(agentConfig.maxOutputTokens || 2048, getTelegramMaxOutputTokens()),
      }
    : null;

  let typingTimer = null;
  const startTyping = () => {
    sendChatAction(tg, msg.chatId, "typing").catch(() => {});
    typingTimer = setInterval(() => {
      sendChatAction(tg, msg.chatId, "typing").catch(() => {});
    }, TYPING_INTERVAL_MS);
  };
  const stopTyping = () => {
    if (typingTimer) {
      clearInterval(typingTimer);
      typingTimer = null;
    }
  };

  startTyping();

  const startedAt = Date.now();
  let cleanReply = "";
  let widgets = [];
  let tools = [];
  let model = telegramAgentConfig?.model || "fallback";
  let source = "telegram";
  let isFallback = false;
  let fallbackReason = null;
  let convo = { messages: [], recentLogIds: [] };

  try {
    // Independent pre-LLM checks run in parallel to minimize latency.
    const dailyLimit = getDailyChatLimit();
    const [minuteRl, dayRl, dailyTokensOk, loadedConvo] = await Promise.all([
      (async () => await rateLimit(`tgchat_ai:${msg.chatId}`, { limit: 10, windowMs: 60_000 }))(),
      dailyLimit > 0
        ? (async () =>
            await rateLimit(`tgchat_day:${viewer.email}:${wibDateKey(now)}`, {
              limit: dailyLimit,
              windowMs: 86_400_000,
            }))()
        : { ok: true },
      telegramAgentConfig ? (async () => await hasDailyTokens(telegramAgentConfig.dailyTokenLimit, now))() : true,
      canPersistChat ? chatStore.getConversation(key, now) : { messages: [], recentLogIds: [] },
    ]);

    if (!minuteRl.ok) {
      stopTyping();
      await send("You are sending messages too fast. Please wait a moment and try again.");
      return { handled: true, limited: true };
    }

    if (!dayRl.ok) {
      stopTyping();
      await send("Daily chat limit reached. Try again tomorrow or continue on the web.");
      return { handled: true, limited: true };
    }

    convo = loadedConvo;

    const hasBudget =
      !telegramAgentConfig ||
      (dailyTokensOk && (await consumeDailyBudget(telegramAgentConfig.dailyRequestLimit, now)));

    const historyRaw = convo.messages.slice();
    if (msg.replyToText) {
      const lastAssistant = [...historyRaw].reverse().find((m) => m.role === "assistant");
      if (!lastAssistant || lastAssistant.content !== msg.replyToText) {
        historyRaw.push({ role: "assistant", content: msg.replyToText });
      }
    }
    const history = sanitizeHistory(historyRaw);

    // Fire-and-forget self-learning capture (signed-in linked member, anonymous row).
    captureCorrection({ viewer, message: msg.text, history, conversationId: null }).catch((err) =>
      console.warn("[Learning] telegram capture failed:", err.message)
    );

    if (!telegramAgentConfig) {
      const fb = getFallbackResponse(msg.text);
      cleanReply = stripAllEmojis(fb?.reply || "");
      isFallback = true;
      fallbackReason = "not_configured";
    } else if (!hasBudget) {
      const fb = getFallbackResponse(msg.text);
      cleanReply = stripAllEmojis(fb?.reply || "Daily AI budget reached. Please try again tomorrow.");
      isFallback = true;
      fallbackReason = "agent_budget";
    } else {
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), telegramAgentConfig.timeoutMs);
      try {
        const result = await runAgent({
          message: msg.text,
          history,
          viewer,
          config: telegramAgentConfig,
          signal: controller.signal,
        });
        addDailyTokens(result.tokens, now).catch((err) =>
          console.warn("[Agent] addDailyTokens failed:", err.message)
        );
        const parsed = extractWidgetTag(result.reply || "");
        cleanReply = stripAllEmojis(parsed.cleanText);
        widgets = Array.isArray(result.widgets) ? result.widgets : [];
        tools = Array.isArray(result.steps) ? result.steps.map((s) => s.tool).filter(Boolean) : [];
        if (!cleanReply && widgets.length === 0) {
          const fb = getFallbackResponse(msg.text);
          cleanReply = stripAllEmojis(fb?.reply || "Sorry, I could not generate a reply. Please try again.");
          isFallback = true;
          fallbackReason = "agent_empty_response";
        } else if (!cleanReply) {
          cleanReply = "Please review the confirmation card below.";
        }
      } finally {
        clearTimeout(abortTimer);
      }
    }
  } catch (err) {
    console.warn("[Telegram] agent failed:", err.message);
    const fb = getFallbackResponse(msg.text);
    cleanReply = stripAllEmojis(
      fb?.reply || "Sorry, something went wrong while answering. Please try again shortly."
    );
    isFallback = true;
    fallbackReason = "agent_error";
  } finally {
    stopTyping();
  }

  const logStore = getStore();
  const canLog = Boolean(logStore && logStore.name !== "disabled");
  const pendingLogId = canLog ? randomUUID() : null;

  const bodyHtml = markdownToTelegramHtml(cleanReply);
  const extraHtml = widgetFallbackText(widgets, appUrl);
  const finalHtml = extraHtml ? `${bodyHtml}\n\n${extraHtml}` : bodyHtml;

  const feedbackMarkup =
    pendingLogId && /^[0-9a-f-]{36}$/i.test(String(pendingLogId))
      ? {
          inline_keyboard: [
            [
              { text: "Helpful", callback_data: `fb:${pendingLogId}:1` },
              { text: "Not helpful", callback_data: `fb:${pendingLogId}:-1` },
            ],
          ],
        }
      : undefined;

  const logPromise = canLog
    ? logStore
        .logChat({
          id: pendingLogId,
          question: msg.text,
          answer: cleanReply,
          source,
          is_fallback: isFallback,
          fallback_reason: fallbackReason,
          tools,
          widget: widgets[0]?.type || null,
          model,
          latency_ms: Date.now() - startedAt,
          had_image: false,
        })
        .catch((err) => {
          console.warn("[Telegram] logChat failed:", err.message);
          return null;
        })
    : Promise.resolve(null);

  const [, savedLogId] = await Promise.all([
    send(finalHtml || "Please try asking that again.", { replyMarkup: feedbackMarkup }),
    logPromise,
  ]);
  const logId = savedLogId ? pendingLogId : null;

  if (canPersistChat && widgets.length > 0 && authCfg?.sessionSecret) {
    await sendActionCards({
      widgets,
      tg,
      chatId: msg.chatId,
      key,
      authCfg,
      chatStore,
      appUrl,
    });
  }

  if (canPersistChat) {
    const nextMessages = [
      ...convo.messages,
      { role: "user", content: msg.text },
      { role: "assistant", content: cleanReply.slice(0, 1500) },
    ];
    const nextLogIds = logId ? [...convo.recentLogIds, String(logId)] : convo.recentLogIds;
    await chatStore
      .saveConversation(key, { messages: nextMessages, recentLogIds: nextLogIds }, now)
      .catch((err) => console.warn("[Telegram] saveConversation failed:", err.message));
  }

  return { handled: true, chat: true, isFallback, logId };
}

export async function handleTelegramCallback(
  cb,
  { tg, ctaStore, chatStore = getTelegramChatStore(), authCfg, now = Date.now() }
) {
  const ack = (text = "") =>
    answerCallbackQuery(tg, cb.callbackId, text).catch((err) =>
      console.warn("[Telegram] answerCallbackQuery failed:", err.message)
    );

  const newie = await ctaStore.findNewieByChat(cb.chatId);
  if (!newie) {
    await ack("Please connect your Telegram account first.");
    return { handled: true, ok: false };
  }

  const secret = authCfg?.sessionSecret || process.env.ADMIN_SESSION_SECRET || "";
  if (!chatStore || !secret) {
    await ack("This action is temporarily unavailable.");
    return { handled: true, ok: false };
  }

  const key = chatKey(cb.chatId, secret);

  // Feedback button: fb:<logId>:<1|-1>
  const fbMatch = cb.data.match(/^fb:([0-9a-f-]{36}):(1|-1)$/i);
  if (fbMatch) {
    const [, logId, ratingStr] = fbMatch;
    const convo = await chatStore.getConversation(key, now);
    if (!convo.recentLogIds.includes(logId)) {
      await ack("Feedback session expired for this message.");
      return { handled: true, ok: false };
    }
    try {
      const logStore = getStore();
      if (logStore && logStore.name !== "disabled") {
        await logStore.saveFeedback({ logId, rating: Number(ratingStr) });
      }
      await ack("Thanks for your feedback.");
      return { handled: true, ok: true, feedback: Number(ratingStr) };
    } catch (err) {
      console.warn("[Telegram] saveFeedback failed:", err.message);
      await ack("Could not save feedback right now.");
      return { handled: true, ok: false };
    }
  }

  // Action button: ok:<id> | no:<id>
  const actMatch = cb.data.match(/^(ok|no):([A-Za-z0-9_-]{16,32})$/);
  if (!actMatch) {
    await ack("Invalid action.");
    return { handled: true, ok: false };
  }
  const [, decision, id] = actMatch;

  const row = await chatStore.getPendingAction(id);
  if (!row || row.chat_key !== key) {
    await ack("This action has expired. Ask Minerva to prepare it again.");
    return { handled: true, ok: false, expired: true };
  }

  if (new Date(row.expires_at).getTime() <= now) {
    await chatStore.deletePendingAction(id).catch(() => {});
    await editMessageText(tg, cb.chatId, cb.messageId, "This action has expired. Ask Minerva to prepare it again.", {
      replyMarkup: { inline_keyboard: [] },
    }).catch(() => {});
    await ack("This action has expired.");
    return { handled: true, ok: false, expired: true };
  }

  if (decision === "no") {
    await chatStore.deletePendingAction(id);
    await editMessageText(tg, cb.chatId, cb.messageId, "Cancelled.", {
      replyMarkup: { inline_keyboard: [] },
    }).catch(() => {});
    await ack("Cancelled.");
    return { handled: true, ok: true, cancelled: true };
  }

  // Delete first to prevent duplicate button taps across instances, then execute
  // (executeAction also enforces single-use claim via Supabase).
  await chatStore.deletePendingAction(id);
  const viewer = buildViewer(authCfg, newie);
  const result = await executeAction(viewer, { token: row.token, overrides: row.overrides });

  if (!result.ok) {
    await editMessageText(tg, cb.chatId, cb.messageId, escapeTelegramHtml(result.error || "Action failed."), {
      replyMarkup: { inline_keyboard: [] },
    }).catch(() => {});
    await ack("Action failed.");
    return { handled: true, ok: false };
  }

  let nextMarkup = { inline_keyboard: [] };
  if (result.undoToken) {
    const undoCheck = verifyActionToken(authCfg, result.undoToken);
    if (undoCheck.ok) {
      const undoId = randomActionRowId();
      await chatStore.createPendingAction({
        id: undoId,
        chatKey: key,
        token: result.undoToken,
        overrides: null,
        expiresAt: new Date(undoCheck.claims.exp * 1000).toISOString(),
      });
      nextMarkup = {
        inline_keyboard: [[{ text: "Undo", callback_data: `ok:${undoId}` }]],
      };
    }
  }

  await editMessageText(tg, cb.chatId, cb.messageId, escapeTelegramHtml(result.message || "Done."), {
    replyMarkup: nextMarkup,
  }).catch(() => {});
  await ack("Done.");
  return { handled: true, ok: true };
}
