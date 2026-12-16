import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { buildLogEntry } from "../lib/store";
import { createPostgrest } from "../lib/store/postgrest";
import { createSupabaseStore } from "../lib/store/supabase";
import { notifyNewie } from "../lib/notify";
import { buildApprovalMessage, sanitizeApprovalParams, normalizeWaNumber, buildWaUrl } from "../lib/approval-request";
import { signServiceAccountJwt, browseDrive, clearDriveTokenCache } from "../lib/drive";
import { signToken, verifyToken, startLogin, finishLogin, readSession, getAuthConfig, createSession } from "../lib/admin-auth";
import { computeStats, toCsv } from "../lib/admin-stats";
import { buildWidgetPayload } from "../lib/chat-engine";
import { runTool } from "../lib/agent/tools";

const AUTH_ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "cid",
  GOOGLE_OAUTH_CLIENT_SECRET: "csecret",
  ADMIN_EMAILS: "Admin@Example.com, second@example.com",
  ADMIN_SESSION_SECRET: "s".repeat(40),
  APP_URL: "http://localhost:3000",
};
const UUID = "123e4567-e89b-42d3-a456-426614174000";
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status });

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------- store ----------------
describe("chat log store", () => {
  it("builds log rows with only the allowed fields, clipped", () => {
    const row = buildLogEntry({
      question: "q".repeat(2000),
      answer: "a",
      source: "Minerva Agent (Live)",
      steps: [{ tool: "search_guidelines" }, { tool: "search_guidelines" }, { tool: "lint_copy" }],
      latencyMs: 1234.6,
      hadImage: true,
      ip: "1.2.3.4",
      history: ["secret"],
    });
    expect(row.question.length).toBe(1000);
    expect(row.tools).toEqual(["search_guidelines", "lint_copy"]);
    expect(row.latency_ms).toBe(1235);
    expect(row).not.toHaveProperty("ip");
    expect(row).not.toHaveProperty("history");
  });

  it("talks to PostgREST with the service key and upserts feedback", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json([{ id: UUID }], 201))
      .mockResolvedValueOnce(new Response("", { status: 201 }))
      .mockResolvedValueOnce(json([{ id: UUID, question: "q", feedback: [{ rating: -1, comment: "kurang" }] }]));
    vi.stubGlobal("fetch", fetchMock);
    const store = createSupabaseStore({ url: "https://x.supabase.co/", serviceKey: "svc" });

    expect(await store.logChat({ question: "q", answer: "a" })).toBe(UUID);
    const [url1, init1] = fetchMock.mock.calls[0];
    expect(url1).toBe("https://x.supabase.co/rest/v1/chat_logs?select=id");
    expect(init1.headers.Authorization).toBe("Bearer svc");
    expect(init1.headers.Prefer).toBe("return=representation");

    await store.saveFeedback({ logId: UUID, rating: -1, comment: "kurang" });
    expect(fetchMock.mock.calls[1][0]).toContain("feedback?on_conflict=log_id");
    expect(fetchMock.mock.calls[1][1].headers.Prefer).toContain("merge-duplicates");

    const logs = await store.listLogs({ sinceIso: "2030-01-01T00:00:00Z" });
    expect(logs[0].feedback).toEqual({ rating: -1, comment: "kurang" });
    expect(fetchMock.mock.calls[2][0]).toContain("created_at=gte.2030-01-01");
  });

  it("throws on Supabase errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("denied", { status: 401 })));
    await expect(createSupabaseStore({ url: "https://x", serviceKey: "k" }).logChat({})).rejects.toThrow(/401/);
  });
});

