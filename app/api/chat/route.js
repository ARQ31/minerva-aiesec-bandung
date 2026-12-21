import { NextResponse } from "next/server";
import {
  stripAllEmojis,
  stripEmojiChars,
  extractWidgetTag,
  resolveWidgetIntent,
  buildWidgetPayload,
  getFallbackResponse,
  chunkForReplay,
} from "../../../lib/chat-engine";
import {
  rateLimit,
  getClientIp,
  consumeDailyBudget,
  hasDailyTokens,
  addDailyTokens,
} from "../../../lib/rate-limit";
import { getCached, setCached } from "../../../lib/answer-cache";
import { getAgentConfig } from "../../../lib/agent/llm";
import { runAgent } from "../../../lib/agent/run-agent";
import { agentCacheKey } from "../../../lib/agent/cache-key";
import { sanitizeHistory } from "../../../lib/history";
import { sanitizeProgress } from "../../../lib/onboarding";
import { publicReason } from "../../../lib/fallback-reason";
import { validateAttachment } from "../../../lib/attachment";
import { buildLogEntry, safeLogChat } from "../../../lib/store";
import { readJsonBody, isSameOriginRequest } from "../../../lib/http";
import { SESSION_COOKIE, readCookie } from "../../../lib/admin-auth";
import { getViewer } from "../../../lib/cta/service";
import { captureCorrection } from "../../../lib/learning/capture";
import { getLearningStore } from "../../../lib/learning/store";
import { getKbUploadStore } from "../../../lib/kb/upload-store";
import { isImageUploadEnabled } from "../../../lib/app-settings";

// Vercel: allow up to 60s per request (agent timeout defaults to 45s, the rest
// is for the fallback). Lower plans may cap this.
export const maxDuration = 60;

const MAX_MESSAGE_LENGTH = 1000;
const RATE_LIMIT_PER_MINUTE = 20;
// Message (1000 chars) + history (trimmed to 6000 chars server-side, but the
// client may send more) + progress fit in 48KB. Only requests that carry a
// design image may be bigger, up to MAX_UPLOAD_BYTES.
const MAX_BODY_BYTES = 48 * 1024;
const MAX_UPLOAD_BYTES = 1600 * 1024;
// Image reviews call a vision model: stricter per-IP limit.
const IMAGE_RATE_LIMIT_PER_MINUTE = 5;
const AGENT_SOURCE = "Minerva Agent (Live)";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "Connection": "keep-alive",
  "X-Accel-Buffering": "no",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildFallbackAnswer(message) {
  const fallback = getFallbackResponse(message);
  const parsed = extractWidgetTag(fallback.text);
  return {
    reply: stripAllEmojis(parsed.cleanText),
    extractedTag: parsed.tag,
    source: fallback.source,
  };
}

function buildWidgetsPayload(result, fallbackTag = null) {
  const raw =
    Array.isArray(result?.widgets) && result.widgets.length > 0
      ? result.widgets
      : result?.widgetType || fallbackTag
        ? [{ type: result?.widgetType || fallbackTag, params: result?.widgetParams || null }]
        : [];
  return raw.map((w) => buildWidgetPayload(w.type, w.params)).filter(Boolean);
}

function createSseSender(controller) {
  const encoder = new TextEncoder();
  return {
    send(event, data) {
      try {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      } catch {}
    },
    close() {
      try {
        controller.close();
      } catch {}
    },
  };
}

// Saves the answer for /admin (if Supabase is set up) after it was sent, then
// tells the browser the log id so the thumbs buttons can attach feedback.
async function announceLog(send, entry) {
  const logId = await safeLogChat(buildLogEntry(entry));
  if (logId) send("logged", { logId });
}

async function jsonWithLog(payload, entry) {
  const logId = await safeLogChat(
    buildLogEntry({
      ...entry,
      answer: payload.reply,
      source: payload.source,
      isFallback: payload.isFallback,
      fallbackReason: payload.fallbackReason,
      widgetType: payload.widget?.type,
      steps: payload.steps,
    })
  );
  return NextResponse.json(logId ? { ...payload, logId } : payload);
}

