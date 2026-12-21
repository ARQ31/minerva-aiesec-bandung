import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseTelegramUpdate } from "../lib/telegram";
import {
  markdownToTelegramHtml,
  splitTelegramHtml,
  widgetFallbackText,
} from "../lib/telegram-format";
import {
  createMemoryTelegramChatStore,
  chatKey,
  __setTelegramChatStoreForTests,
} from "../lib/telegram-chat-store";
import { createActionToken } from "../lib/agent/action-token";
import { __setSharedStateForTests } from "../lib/shared-state";
import { createMemorySharedState } from "../lib/shared-state/memory";

const mockRunAgent = vi.fn();
const mockCaptureCorrection = vi.fn(async () => true);
const mockLogChat = vi.fn(async (entry) => entry?.id || "11111111-1111-4111-8111-111111111111");
const mockSaveFeedback = vi.fn(async () => true);
const mockCtaStore = {
  findNewieByChat: vi.fn(),
  listAssignmentsForNewie: vi.fn(async () => []),
  getAssignment: vi.fn(),
  setAssignmentStatus: vi.fn(),
};

vi.mock("../lib/agent/run-agent", () => ({
  runAgent: (...args) => mockRunAgent(...args),
}));

vi.mock("../lib/learning/capture", () => ({
  captureCorrection: (...args) => mockCaptureCorrection(...args),
}));

vi.mock("../lib/store", () => ({
  getStore: () => ({
    name: "supabase",
    logChat: (...args) => mockLogChat(...args),
    saveFeedback: (...args) => mockSaveFeedback(...args),
  }),
}));

vi.mock("../lib/cta/store", () => ({
  getCtaStore: () => mockCtaStore,
}));

const SECRET = "t".repeat(40);
const AUTH_CFG = {
  clientId: "cid",
  clientSecret: "csec",
  adminEmails: new Set(["admin@aiesec.or.id"]),
  mentorEmails: new Set(["admin@aiesec.or.id"]),
  sessionSecret: SECRET,
  appUrl: "https://minerva.example.com",
};
const TG_CFG = {
  token: "123:ABC",
  username: "MinervaCtaBot",
  webhookSecret: "whsec_1234567890abcdef",
};
const LINKED_MEMBER = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Ariq Member",
  email: "member@aiesec.or.id",
  telegram_chat_id: 777,
};

function makeTelegramFetchMock() {
  const calls = [];
  const fn = vi.fn(async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : {};
    const method = String(url).split("/").pop();
    calls.push({ method, body });
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  return { fn, calls };
}

beforeEach(() => {
  vi.clearAllMocks();
  __setSharedStateForTests(createMemorySharedState({ persist: false }));
  __setTelegramChatStoreForTests(createMemoryTelegramChatStore());
  vi.stubEnv("TELEGRAM_BOT_TOKEN", TG_CFG.token);
  vi.stubEnv("TELEGRAM_BOT_USERNAME", TG_CFG.username);
  vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", TG_CFG.webhookSecret);
  vi.stubEnv("ADMIN_SESSION_SECRET", SECRET);
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "cid");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "csec");
  vi.stubEnv("ADMIN_EMAILS", "admin@aiesec.or.id");
  vi.stubEnv("APP_URL", AUTH_CFG.appUrl);
  vi.stubEnv("AGENT_LLM_BASE_URL", "https://llm.example.com/v1");
  vi.stubEnv("AGENT_LLM_API_KEY", "sk-test");
  vi.stubEnv("AGENT_MODEL", "test-model");
  vi.stubEnv("TELEGRAM_CHAT_DAILY_LIMIT", "60");
});