// ---------------- route logging + feedback API ----------------
async function loadModules(env = {}, mockStore = null) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER|SUPABASE_|PIC_WHATSAPP|GOOGLE_|ADMIN_|APP_URL)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  if (mockStore) {
    vi.doMock("../lib/store", async (importOriginal) => {
      const actual = await importOriginal();
      return {
        ...actual,
        getStore: () => mockStore,
        safeLogChat: async (entry, store = mockStore) => {
          try {
            return await store.logChat(entry);
          } catch {
            return null;
          }
        },
      };
    });
  } else {
    vi.doUnmock("../lib/store");
  }
  const storeMod = await import("../lib/store");
  return { storeMod };
}
const memoryStore = (opts = {}) => {
  const s = {
    name: "memory",
    logs: [],
    feedback: [],
    async logChat(e) {
      if (opts.failLog) throw new Error("db down");
      s.logs.push(e);
      return UUID;
    },
    async saveFeedback(f) {
      s.feedback.push(f);
      return true;
    },
    async listLogs() {
      return opts.logs || [];
    },
  };
  return s;
};
let ipN = 0;
const req = (url, { method = "POST", body, headers = {} } = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", "x-forwarded-for": "10.40.0." + ++ipN, ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const parseSse = (text) =>
  text.split("\n\n").filter((b) => b.trim()).map((b) => ({ event: b.match(/^event: (.*)$/m)?.[1], data: JSON.parse(b.match(/^data: (.*)$/m)[1]) }));

describe("chat route logging", () => {
  it("logs the answer after sending it and announces the log id", async () => {
    const mem = memoryStore();
    const { storeMod } = await loadModules({}, mem);
    expect(Object.keys(storeMod)).not.toContain("setStoreForTests");
    const { POST } = await import("../app/api/chat/route.js");
    const ev = parseSse(await (await POST(req("/api/chat", { body: { message: "warna hex?", stream: true } }))).text());
    const kinds = ev.map((e) => e.event);
    expect(kinds.indexOf("logged")).toBeGreaterThan(kinds.indexOf("done"));
    expect(ev.find((e) => e.event === "logged").data.logId).toBe(UUID);
    expect(mem.logs[0]).toMatchObject({ question: "warna hex?", is_fallback: true });

    const data = await (await POST(req("/api/chat", { body: { message: "logo?" } }))).json();
    expect(data.logId).toBe(UUID);
  });

  it("still answers when logging fails", async () => {
    await loadModules({}, memoryStore({ failLog: true }));
    const { POST } = await import("../app/api/chat/route.js");
    const ev = parseSse(await (await POST(req("/api/chat", { body: { message: "warna?", stream: true } }))).text());
    expect(ev.find((e) => e.event === "done").data.reply).toBeTruthy();
    expect(ev.some((e) => e.event === "logged")).toBe(false);
  });
});

describe("feedback API", () => {
  it("validates input and saves feedback", async () => {
    const mem = memoryStore();
    await loadModules({}, mem);
    const { POST } = await import("../app/api/feedback/route.js");
    expect((await POST(req("/api/feedback", { body: { logId: "nope", rating: 1 } }))).status).toBe(400);
    expect((await POST(req("/api/feedback", { body: { logId: UUID, rating: 0 } }))).status).toBe(400);
    expect((await POST(req("/api/feedback", { body: { logId: UUID, rating: 1, comment: 5 } }))).status).toBe(400);
    expect((await POST(req("/api/feedback", { body: "{bad" }))).status).toBe(400);
    expect((await POST(req("/api/feedback", { body: { logId: UUID, rating: 1, comment: "x".repeat(3000) } }))).status).toBe(413);
    const ok = await POST(req("/api/feedback", { body: { logId: UUID, rating: -1, comment: "  kurang lengkap  " } }));
    expect(await ok.json()).toEqual({ ok: true });
    expect(mem.feedback[0]).toEqual({ logId: UUID, rating: -1, comment: "kurang lengkap" });
  });

  it("reports disabled when Supabase is not configured", async () => {
    await loadModules({});
    const { POST } = await import("../app/api/feedback/route.js");
    expect(await (await POST(req("/api/feedback", { body: { logId: UUID, rating: 1 } }))).json()).toEqual({ ok: false, disabled: true });
  });
});

// ---------------- WhatsApp approval ----------------
describe("approval request", () => {
  it("fills the template and only accepts https asset links", () => {
    const m = buildApprovalMessage({ title: "OR GV", product: "GV", channel: "instagram_feed", pic: "lcvp", schedule: "Senin 19:00", assetLink: "https://drive.google.com/x" });
    expect(m).toContain("Hello LCVP Brand & Marketing!");
    expect(m).toContain("Scheduled Publish: Senin 19:00");
    expect(m).toContain("https://drive.google.com/x");
    const bad = buildApprovalMessage({ title: "t", product: "GV", channel: "x", assetLink: "javascript:alert(1)" });
    expect(bad).toContain("[Google Drive / Figma Link]");
  });

  it("validates widget params and numbers", () => {
    expect(sanitizeApprovalParams({ message: "" })).toBeNull();
    expect(sanitizeApprovalParams({ message: "hi", pic: "ceo" })).toEqual({ message: "hi", pic: "tl" });
    expect(normalizeWaNumber("+62 812-3456-7890")).toBe("6281234567890");
    expect(normalizeWaNumber("123")).toBeNull();
    expect(buildWaUrl({ number: null, text: "a b" })).toBe("https://wa.me/?text=a%20b");
  });

  it("tool shows the widget without the PIC number", async () => {
    const ctx = { uncacheable: false, setWidget(t, p) { this.widget = [t, p]; }, addSources() {} };
    process.env.PIC_WHATSAPP_TL = "6281234567890";
    const r = await runTool("prepare_approval_request", { title: "OR", product: "GTa", channel: "instagram_story" }, ctx);
    delete process.env.PIC_WHATSAPP_TL;
    expect(r.prepared).toBe(true);
    expect(r.missing).toContain("[Publish Date & Time]");
    const w = buildWidgetPayload(...ctx.widget);
    expect(w.type).toBe("APPROVAL_SEND_WIDGET");
    expect(JSON.stringify(w)).not.toContain("6281234567890");
    expect(ctx.uncacheable).toBe(true);
  });

  it("/api/wa redirects to WhatsApp and validates input", async () => {
    await loadModules({ PIC_WHATSAPP_TL: "+62 812 3456 7890" });
    const { GET } = await import("../app/api/wa/route.js");
    const ok = await GET(req("/api/wa?to=tl&text=Halo%20Kak", { method: "GET" }));
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe("https://wa.me/6281234567890?text=Halo%20Kak");
    const picker = await GET(req("/api/wa?to=lcvp&text=Halo", { method: "GET" }));
    expect(picker.headers.get("location")).toBe("https://wa.me/?text=Halo");
    expect((await GET(req("/api/wa?to=ceo&text=x", { method: "GET" }))).status).toBe(400);
    expect((await GET(req("/api/wa?to=tl&text=" + "x".repeat(1600), { method: "GET" }))).status).toBe(400);
  });
});

// ---------------- Drive ----------------
describe("drive", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const cfg = { email: "sa@proj.iam.gserviceaccount.com", privateKey: pem, folderId: "ROOT" };

  it("signs a valid RS256 service-account JWT", () => {
    const jwt = signServiceAccountJwt(cfg, 1000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(c, "base64url"))).toMatchObject({ iss: cfg.email, scope: expect.stringContaining("drive.readonly"), exp: 4600 });
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, sig, "base64url")).toBe(true);
  });

  it("lists a folder by partial name", async () => {
    clearDriveTokenCache();
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes("oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
      const q = new URL(u).searchParams.get("q");
      if (q.startsWith("'ROOT'")) {
        return json({ files: [{ id: "F1", name: "10. Just Real Campaign", mimeType: "application/vnd.google-apps.folder" }] });
      }
      return json({ files: [{ id: "x", name: "Poster A.png", mimeType: "image/png", modifiedTime: "2026-11-10T01:00:00Z", webViewLink: "https://drive.google.com/file/x" }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await browseDrive(cfg, { folder: "just real" });
    expect(r.folder.name).toBe("10. Just Real Campaign");
    expect(r.items[0]).toEqual({ name: "Poster A.png", type: "png", modified: "2026-11-10", link: "https://drive.google.com/file/x" });
    const filesCall = fetchMock.mock.calls.find(([u]) => String(u).includes("drive/v3/files"));
    expect(filesCall[1].headers.Authorization).toBe("Bearer tok");
    expect((await browseDrive(cfg, { folder: "nope" })).error).toMatch(/not found/);
  });

  it("tool reports when Drive is not connected", async () => {
    const r = await runTool("list_drive_folder", {}, { addSources() {} });
    expect(r.error).toMatch(/not connected/);
  });
});

// ---------------- admin auth ----------------
describe("admin auth", () => {
  const cfg = getAuthConfig(AUTH_ENV);

  it("needs every setting and a long secret", () => {
    expect(cfg.adminEmails.has("admin@example.com")).toBe(true);
    expect(getAuthConfig({ ...AUTH_ENV, ADMIN_SESSION_SECRET: "short" })).toBeNull();
    expect(getAuthConfig({ ...AUTH_ENV, ADMIN_EMAILS: "" })).toBeNull();
  });

  it("rejects tampered and expired tokens", () => {
    const t = signToken({ email: "admin@example.com", exp: 2000 }, cfg.sessionSecret);
    expect(verifyToken(t, cfg.sessionSecret, 1000)).toMatchObject({ email: "admin@example.com" });
    expect(verifyToken(t, cfg.sessionSecret, 3000)).toBeNull();
    const [v, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ email: "evil@x.com", exp: 9e9 })).toString("base64url");
    expect(verifyToken(`${forged}.${sig}`, cfg.sessionSecret, 1000)).toBeNull();
    expect(verifyToken(`${v}.${sig}x`, cfg.sessionSecret, 1000)).toBeNull();
    expect(verifyToken(t, "other-secret".repeat(4), 1000)).toBeNull();
  });

  it("revokes a session when the email leaves the allowlist", () => {
    const token = createSession(cfg, "second@example.com");
    expect(readSession(cfg, token)).toEqual({ email: "second@example.com" });
    const smaller = getAuthConfig({ ...AUTH_ENV, ADMIN_EMAILS: "admin@example.com" });
    expect(readSession(smaller, token)).toBeNull();
  });

  it("uses PKCE S256 and a state bound to a signed cookie", () => {
    const { url, oauthCookie } = startLogin(cfg);
    const u = new URL(url);
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/callback");
    const pending = verifyToken(oauthCookie, cfg.sessionSecret);
    expect(pending.state).toBe(u.searchParams.get("state"));
    expect(pending.verifier).toBeTruthy();
  });

  it("finishLogin checks state, verified email and the allowlist", async () => {
    const { url, oauthCookie } = startLogin(cfg);
    const state = new URL(url).searchParams.get("state");
    expect((await finishLogin(cfg, { code: "c", state: "wrong", oauthCookie })).error).toBe("invalid_state");

    const google = (info) =>
      vi.fn(async (u, init) => {
        if (String(u).includes("/token")) {
          expect(String(init.body)).toContain("code_verifier=");
          return json({ access_token: "at" });
        }
        return json(info);
      });
    vi.stubGlobal("fetch", google({ email: "stranger@example.com", email_verified: true }));
    expect((await finishLogin(cfg, { code: "c", state, oauthCookie })).error).toBe("not_allowed");
    vi.stubGlobal("fetch", google({ email: "admin@example.com", email_verified: false }));
    expect((await finishLogin(cfg, { code: "c", state, oauthCookie })).error).toBe("unverified_email");
    vi.stubGlobal("fetch", google({ email: "ADMIN@example.com", email_verified: true }));
    expect(await finishLogin(cfg, { code: "c", state, oauthCookie })).toEqual({ email: "admin@example.com", next: "/admin" });
  });
});