// Plays back an answer that is already complete (cache or fallback).
async function replayAnswer({ send, isClientGone, message, reply, extractedTag, meta, logMeta = {} }) {
  send("meta", meta);
  for (const chunk of chunkForReplay(reply)) {
    if (isClientGone()) return;
    send("token", { chunk });
    await sleep(15);
  }
  const widget = buildWidgetPayload(
    extractedTag || (meta.isFallback ? resolveWidgetIntent(message) : null)
  );
  const widgets = widget ? [widget] : [];
  if (widget) send("widget", widget);
  send("done", { reply, widget, widgets });
  await announceLog(send, {
    question: message,
    answer: reply,
    source: meta.cached ? `${meta.source} (cache)` : meta.source,
    isFallback: meta.isFallback,
    fallbackReason: meta.fallbackReason,
    widgetType: widget?.type,
    ...logMeta,
  });
}

function replayFallbackAnswer({ send, isClientGone, message, fallbackReason, logMeta }) {
  const fb = buildFallbackAnswer(message);
  return replayAnswer({
    logMeta,
    send,
    isClientGone,
    message,
    reply: fb.reply,
    extractedTag: fb.extractedTag,
    meta: { source: fb.source, isLive: false, isFallback: true, fallbackReason: publicReason(fallbackReason), cached: false },
  });
}

// Streams a completed cached or fallback answer as SSE.
function handleReplayStream({ message, cachedAnswer = null, fallbackReason = "not_configured" }) {
  let clientGone = false;
  const isClientGone = () => clientGone;

  const body = new ReadableStream({
    async start(controller) {
      const { send, close } = createSseSender(controller);
      try {
        if (cachedAnswer) {
          await replayAnswer({
            send,
            isClientGone,
            message,
            reply: cachedAnswer.reply,
            extractedTag: cachedAnswer.extractedTag,
            meta: {
              source: cachedAnswer.source || AGENT_SOURCE,
              isLive: true,
              isFallback: false,
              fallbackReason: null,
              cached: true,
            },
          });
        } else {
          await replayFallbackAnswer({ send, isClientGone, message, fallbackReason });
        }
      } finally {
        close();
      }
    },
    cancel() {
      clientGone = true;
    },
  });

  return new Response(body, { headers: SSE_HEADERS });
}

// Streams an agent answer as SSE: step* (tool calls), meta, token*, widget?, done.
// If the agent fails before any text is sent, the local fallback answers.
function handleAgentStream({ message, history, progress, attachment, viewer = null, agentConfig, cacheKey, startedAt = Date.now() }) {
  const upstream = new AbortController();
  let clientGone = false;
  let timedOut = false;
  const isClientGone = () => clientGone;

  const body = new ReadableStream({
    async start(controller) {
      const { send, close } = createSseSender(controller);
      let emitted = false;

      const emit = (text) => {
        let out = stripEmojiChars(text);
        if (!emitted) out = out.replace(/^\s+/, "");
        if (!out) return;
        if (!emitted) {
          emitted = true;
          send("meta", {
            source: AGENT_SOURCE,
            isLive: true,
            isFallback: false,
            fallbackReason: null,
            cached: false,
          });
        }
        send("token", { chunk: out });
      };

      const timer = setTimeout(() => {
        timedOut = true;
        upstream.abort();
      }, agentConfig.timeoutMs);

      try {
        send("stage", { stage: "Minerva lagi mikir..." });
        const result = await runAgent({
          message: withAttachmentNote(message, attachment),
          history,
          progress,
          attachment,
          viewer,
          config: agentConfig,
          signal: upstream.signal,
          onToken: emit,
          onStep: (step) => send("step", step),
          onReset: () => {
            if (emitted) send("reset", {});
          },
        });

        const parsed = extractWidgetTag(result.reply || "");
        const widgets = buildWidgetsPayload(result, parsed.tag);
        const widget = widgets[0] || null;
        const widgetType = widget?.type || null;
        const cleanReply = stripAllEmojis(parsed.cleanText);
        let reply = cleanReply;

        if (!reply && widgets.length === 0) {
          await replayFallbackAnswer({ send, isClientGone, message, fallbackReason: "agent_empty_response" });
          return;
        }

        addDailyTokens(result.tokens).catch((err) => console.warn("[Agent] addDailyTokens failed:", err.message));
        if (!reply) {
          reply = "Here is the interactive card for you to review.";
          if (!emitted) emit(reply);
        }
        if (cacheKey && result.cacheable && cleanReply) {
          setCached(cacheKey, { reply, extractedTag: widgetType, source: AGENT_SOURCE }).catch((err) =>
            console.warn("[Agent] setCached failed:", err.message)
          );
        }
        for (const w of widgets) send("widget", w);
        send("done", { reply, widget, widgets, steps: result.steps, sources: result.sources });
        await announceLog(send, {
          question: message,
          answer: reply,
          source: AGENT_SOURCE,
          steps: result.steps,
          widgetType,
          model: agentConfig.model,
          latencyMs: Date.now() - startedAt,
          hadImage: !!attachment,
        });
        console.log(
          `[Agent] Done. Tools: ${result.steps.map((s) => s.tool).join(", ") || "none"}. Widget: ${widgetType || "none"}`
        );
      } catch (err) {
        if (clientGone) return;
        const reason = `agent_${
          timedOut || err.name === "AbortError" ? "timeout" : err.code || "unreachable"
        }`;
        console.warn(`[Agent] Failed (${reason}):`, err.message);
        if (emitted) {
          send("error", { error: "Connection to Minerva dropped before the answer finished." });
        } else {
          await replayFallbackAnswer({ send, isClientGone, message, fallbackReason: reason });
        }
      } finally {
        clearTimeout(timer);
        close();
      }
    },
    cancel() {
      clientGone = true;
      upstream.abort();
    },
  });

  return new Response(body, { headers: SSE_HEADERS });
}