afterEach(() => {
  __setSharedStateForTests(null);
  __setTelegramChatStoreForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("parseTelegramUpdate", () => {
  it("parses private text messages with length cap and bot-only reply context", () => {
    const longText = "a".repeat(1200);
    const parsed = parseTelegramUpdate({
      update_id: 101,
      message: {
        chat: { id: 777, type: "private" },
        message_id: 5,
        from: { username: "ariq_1" },
        text: longText,
        reply_to_message: { from: { is_bot: true }, text: "Previous bot answer" },
      },
    });
    expect(parsed.kind).toBe("message");
    expect(parsed.updateId).toBe(101);
    expect(parsed.text.length).toBe(1000);
    expect(parsed.replyToText).toBe("Previous bot answer");

    const fromUserReply = parseTelegramUpdate({
      message: {
        chat: { id: 777, type: "private" },
        text: "follow up",
        reply_to_message: { from: { is_bot: false }, text: "User message" },
      },
    });
    expect(fromUserReply.replyToText).toBeNull();
  });

  it("validates callback_data and ignores groups and invalid payloads", () => {
    expect(
      parseTelegramUpdate({
        update_id: 202,
        callback_query: {
          id: "cb1",
          data: "ok:abcdefghijklmnop",
          message: { chat: { id: 777, type: "private" }, message_id: 9 },
        },
      })
    ).toEqual({
      kind: "callback",
      updateId: 202,
      chatId: 777,
      messageId: 9,
      callbackId: "cb1",
      data: "ok:abcdefghijklmnop",
    });

    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "cb2",
          data: "fb:11111111-1111-4111-8111-111111111111:-1",
          message: { chat: { id: 777, type: "private" }, message_id: 9 },
        },
      })
    ).toBeTruthy();

    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "cb3",
          data: "evil:drop_table",
          message: { chat: { id: 777, type: "private" }, message_id: 9 },
        },
      })
    ).toBeNull();

    expect(
      parseTelegramUpdate({
        message: { chat: { id: -100, type: "group" }, text: "hello" },
      })
    ).toBeNull();
  });

  it("flags photo and document messages without requiring text", () => {
    const p = parseTelegramUpdate({
      message: { chat: { id: 777, type: "private" }, photo: [{ file_id: "f1" }] },
    });
    expect(p.hasPhoto).toBe(true);
    expect(p.hasDocument).toBe(false);
    expect(p.text).toBe("");
  });
});

describe("markdownToTelegramHtml and splitTelegramHtml", () => {
  it("escapes HTML, allows only https links, formats headings/lists/code/tables", () => {
    const md = [
      "## Title <script>alert(1)</script>",
      "**Bold** and *italic* with `code_val`",
      "- item one",
      "[Safe](https://aiesec.or.id) and [Bad](javascript:alert(1)) and [Http](http://example.com)",
      "| Color | HEX |",
      "| --- | --- |",
      "| Royal | #0A369D |",
      "```",
      "<b>raw</b>",
      "```",
    ].join("\n");

    const html = markdownToTelegramHtml(md);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("<b>Bold</b>");
    expect(html).toContain("<i>italic</i>");
    expect(html).toContain("<code>code_val</code>");
    expect(html).toContain("- item one");
    expect(html).toContain('<a href="https://aiesec.or.id/">Safe</a>');
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="http://');
    expect(html).toContain("Color | HEX");
    expect(html).toContain("<pre>&lt;b&gt;raw&lt;/b&gt;</pre>");
  });

  it("splits long HTML cleanly at <= 3800 chars without breaking tags", () => {
    const long = `<b>${"Line of text with details.\n".repeat(300)}</b>`;
    const parts = splitTelegramHtml(long, 3800);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(3800);
      expect(part).toContain("<b>");
      expect(part).toContain("</b>");
    }
  });

  it("formats widgetFallbackText and skips action widgets", () => {
    const out = widgetFallbackText(
      [
        { type: "AGENT_ACTION_WIDGET", payload: { title: "Skip me" } },
        { type: "COLOR_SWATCH_WIDGET", payload: { colors: [{ name: "AIESEC Blue", hex: "#037EF3" }] } },
        { type: "LOGO_RULES_WIDGET", payload: {} },
      ],
      "https://minerva.example.com"
    );
    expect(out).not.toContain("Skip me");
    expect(out).toContain("AIESEC Blue <code>#037EF3</code>");
    expect(out).toContain("https://minerva.example.com");
  });
});