describe("admin routes", () => {
  it("login is unavailable until configured, then redirects to Google", async () => {
    await loadModules({});
    let { GET } = await import("../app/api/auth/login/route.js");
    expect((await GET(req("/api/auth/login", { method: "GET" }))).status).toBe(503);
    await loadModules(AUTH_ENV);
    ({ GET } = await import("../app/api/auth/login/route.js"));
    const res = await GET(req("/api/auth/login", { method: "GET" }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^https:\/\/accounts\.google\.com\//);
    expect(res.headers.get("set-cookie")).toMatch(/minerva_oauth=.*HttpOnly/i);
  });

  it("export requires an admin session", async () => {
    await loadModules(AUTH_ENV, memoryStore({ logs: [{ created_at: "2030-01-01T00:00:00Z", question: "=HYPERLINK(1)", answer: "a", feedback: null }] }));
    const { GET } = await import("../app/api/admin/export/route.js");
    expect((await GET(req("/api/admin/export", { method: "GET" }))).status).toBe(401);
    const cookie = `minerva_admin=${createSession(getAuthConfig(AUTH_ENV), "admin@example.com")}`;
    const res = await GET(req("/api/admin/export", { method: "GET", headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(`"'=HYPERLINK(1)"`);
  });
});

// ---------------- stats ----------------
describe("admin stats", () => {
  it("computes rates, per-day counts and top questions", () => {
    const now = new Date("2030-01-10T12:00:00Z").getTime();
    const logs = [
      { id: 1, created_at: "2030-01-10T08:00:00Z", question: "Warna resmi?", is_fallback: false, latency_ms: 3000, tools: ["search_guidelines"], feedback: { rating: 1 } },
      { id: 2, created_at: "2030-01-10T09:00:00Z", question: "warna  resmi?", is_fallback: true, latency_ms: 1000, tools: [], feedback: { rating: -1, comment: "x" } },
      { id: 3, created_at: "2030-01-09T09:00:00Z", question: "Logo?", is_fallback: false, latency_ms: 5000, tools: ["search_guidelines", "show_widget"], feedback: null, had_image: true },
    ];
    const s = computeStats(logs, { now, days: 3 });
    expect(s.total).toBe(3);
    expect(s.fallbackRate).toBeCloseTo(1 / 3);
    expect(s.feedbackRate).toBeCloseTo(2 / 3);
    expect([s.up, s.down]).toEqual([1, 1]);
    expect(s.perDay.map((d) => d.count)).toEqual([0, 1, 2]);
    expect(s.topQuestions[0]).toMatchObject({ count: 2, down: 1 });
    expect(s.medianLatencyMs).toBe(3000);
    expect(s.imageReviews).toBe(1);
    expect(s.toolUsage[0]).toEqual(["search_guidelines", 2]);
  });

  it("buckets daily logs by WIB calendar day and tracks sourceBreakdown + widgetUsage", () => {
    // 2030-01-10T12:00:00Z is 19:00 WIB on 2030-01-10.
    // 2030-01-09T18:30:00Z is 01:30 WIB on 2030-01-10 -> should count toward 2030-01-10, not 2030-01-09!
    const now = new Date("2030-01-10T12:00:00Z").getTime();
    const logs = [
      { id: 1, created_at: "2030-01-09T18:30:00Z", question: "Late night WIB?", source: "answer-cache", widget: "checklist", is_fallback: false, latency_ms: 200, feedback: { rating: 1, comment: "Cepat!" } },
      { id: 2, created_at: "2030-01-10T05:00:00Z", question: "Agent fail?", source: "fallback", is_fallback: true, latency_ms: 4000, feedback: null },
    ];
    const s = computeStats(logs, { now, days: 2 });
    expect(s.perDay).toEqual([
      { day: "2030-01-09", count: 0 },
      { day: "2030-01-10", count: 2 },
    ]);
    expect(s.sourceBreakdown).toEqual({ agent: 0, cache: 1, fallback: 1 });
    expect(s.widgetUsage).toEqual([["checklist", 1]]);
    expect(s.upvoted).toHaveLength(1);
    expect(s.p95LatencyMs).toBe(4000);
  });

  it("CSV neutralizes formulas and escapes quotes", () => {
    const csv = toCsv([{ question: '=cmd|"x"', answer: "+1", tools: ["a", "b"], feedback: { rating: -1, comment: "@SUM" } }]);
    const row = csv.split("\r\n")[1];
    expect(row).toContain(`"'=cmd|""x"""`);
    expect(row).toContain(`"'+1"`);
    expect(row).toContain(`"a|b"`);
    expect(row).toContain(`"'@SUM"`);
  });
});

describe("supabase URL handling", () => {
  it("accepts the project URL with a trailing /rest/v1 and sends new-style keys only as apikey", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ id: "123e4567-e89b-42d3-a456-426614174000" }]), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const store = createSupabaseStore({ url: " https://abc.supabase.co/rest/v1/ ", serviceKey: " sb_secret_xyz " });
    await store.logChat({ question: "q", answer: "a" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://abc.supabase.co/rest/v1/chat_logs?select=id");
    expect(init.headers.apikey).toBe("sb_secret_xyz");
    expect(init.headers.Authorization).toBeUndefined();
  });
});

describe("createPostgrest error and timeout contracts", () => {
  it("parses JSON error code on PostgREST failures and survives non-JSON 502 HTML", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "23505", message: "dup" }), { status: 409 }))
      .mockResolvedValueOnce(new Response("<html>Bad Gateway</html>", { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const call = createPostgrest({ url: "https://x.supabase.co", serviceKey: "jwt-legacy" });
    await expect(call("newies", { method: "POST", body: {} })).rejects.toMatchObject({ status: 409, code: "23505" });
    await expect(call("newies")).rejects.toMatchObject({ status: 502 });
    expect(await call("newies?id=eq.1", { method: "DELETE" })).toBeNull();
  });

  it("aborts and rejects when Supabase exceeds timeoutMs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))))
    );
    const call = createPostgrest({ url: "https://x.supabase.co", serviceKey: "sb_sec", timeoutMs: 15 });
    await expect(call("chat_logs")).rejects.toThrow("aborted");
  });
});