// Non-streaming agent answer as JSON.
async function handleAgentJson({ message, history, progress, attachment, viewer = null, agentConfig, cacheKey, startedAt = Date.now() }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), agentConfig.timeoutMs);
  try {
    const result = await runAgent({
      message: withAttachmentNote(message, attachment),
      history,
      progress,
      attachment,
      viewer,
      config: agentConfig,
      signal: controller.signal,
    });
    addDailyTokens(result.tokens).catch((err) => console.warn("[Agent] addDailyTokens failed:", err.message));
    const parsed = extractWidgetTag(result.reply || "");
    const widgets = buildWidgetsPayload(result, parsed.tag);
    const widget = widgets[0] || null;
    const widgetType = widget?.type || null;
    const cleanReply = stripAllEmojis(parsed.cleanText);
    const reply = cleanReply || (widgets.length > 0 ? "Here is the interactive card for you to review." : "");
    if (reply) {
      if (cacheKey && result.cacheable && cleanReply) {
        setCached(cacheKey, { reply, extractedTag: widgetType, source: AGENT_SOURCE }).catch((err) =>
          console.warn("[Agent] setCached failed:", err.message)
        );
      }
      return jsonWithLog(
        {
          reply,
          widget,
          widgets,
          steps: result.steps,
          sources: result.sources,
          source: AGENT_SOURCE,
          isLive: true,
          isFallback: false,
          fallbackReason: null,
          cached: false,
        },
        { question: message, model: agentConfig.model, latencyMs: Date.now() - startedAt, hadImage: !!attachment }
      );
    }
    return fallbackJson(message, "agent_empty_response");
  } catch (err) {
    const reason = `agent_${err.name === "AbortError" ? "timeout" : err.code || "unreachable"}`;
    console.warn(`[Agent] Failed (${reason}):`, err.message);
    return fallbackJson(message, reason);
  } finally {
    clearTimeout(timer);
  }
}

function fallbackJson(message, fallbackReason) {
  const fb = buildFallbackAnswer(message);
  return jsonWithLog(
    {
      reply: fb.reply,
      widget: buildWidgetPayload(fb.extractedTag || resolveWidgetIntent(message)),
      source: fb.source,
      isLive: false,
      isFallback: true,
      fallbackReason: publicReason(fallbackReason),
      cached: false,
    },
    { question: message }
  );
}

// Tells the agent an image came with the question (the image itself only goes
// to the review_design tool).
function withAttachmentNote(message, attachment) {
  if (!attachment) return message;
  return `${message}\n\n[Attachment: 1 design image from user ("${attachment.name.replace(/["\n]/g, "")}"). Use review_design to evaluate it.]`;
}