describe("Webhook deduplication and auth", () => {
  it("rejects bad secret with 401 and handles duplicate update_id only once", async () => {
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(null);

    const { POST } = await import("../app/api/telegram/webhook/route");
    const badRes = await POST(
      new Request("https://minerva.example.com/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-telegram-bot-api-secret-token": "wrong" },
        body: JSON.stringify({ update_id: 900, message: { chat: { id: 1, type: "private" }, text: "hi" } }),
      })
    );
    expect(badRes.status).toBe(401);

    const makeReq = () =>
      new Request("https://minerva.example.com/api/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": TG_CFG.webhookSecret,
        },
        body: JSON.stringify({
          update_id: 901,
          message: { chat: { id: 1, type: "private" }, text: "hi" },
        }),
      });

    const first = await POST(makeReq());
    const second = await POST(makeReq());
    expect(first.status).toBe(200);
    expect((await second.json()).duplicate).toBe(true);
    expect(tg.calls.filter((c) => c.method === "sendMessage")).toHaveLength(1);
    expect(mockRunAgent).not.toHaveBeenCalled();
  });
});

describe("handleTelegramChatMessage", () => {
  it("sends help to unlinked users without calling LLM", async () => {
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(null);

    const { handleTelegramChatMessage } = await import("../lib/telegram-chat");
    const res = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 999, type: "private" }, text: "Apa warna AIESEC?" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG }
    );
    expect(res.linked).toBe(false);
    expect(mockRunAgent).not.toHaveBeenCalled();
    expect(tg.calls[0].body.text).toContain("Connect Telegram");
  });

  it("answers linked member with history + replyToText, logs anonymously, adds feedback buttons, and handles /new & TTL", async () => {
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(LINKED_MEMBER);
    mockRunAgent.mockResolvedValue({
      reply: "**AIESEC Blue** is `#037EF3`.",
      widgets: [],
      steps: [{ tool: "search_guidelines" }],
      tokens: 120,
    });

    const { handleTelegramChatMessage } = await import("../lib/telegram-chat");
    const store = createMemoryTelegramChatStore();
    const now = Date.now();

    const r1 = await handleTelegramChatMessage(
      parseTelegramUpdate({
        message: {
          chat: { id: 777, type: "private" },
          text: "What is AIESEC blue?",
          reply_to_message: { from: { is_bot: true }, text: "Earlier bot tip" },
        },
      }),
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore: store, authCfg: AUTH_CFG, now }
    );

    expect(r1.chat).toBe(true);
    expect(mockRunAgent).toHaveBeenCalledTimes(1);
    expect(mockRunAgent.mock.calls[0][0].history).toEqual([
      { role: "assistant", content: "Earlier bot tip" },
    ]);
    expect(mockCaptureCorrection).toHaveBeenCalledTimes(1);

    const logArg = mockLogChat.mock.calls[0][0];
    expect(logArg.source).toBe("telegram");
    expect(logArg.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(r1.logId).toBe(logArg.id);
    expect(JSON.stringify(logArg)).not.toContain("777");
    expect(JSON.stringify(logArg)).not.toContain(LINKED_MEMBER.email);

    expect(mockRunAgent.mock.calls[0][0].config.maxOutputTokens).toBe(900);

    const typingIdx = tg.calls.findIndex((c) => c.method === "sendChatAction");
    const sendIdx = tg.calls.findIndex((c) => c.method === "sendMessage");
    expect(typingIdx).toBe(0);
    expect(sendIdx).toBeGreaterThan(typingIdx);

    const sendCall = tg.calls[sendIdx];
    expect(sendCall.body.text).toContain("<b>AIESEC Blue</b>");
    expect(sendCall.body.reply_markup.inline_keyboard[0]).toEqual([
      { text: "Helpful", callback_data: `fb:${logArg.id}:1` },
      { text: "Not helpful", callback_data: `fb:${logArg.id}:-1` },
    ]);

    // After 31 minutes, memory expires.
    const expired = await store.getConversation(chatKey(777, SECRET), now + 31 * 60_000);
    expect(expired.messages).toEqual([]);

    // /new clears conversation immediately.
    await store.saveConversation(chatKey(777, SECRET), {
      messages: [{ role: "user", content: "old" }],
      recentLogIds: [],
    }, now);
    await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "/new" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore: store, authCfg: AUTH_CFG, now }
    );
    expect((await store.getConversation(chatKey(777, SECRET), now)).messages).toEqual([]);

    // Bare /start (e.g. after Delete/Clear chat) also resets conversation without calling LLM.
    await store.saveConversation(chatKey(777, SECRET), {
      messages: [{ role: "user", content: "old before start" }],
      recentLogIds: [],
    }, now);
    mockRunAgent.mockClear();
    const startRes = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "/start" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore: store, authCfg: AUTH_CFG, now }
    );
    expect(startRes.command).toBe("new");
    expect((await store.getConversation(chatKey(777, SECRET), now)).messages).toEqual([]);
    expect(mockRunAgent).not.toHaveBeenCalled();
  });

  it("enforces daily limit before calling LLM and skips photos without downloading", async () => {
    vi.stubEnv("TELEGRAM_CHAT_DAILY_LIMIT", "1");
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(LINKED_MEMBER);
    mockRunAgent.mockResolvedValue({ reply: "Answer", widgets: [], steps: [], tokens: 10 });

    const { handleTelegramChatMessage } = await import("../lib/telegram-chat");
    const now = Date.now();

    await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "First" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    const second = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "Second" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(second.limited).toBe(true);
    expect(mockRunAgent).toHaveBeenCalledTimes(1);

    const media = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, photo: [{ file_id: "p1" }] } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(media.mediaSkipped).toBe(true);
    expect(tg.calls.some((c) => c.method === "getFile")).toBe(false);
  });

  it("returns safe fallback reply when runAgent throws", async () => {
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(LINKED_MEMBER);
    mockRunAgent.mockRejectedValue(new Error("boom stack detail"));

    const { handleTelegramChatMessage } = await import("../lib/telegram-chat");
    const res = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "What is GV?" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG }
    );
    expect(res.isFallback).toBe(true);
    const sendCall = tg.calls.find((c) => c.method === "sendMessage");
    expect(sendCall.body.text).not.toContain("boom stack detail");
  });

  it("respects TELEGRAM_MAX_OUTPUT_TOKENS cap clamped to AGENT_MAX_OUTPUT_TOKENS and clears typing timer on rate limit", async () => {
    vi.stubEnv("TELEGRAM_MAX_OUTPUT_TOKENS", "650");
    vi.stubEnv("AGENT_MAX_OUTPUT_TOKENS", "1500");
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    mockCtaStore.findNewieByChat.mockResolvedValue(LINKED_MEMBER);
    mockRunAgent.mockResolvedValue({ reply: "Short reply", widgets: [], steps: [], tokens: 20 });

    const { handleTelegramChatMessage } = await import("../lib/telegram-chat");
    const now = Date.now();
    await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "Hi" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(mockRunAgent.mock.calls[0][0].config.maxOutputTokens).toBe(650);

    vi.stubEnv("TELEGRAM_MAX_OUTPUT_TOKENS", "2000");
    vi.stubEnv("AGENT_MAX_OUTPUT_TOKENS", "800");
    await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "Hi again" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(mockRunAgent.mock.calls[1][0].config.maxOutputTokens).toBe(800);

    // Log failure does not block Telegram reply and clears saved logId.
    mockLogChat.mockRejectedValueOnce(new Error("supabase timeout"));
    const res = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "Log fail test" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(res.chat).toBe(true);
    expect(res.logId).toBeNull();

    // Early typing indicator fires and interval is cleared when daily limit blocks.
    vi.stubEnv("TELEGRAM_CHAT_DAILY_LIMIT", "1");
    const clearSpy = vi.spyOn(globalThis, "clearInterval");
    tg.calls.length = 0;
    const limited = await handleTelegramChatMessage(
      parseTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: "Blocked" } }),
      { tg: TG_CFG, ctaStore: mockCtaStore, authCfg: AUTH_CFG, now }
    );
    expect(limited.limited).toBe(true);
    expect(tg.calls[0].method).toBe("sendChatAction");
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});