describe("notifyNewie", () => {
  const tgEnv = { TELEGRAM_BOT_TOKEN: "123:tok", TELEGRAM_BOT_USERNAME: "Bot" };

  it("reports no_channel, not_connected, telegram_error, and success states cleanly", async () => {
    expect(await notifyNewie({ telegram_chat_id: 1 }, "hi", {})).toEqual({ sent: false, reason: "no_channel" });
    expect(await notifyNewie({ telegram_chat_id: null }, "hi", tgEnv)).toEqual({ sent: false, reason: "not_connected" });

    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("network")));
    expect(await notifyNewie({ telegram_chat_id: 99 }, "hi", tgEnv)).toEqual({ sent: false, reason: "telegram_error" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }))));
    expect(await notifyNewie({ telegram_chat_id: 99 }, "hi", tgEnv)).toEqual({ sent: true, channel: "telegram" });
  });

  it("sends Gmail REST API emails and dispatches per channel (gmail, telegram, both)", async () => {
    const { sendGmailMessage, buildRawEmail, clearGmailTokenCache } = await import("../lib/gmail");
    clearGmailTokenCache();

    const gmailEnv = {
      GOOGLE_OAUTH_CLIENT_ID: "cid",
      GOOGLE_OAUTH_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    };

    const calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => {
        calls.push({ url: String(url), body: init?.body });
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "acc123", expires_in: 3600 }));
        }
        if (String(url).includes("api.telegram.org")) {
          return new Response(JSON.stringify({ ok: true, result: {} }));
        }
        return new Response(JSON.stringify({ id: "msg-1" }));
      })
    );

    const gmailOnly = await notifyNewie(
      { email: "probie@gmail.com", telegram_chat_id: 99 },
      { html: "<b>tg</b>", emailSubject: "CTA Baru", emailHtml: "<p>halo</p>", channel: "gmail" },
      { ...tgEnv, ...gmailEnv }
    );
    expect(gmailOnly).toEqual({ sent: true, channel: "gmail" });
    expect(calls.some((c) => c.url.includes("api.telegram.org"))).toBe(false);
    expect(calls.some((c) => c.url.includes("gmail.googleapis.com/gmail/v1/users/me/messages/send"))).toBe(true);

    calls.length = 0;
    const both = await notifyNewie(
      { email: "probie@gmail.com", telegram_chat_id: 99 },
      { html: "<b>tg</b>", emailSubject: "CTA Baru", emailHtml: "<p>halo</p>", channel: "both" },
      { ...tgEnv, ...gmailEnv }
    );
    expect(both).toEqual({ sent: true, channel: "telegram+gmail", channels: ["telegram", "gmail"] });
    expect(calls.some((c) => c.url.includes("api.telegram.org"))).toBe(true);
    expect(calls.some((c) => c.url.includes("gmail.googleapis.com/gmail/v1/users/me/messages/send"))).toBe(true);

    calls.length = 0;
    const tgOnly = await notifyNewie(
      { email: "probie@gmail.com", telegram_chat_id: 99 },
      { html: "<b>tg</b>", emailSubject: "CTA Baru", emailHtml: "<p>halo</p>", channel: "telegram" },
      { ...tgEnv, ...gmailEnv }
    );
    expect(tgOnly).toEqual({ sent: true, channel: "telegram" });
    expect(calls.some((c) => c.url.includes("gmail.googleapis.com"))).toBe(false);

    const raw = buildRawEmail({ fromEmail: "minerva@aiesec.or.id", to: "a@b.com", subject: "Subj", html: "<b>Body</b>" });
    expect(Buffer.from(raw, "base64url").toString("utf8")).toContain("To: a@b.com");
    expect(typeof sendGmailMessage).toBe("function");
  });
});