export async function POST(request) {
  try {
    if (!isSameOriginRequest(request, process.env.APP_URL, { requireHeaderInProd: true })) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const contentLength = Number(request.headers.get("content-length")) || 0;
    if (contentLength > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Request payload is too large." },
        { status: 413 }
      );
    }

    const clientIp = getClientIp(request);
    const limit = await rateLimit(clientIp, { limit: RATE_LIMIT_PER_MINUTE });
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many messages right now. Please wait a moment!" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    const parsedBody = await readJsonBody(request, MAX_UPLOAD_BYTES);
    if (parsedBody.tooLarge) {
      return NextResponse.json({ error: "Request payload is too large." }, { status: 413 });
    }
    if (!parsedBody.ok || !parsedBody.body || typeof parsedBody.body !== "object") {
      return NextResponse.json(
        { error: "Invalid request format." },
        { status: 400 }
      );
    }
    const body = parsedBody.body;
    const { message, stream: requestStream } = body;

    const att = validateAttachment(body.attachment);
    if (!att.ok) {
      return NextResponse.json({ error: att.error }, { status: 400 });
    }
    const attachment = att.attachment;
    // Only image requests may use the bigger body limit.
    if (!attachment && parsedBody.size > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Request payload is too large." }, { status: 413 });
    }
    if (attachment) {
      if (!(await isImageUploadEnabled())) {
        return NextResponse.json(
          { error: "Design image upload is currently disabled by an admin." },
          { status: 403 }
        );
      }
      const imgLimit = await rateLimit(`img:${clientIp}`, { limit: IMAGE_RATE_LIMIT_PER_MINUTE });
      if (!imgLimit.ok) {
        return NextResponse.json(
          { error: "Design reviews are limited to 5 per minute. Please wait a moment!" },
          { status: 429, headers: { "Retry-After": String(imgLimit.retryAfterSec) } }
        );
      }
    }

    if (!message || typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        { error: "Message cannot be empty!" },
        { status: 400 }
      );
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters).` },
        { status: 413 }
      );
    }

    let viewer = null;
    const sessionCookie = readCookie(request, SESSION_COOKIE);
    if (sessionCookie) {
      try {
        const v = await getViewer(sessionCookie);
        if (v?.email) viewer = v;
      } catch (err) {
        console.warn("[Chat] viewer lookup failed:", err.message);
      }
    }

    const agentConfig = getAgentConfig();
    // Answers to follow-up questions depend on the conversation, so they are
    // never cached (Phase 2 sends `history`).
    const history = sanitizeHistory(body.history);
    const progress = sanitizeProgress(body.progress);
    captureCorrection({ viewer, message, history, conversationId: body.conversationId }).catch((err) =>
      console.warn("[Learning] capture failed:", err.message)
    );
    const hasHistory = history.length > 0;
    // Agent answers are cached per model + prompt/tool version + approved lessons
    // version, so changing the prompt or approving/disabling lessons refreshes cache.
    // Image reviews and signed-in workspace chats are personal: never cached.
    const canCache = !hasHistory && !attachment && Boolean(agentConfig) && !viewer;
    const [lessonsVer, kbVer] = canCache
      ? await Promise.all([
          getLearningStore()?.lessonsVersion().catch(() => "") || "",
          getKbUploadStore()?.kbVersion().catch(() => "") || "",
        ])
      : ["", ""];
    const cacheExtra = kbVer ? `${lessonsVer || "0"}|kb:${kbVer}` : lessonsVer;
    const cacheKey = canCache ? agentCacheKey(message, agentConfig, cacheExtra) : null;
    const cachedAnswer = cacheKey ? await getCached(cacheKey) : null;

    if (cachedAnswer) {
      if (requestStream === true) {
        return handleReplayStream({ message, cachedAnswer });
      }
      const cachedWidget = buildWidgetPayload(cachedAnswer.extractedTag);
      return jsonWithLog(
        {
          reply: cachedAnswer.reply,
          widget: cachedWidget,
          widgets: cachedWidget ? [cachedWidget] : [],
          source: cachedAnswer.source || AGENT_SOURCE,
          isLive: true,
          isFallback: false,
          fallbackReason: null,
          cached: true,
        },
        { question: message }
      );
    }

    if (!agentConfig) {
      if (requestStream === true) {
        return handleReplayStream({ message, fallbackReason: "not_configured" });
      }
      return fallbackJson(message, "not_configured");
    }

    if (!(await hasDailyTokens(agentConfig.dailyTokenLimit)) || !(await consumeDailyBudget(agentConfig.dailyRequestLimit))) {
      console.warn("[Agent] Daily request limit reached, using local fallback.");
      if (requestStream === true) {
        return handleReplayStream({ message, fallbackReason: "agent_budget" });
      }
      return fallbackJson(message, "agent_budget");
    }

    const startedAt = Date.now();
    if (requestStream === true) {
      return handleAgentStream({ message, history, progress, attachment, viewer, agentConfig, cacheKey, startedAt });
    }
    return handleAgentJson({ message, history, progress, attachment, viewer, agentConfig, cacheKey, startedAt });
  } catch (error) {
    console.error("API Chat route error:", error);
    return NextResponse.json(
      { error: "Ada kendala teknis nih bestie, coba lagi sebentar ya!" },
      { status: 500 }
    );
  }
}