describe("handleTelegramCallback (actions and feedback)", () => {
  it("runs Confirm once, creates Undo button, refuses replay and cross-chat presses, handles Cancel and feedback ownership", async () => {
    const tg = makeTelegramFetchMock();
    vi.stubGlobal("fetch", tg.fn);
    const assignmentId = "33333333-3333-4333-8333-333333333333";
    mockCtaStore.findNewieByChat.mockImplementation(async (chatId) =>
      chatId === 777 ? LINKED_MEMBER : { ...LINKED_MEMBER, id: "44444444-4444-4444-8444-444444444444", email: "other@aiesec.or.id", telegram_chat_id: chatId }
    );
    mockCtaStore.listAssignmentsForNewie.mockResolvedValue([
      {
        id: assignmentId,
        newie_id: LINKED_MEMBER.id,
        status: "open",
        cta_id: "55555555-5555-4555-8555-555555555555",
        cta: { title: "IG Carousel", drive_folder_id: null },
      },
    ]);
    mockCtaStore.setAssignmentStatus.mockResolvedValue({ id: assignmentId, status: "done" });

    const { token } = createActionToken(AUTH_CFG, {
      actorEmail: LINKED_MEMBER.email,
      actionType: "toggle_my_cta",
      payload: { assignmentId, status: "done", title: "IG Carousel" },
    });

    const chatStore = createMemoryTelegramChatStore();
    const key = chatKey(777, SECRET);
    const id = "actionrow12345678";
    const cancelId = "cancelrow12345678";
    await chatStore.createPendingAction({
      id,
      chatKey: key,
      token,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    await chatStore.createPendingAction({
      id: cancelId,
      chatKey: key,
      token,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    await chatStore.saveConversation(key, {
      messages: [],
      recentLogIds: ["11111111-1111-4111-8111-111111111111"],
    });

    const { handleTelegramCallback } = await import("../lib/telegram-chat");

    // Cross-chat attempt refused.
    const cross = await handleTelegramCallback(
      { kind: "callback", chatId: 888, messageId: 1, callbackId: "c1", data: `ok:${id}` },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(cross.ok).toBe(false);
    expect(mockCtaStore.setAssignmentStatus).not.toHaveBeenCalled();

    // Legit Confirm succeeds once and exposes Undo button.
    const okRes = await handleTelegramCallback(
      { kind: "callback", chatId: 777, messageId: 1, callbackId: "c2", data: `ok:${id}` },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(okRes.ok).toBe(true);
    const edit = tg.calls.find((c) => c.method === "editMessageText");
    expect(edit.body.text).toContain("marked as done");
    expect(edit.body.reply_markup.inline_keyboard[0][0].text).toBe("Undo");

    // Double press refused.
    const replay = await handleTelegramCallback(
      { kind: "callback", chatId: 777, messageId: 1, callbackId: "c3", data: `ok:${id}` },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(replay.ok).toBe(false);

    // Cancel removes pending row.
    const cancelRes = await handleTelegramCallback(
      { kind: "callback", chatId: 777, messageId: 2, callbackId: "c4", data: `no:${cancelId}` },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(cancelRes.cancelled).toBe(true);

    // Feedback accepted only for logId owned by this chat.
    const fbOk = await handleTelegramCallback(
      { kind: "callback", chatId: 777, messageId: 3, callbackId: "c5", data: "fb:11111111-1111-4111-8111-111111111111:1" },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(fbOk.ok).toBe(true);
    expect(mockSaveFeedback).toHaveBeenCalledTimes(1);

    const fbBad = await handleTelegramCallback(
      { kind: "callback", chatId: 777, messageId: 3, callbackId: "c6", data: "fb:99999999-9999-4999-8999-999999999999:-1" },
      { tg: TG_CFG, ctaStore: mockCtaStore, chatStore, authCfg: AUTH_CFG }
    );
    expect(fbBad.ok).toBe(false);
    expect(mockSaveFeedback).toHaveBeenCalledTimes(1);
  });
});
