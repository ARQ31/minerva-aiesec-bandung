import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getAuthConfig, createSession } from "../lib/admin-auth";
import { historyForRequest } from "../lib/conversation-store";
import { buildWidgetPayload } from "../lib/chat-engine";

const UUIDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "cid",
  GOOGLE_OAUTH_CLIENT_SECRET: "csec",
  ADMIN_SESSION_SECRET: "s".repeat(40),
  ADMIN_EMAILS: "admin@x.com",
  MENTOR_EMAILS: "mentor@x.com",
  APP_URL: "https://minerva.test",
  TELEGRAM_BOT_TOKEN: "123:tok",
  TELEGRAM_BOT_USERNAME: "MinervaBot",
  AGENT_LLM_BASE_URL: "http://llm.test/v1",
  AGENT_LLM_API_KEY: "k",
  AGENT_PRESEARCH: "0",
};

const SAVED_ENV = { ...process.env };
const wibFuture = (days = 3) =>
  new Date(Date.now() + days * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);

function memoryCtaStore() {
  const db = { newies: [], ctas: [], assignments: [] };
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const view = (a) => ({
    ...a,
    cta: db.ctas.find((c) => c.id === a.cta_id),
    newie: db.newies.find((x) => x.id === a.newie_id),
  });
  return {
    db,
    async listNewies() {
      return db.newies.map((x) => ({
        ...x,
        telegram_linked_at: x.telegram_chat_id ? "2026-01-01T00:00:00Z" : null,
      }));
    },
    async addNewie({ email, name, createdBy }) {
      if (db.newies.some((x) => x.email === email)) {
        throw Object.assign(new Error("dup"), { code: "23505" });
      }
      const row = { id: id(), email, name, created_by: createdBy, telegram_chat_id: null };
      db.newies.push(row);
      return row;
    },
    async findNewieByEmail(email) {
      return db.newies.find((x) => x.email === email) || null;
    },
    async listCtas() {
      return db.ctas.map((c) => ({
        ...c,
        assignments: db.assignments
          .filter((a) => a.cta_id === c.id)
          .map((a) => ({
            id: a.id,
            status: a.status,
            done_at: a.done_at || null,
            newie: { id: a.newie_id, name: db.newies.find((x) => x.id === a.newie_id)?.name },
          })),
      }));
    },
    async createCta(cta, newieIds) {
      const row = { id: id(), ...cta, due_at: cta.dueAt };
      db.ctas.push(row);
      const created = newieIds.map((nid) => {
        const a = { id: id(), cta_id: row.id, newie_id: nid, status: "open" };
        db.assignments.push(a);
        return a;
      });
      return { cta: row, assignments: created.map(view) };
    },
    async listAssignmentsForNewie(nid) {
      return db.assignments.filter((a) => a.newie_id === nid).map(view);
    },
    async setAssignmentStatus(aid, nid, status) {
      const a = db.assignments.find((x) => x.id === aid && x.newie_id === nid);
      if (a) a.status = status;
      return !!a;
    },
    async listOpenAssignmentsForCta(cid) {
      return db.assignments.filter((a) => a.cta_id === cid && a.status === "open").map(view);
    },
    async claimReminder(aid, kind) {
      const col = { created: "notified_created_at", h3: "reminded_h3_at", h1: "reminded_h1_at", d0: "reminded_d0_at" }[kind];
      const a = db.assignments.find((x) => x.id === aid);
      if (a[col]) return false;
      a[col] = "now";
      return true;
    },
    async releaseReminder(aid, kind) {
      const col = { created: "notified_created_at", h3: "reminded_h3_at", h1: "reminded_h1_at", d0: "reminded_d0_at" }[kind];
      db.assignments.find((x) => x.id === aid)[col] = null;
    },
  };
}

async function setupEnv(extra = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(AGENT_|GOOGLE_|ADMIN_|MENTOR_|APP_URL|TELEGRAM_|GMAIL_|GCAL_|GDOCS_|SUPABASE_|CRON_SECRET|RETRIEVER|ASTRA_)/.test(k)) {
      delete process.env[k];
    }
  }
  Object.assign(process.env, ENV, extra);
  const mem = memoryCtaStore();
  vi.doMock("../lib/cta/store", async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, getCtaStore: () => mem };
  });
  return { mem };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.doUnmock("../lib/cta/store");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of Object.keys(process.env)) {
    if (!(k in SAVED_ENV)) delete process.env[k];
  }
  Object.assign(process.env, SAVED_ENV);
});

describe("1. Action token & replay guard", () => {
  it("signs, verifies actor binding, rejects tampering/expiry/session tokens, and enforces single-use replay guard", async () => {
    const {
      createActionToken,
      verifyActionToken,
      claimActionOnce,
      releaseActionClaim,
    } = await import("../lib/agent/action-token");
    const cfg = getAuthConfig(ENV);
    const now = 1_800_000_000;
    const issued = createActionToken(
      cfg,
      {
        actorEmail: "Mentor@x.com",
        actionType: "nudge_cta",
        payload: { ctaId: UUIDS[0], channel: "telegram" },
      },
      now
    );
    expect(issued.token).toBeTruthy();

    const valid = verifyActionToken(cfg, issued.token, "mentor@x.com", now + 60);
    expect(valid.ok).toBe(true);
    expect(valid.claims.payload).toEqual({ ctaId: UUIDS[0], channel: "telegram" });

    expect(verifyActionToken(cfg, issued.token, "other@x.com", now + 60)).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(verifyActionToken(cfg, issued.token, "mentor@x.com", now + 2000)).toEqual({
      ok: false,
      code: "invalid",
    });
    expect(verifyActionToken(cfg, `${issued.token}x`, "mentor@x.com", now + 60)).toEqual({
      ok: false,
      code: "invalid",
    });

    // Session cookie token must NOT work as an action token.
    const sessionTok = createSession(cfg, "mentor@x.com", now);
    expect(verifyActionToken(cfg, sessionTok, "mentor@x.com", now + 10)).toEqual({
      ok: false,
      code: "invalid",
    });

    // Replay guard
    expect(await claimActionOnce(issued.actionId, issued.exp, now)).toBe(true);
    expect(await claimActionOnce(issued.actionId, issued.exp, now + 1)).toBe(false);
    await releaseActionClaim(issued.actionId);
    expect(await claimActionOnce(issued.actionId, issued.exp, now + 2)).toBe(true);
  });
});

describe("2. Role-scoped tool visibility & workspace query detection", () => {
  it("exposes role tools only to authorized viewers while keeping TOOL_DEFINITIONS unchanged", async () => {
    const { TOOL_DEFINITIONS, getToolDefinitions } = await import("../lib/agent/tools");
    const { isWorkspaceQuery } = await import("../lib/agent/tools/workspace");

    expect(TOOL_DEFINITIONS.map((t) => t.function.name)).toEqual([
      "search_guidelines",
      "show_widget",
      "check_contrast",
      "lint_copy",
      "get_onboarding_progress",
      "start_quiz",
      "review_design",
      "get_content_brief",
      "save_draft",
      "prepare_approval_request",
      "list_drive_folder",
    ]);

    const anonNames = getToolDefinitions(null).map((t) => t.function.name);
    expect(anonNames).toEqual(TOOL_DEFINITIONS.map((t) => t.function.name));

    const newieNames = getToolDefinitions({ email: "n@x.com", isMentor: false, newie: { id: "u1" } }).map(
      (t) => t.function.name
    );
    expect(newieNames).toContain("get_my_ctas");
    expect(newieNames).toContain("propose_update_my_cta");
    expect(newieNames).not.toContain("get_mentor_workspace");
    expect(newieNames).not.toContain("propose_create_cta");

    const mentorNames = getToolDefinitions({ email: "m@x.com", isMentor: true, newie: null }).map(
      (t) => t.function.name
    );
    expect(mentorNames).toContain("get_mentor_workspace");
    expect(mentorNames).toContain("propose_create_cta");
    expect(mentorNames).toContain("propose_nudge_cta");
    expect(mentorNames).not.toContain("get_my_ctas");

    expect(isWorkspaceQuery("tugasku yang mepet deadline apa aja?")).toBe(true);
    expect(isWorkspaceQuery("siapa probies yang belum kelar CTA?")).toBe(true);
    expect(isWorkspaceQuery("kode HEX AIESEC Blue berapa?")).toBe(false);
  });
});

describe("3. Workspace read tools & HITL proposal tools (zero DB mutation)", () => {
  it("newie get_my_ctas emits MY_CTA_WIDGET and propose_update_my_cta resolves title & prevents IDOR", async () => {
    const { mem } = await setupEnv();
    const service = await import("../lib/cta/service");
    const { runTool } = await import("../lib/agent/tools");

    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "ani@x.com", name: "Ani" });
    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "budi@x.com", name: "Budi" });
    await service.createCta(
      { isMentor: true, email: "mentor@x.com" },
      { title: "Review Logo BlueBook", due: wibFuture(2), newieIds: [mem.db.newies[0].id] }
    );
    await service.createCta(
      { isMentor: true, email: "mentor@x.com" },
      { title: "Tugas Rahasia Budi", due: wibFuture(3), newieIds: [mem.db.newies[1].id] }
    );

    const aniViewer = {
      cfg: getAuthConfig(ENV),
      email: "ani@x.com",
      isMentor: false,
      newie: mem.db.newies[0],
    };

    let widget = null;
    const ctx = {
      viewer: aniViewer,
      uncacheable: false,
      setWidget: (t, p) => {
        widget = [t, p];
      },
      addSources: () => {},
    };

    const listRes = await runTool("get_my_ctas", {}, ctx);
    expect(ctx.uncacheable).toBe(true);
    expect(listRes.assignments).toHaveLength(1);
    expect(widget[0]).toBe("MY_CTA_WIDGET");
    expect(widget[1].items[0].title).toBe("Review Logo BlueBook");

    // Cross-newie IDOR blocked at proposal time
    const budiAssignmentId = mem.db.assignments[1].id;
    const idorRes = await runTool("propose_update_my_cta", { assignmentId: budiAssignmentId, status: "done" }, ctx);
    expect(idorRes.error).toBeTruthy();

    // Propose by title succeeds WITHOUT mutating DB status
    const propRes = await runTool("propose_update_my_cta", { ctaTitle: "logo bluebook", status: "done" }, ctx);
    expect(propRes.proposed).toBe(true);
    expect(mem.db.assignments[0].status).toBe("open");
    expect(widget[0]).toBe("AGENT_ACTION_WIDGET");
    expect(widget[1]).toMatchObject({ actionType: "toggle_my_cta", status: "pending" });
    expect(widget[1].token).toBeTruthy();
  });

  it("mentor propose_create_cta resolves assignAll/newieNames & propose_nudge_cta resolves ctaTitle without mutating DB", async () => {
    const { mem } = await setupEnv();
    const service = await import("../lib/cta/service");
    const { runTool } = await import("../lib/agent/tools");

    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: {} })));
    vi.stubGlobal("fetch", fetchSpy);

    const mentor = { cfg: getAuthConfig(ENV), email: "mentor@x.com", isMentor: true, newie: null };
    await service.addNewie(mentor, { email: "ani@x.com", name: "Ani Putri" });
    await service.addNewie(mentor, { email: "raka@x.com", name: "Raka Pratama" });
    mem.db.newies[0].telegram_chat_id = 111;

    let widget = null;
    const ctx = {
      viewer: mentor,
      uncacheable: false,
      setWidget: (t, p) => {
        widget = [t, p];
      },
      addSources: () => {},
    };

    const ws = await runTool("get_mentor_workspace", {}, ctx);
    expect(ws.newies).toHaveLength(2);

    // Propose CTA with newieNames (no raw UUIDs required!) — create_cta locks notification to Gmail-only
    const propCreate = await runTool(
      "propose_create_cta",
      { title: "Audit Kontras Poster", due: wibFuture(4), newieNames: ["Ani"], channel: "telegram" },
      ctx
    );
    expect(propCreate.proposed).toBe(true);
    expect(propCreate.channel).toBe("gmail");
    expect(mem.db.ctas).toHaveLength(0); // zero mutation!
    expect(widget[0]).toBe("AGENT_ACTION_WIDGET");
    expect(widget[1]).toMatchObject({
      actionType: "create_cta",
      editable: true,
      allowChannelSelect: false,
      channel: "gmail",
    });
    expect(widget[1].summary).toContain("via Gmail.");
    expect(widget[1].recipients.map((r) => r.name)).toEqual(["Ani Putri"]);
    expect(widget[1].allNewies).toHaveLength(2);

    // Propose with assignAll: true
    const propAll = await runTool(
      "propose_create_cta",
      { title: "Baca Brand Policy", due: wibFuture(5), assignAll: true },
      ctx
    );
    expect(propAll.assignedCount).toBe(2);
    expect(mem.db.ctas).toHaveLength(0);

    // Unknown name returns clear error + candidate list
    const badName = await runTool(
      "propose_create_cta",
      { title: "T", due: wibFuture(5), newieNames: ["SiapaYa"] },
      ctx
    );
    expect(badName.error).toBeTruthy();
    expect(badName.availableNewies.length).toBe(2);

    // Now create one real CTA to test propose_nudge_cta
    await service.createCta(mentor, {
      title: "Submit Booklet Induction",
      due: wibFuture(3),
      newieIds: [mem.db.newies[0].id, mem.db.newies[1].id],
      channel: "gmail",
    });
    fetchSpy.mockClear();

    const propNudge = await runTool("propose_nudge_cta", { ctaTitle: "booklet" }, ctx);
    expect(propNudge).toMatchObject({ proposed: true, openCount: 2 });
    expect(fetchSpy).not.toHaveBeenCalled(); // zero notifications sent during proposal!
    expect(widget[0]).toBe("AGENT_ACTION_WIDGET");
    expect(widget[1]).toMatchObject({ actionType: "nudge_cta", allowChannelSelect: true });
    expect(widget[1].recipients).toHaveLength(2);
  });
});

describe("4. HITL Execution endpoint (POST /api/agent/action)", () => {
  const actionReq = (body, { cookie, origin = "https://minerva.test", secFetchSite = "same-origin" } = {}) =>
    new Request("https://minerva.test/api/agent/action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(origin ? { origin } : {}),
        ...(secFetchSite ? { "sec-fetch-site": secFetchSite } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });

  it("enforces CSRF, auth, actor binding, replay guard, and rate limiting, and executes create/nudge/toggle + undo", async () => {
    const { mem } = await setupEnv({
      GMAIL_CLIENT_ID: "cid",
      GMAIL_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    });
    const service = await import("../lib/cta/service");
    const { clearGmailTokenCache } = await import("../lib/gmail");
    clearGmailTokenCache();
    const { runTool } = await import("../lib/agent/tools");
    const { POST } = await import("../app/api/agent/action/route.js");

    const fetchSpy = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "acc-test", expires_in: 3600 }));
      }
      if (s.includes("gmail.googleapis.com")) {
        return new Response(JSON.stringify({ id: "gmail-msg-1" }));
      }
      if (s.includes("api.telegram.org")) {
        return new Response(JSON.stringify({ ok: true, result: {} }));
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const cfg = getAuthConfig(ENV);
    const mentor = { cfg, email: "mentor@x.com", isMentor: true, newie: null };
    await service.addNewie(mentor, { email: "ani@x.com", name: "Ani" });
    mem.db.newies[0].telegram_chat_id = 777;
    const aniViewer = { cfg, email: "ani@x.com", isMentor: false, newie: mem.db.newies[0] };

    const mentorCookie = `minerva_admin=${createSession(cfg, "mentor@x.com")}`;
    const aniCookie = `minerva_admin=${createSession(cfg, "ani@x.com")}`;

    // CSRF checks
    expect((await POST(actionReq({ token: "x" }, { cookie: mentorCookie, origin: "https://evil.test" }))).status).toBe(403);
    expect((await POST(actionReq({ token: "x" }, { cookie: mentorCookie, secFetchSite: "cross-site" }))).status).toBe(403);

    // Unauthenticated check
    expect((await POST(actionReq({ token: "x" }))).status).toBe(401);

    // 1. Mentor proposes create_cta, executes with inline overrides (always delivered via Gmail only)
    let widget = null;
    await runTool(
      "propose_create_cta",
      { title: "Draft Awal", due: wibFuture(3), assignAll: true },
      { viewer: mentor, setWidget: (t, p) => (widget = [t, p]), addSources: () => {} }
    );
    const createToken = widget[1].token;

    // Actor mismatch blocked (Ani tries Mentor's token)
    expect((await POST(actionReq({ token: createToken }, { cookie: aniCookie }))).status).toBe(403);

    // Execute with inline override (attempting telegram channel override still sends via Gmail only)
    const execCreate = await POST(
      actionReq(
        {
          token: createToken,
          channel: "telegram",
          overrides: { title: "Draft Final Edited", due: wibFuture(4), newieIds: [mem.db.newies[0].id] },
        },
        { cookie: mentorCookie }
      )
    );
    expect(execCreate.status).toBe(200);
    const createBody = await execCreate.json();
    expect(createBody.ok).toBe(true);
    expect(createBody.stats).toEqual({ assigned: 1, notified: 1 });
    expect(mem.db.ctas).toHaveLength(1);
    expect(mem.db.ctas[0].title).toBe("Draft Final Edited");
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("gmail.googleapis.com"))).toBe(true);
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("api.telegram.org"))).toBe(false);

    // Replay blocked (409)
    const replayRes = await POST(actionReq({ token: createToken }, { cookie: mentorCookie }));
    expect(replayRes.status).toBe(409);

    // 2. Mentor nudges CTA via action endpoint
    await runTool(
      "propose_nudge_cta",
      { ctaId: mem.db.ctas[0].id, channel: "both" },
      { viewer: mentor, setWidget: (t, p) => (widget = [t, p]), addSources: () => {} }
    );
    fetchSpy.mockClear();
    const nudgeRes = await POST(
      actionReq({ token: widget[1].token, channel: "telegram" }, { cookie: mentorCookie })
    );
    expect(nudgeRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 3. Newie toggles CTA done + quick-undo restores open
    await runTool(
      "propose_update_my_cta",
      { ctaTitle: "Final Edited", status: "done" },
      { viewer: aniViewer, setWidget: (t, p) => (widget = [t, p]), addSources: () => {} }
    );
    const doneRes = await POST(actionReq({ token: widget[1].token }, { cookie: aniCookie }));
    expect(doneRes.status).toBe(200);
    const doneJson = await doneRes.json();
    expect(doneJson.undoToken).toBeTruthy();
    expect(mem.db.assignments[0].status).toBe("done");

    const undoRes = await POST(actionReq({ token: doneJson.undoToken }, { cookie: aniCookie }));
    expect(undoRes.status).toBe(200);
    expect(mem.db.assignments[0].status).toBe("open");

    // 4. Rate limit after 20 requests
    for (let i = 0; i < 20; i++) {
      await POST(actionReq({ token: "bad" }, { cookie: aniCookie }));
    }
    const rl = await POST(actionReq({ token: "bad" }, { cookie: aniCookie }));
    expect(rl.status).toBe(429);
    expect(rl.headers.get("retry-after")).toBeTruthy();
  });
});

describe("5. Agent loop, /api/chat auth isolation & action memory", () => {
  const sse = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const streamRes = (parts) =>
    new Response(
      new ReadableStream({
        start(c) {
          parts.forEach((p) => c.enqueue(new TextEncoder().encode(p)));
          c.close();
        },
      })
    );

  it("bypasses answer cache for authenticated users and skips presearch for workspace queries", async () => {
    const { mem } = await setupEnv({ AGENT_PRESEARCH: "1" });
    const service = await import("../lib/cta/service");
    const cfg = getAuthConfig(ENV);
    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "ani@x.com", name: "Ani" });
    const aniCookie = `minerva_admin=${createSession(cfg, "ani@x.com")}`;

    const fetchMock = vi.fn(async () =>
      streamRes([sse({ choices: [{ delta: { content: "Halo Ani!" } }] }), "data: [DONE]\n\n"])
    );
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await import("../app/api/chat/route.js");
    const reqWithCookie = (ip) =>
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": ip, cookie: aniCookie },
        body: JSON.stringify({ message: "tugasku apa aja sekarang?" }),
      });

    await (await POST(reqWithCookie("10.95.0.1"))).json();
    await (await POST(reqWithCookie("10.95.0.2"))).json();

    // Two identical signed-in requests BOTH call LLM (zero cross-user cache leak)
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const sentPayload = JSON.parse(fetchMock.mock.calls[0][1].body);
    // Role + WIB context injected and role tools attached
    expect(sentPayload.messages.some((m) => m.role === "system" && m.content.includes("WIB"))).toBe(true);
    expect(sentPayload.tools.some((t) => t.function.name === "get_my_ctas")).toBe(true);
  });

  it("historyForRequest appends concise action status summary for LLM follow-ups", () => {
    const hist = historyForRequest([
      { role: "user", content: "Tandai selesai tugas A" },
      {
        role: "assistant",
        content: "Silakan konfirmasi.",
        status: "complete",
        widget: {
          type: "AGENT_ACTION_WIDGET",
          params: {
            actionType: "toggle_my_cta",
            status: "executed",
            title: "Tandai Selesai: Tugas A",
            resultText: "CTA ditandai selesai.",
          },
        },
      },
      { role: "user", content: "Buatin CTA B" },
      {
        role: "assistant",
        content: "Ini pratinjaunya.",
        status: "complete",
        widget: {
          type: "AGENT_ACTION_WIDGET",
          params: {
            actionType: "create_cta",
            status: "cancelled",
            title: "Buat CTA: Tugas B",
          },
        },
      },
    ]);
    expect(hist[1].content).toContain('[Action status "Tandai Selesai: Tugas A": executed successfully');
    expect(hist[3].content).toContain('[Action status "Buat CTA: Tugas B": cancelled by user');
  });
});

describe("6. UI Widgets SSR & token persistence hygiene", () => {
  it("builds payloads cleanly, renders AgentActionWidget & MyCtaWidget via SSR, and strips tokens before localStorage", async () => {
    const { stripActionTokens } = await import("../lib/agent/action-schema");
    const { AgentActionWidget, MyCtaWidget } = await import("../components/agent-action-widget.jsx");

    const pendingPayload = buildWidgetPayload("AGENT_ACTION_WIDGET", {
      actionType: "create_cta",
      status: "pending",
      title: "Buat CTA: Review Logo",
      summary: "Menugaskan ke 1 probies",
      details: [{ label: "Tenggat", value: "Senin, 1 Des 17.00 WIB" }],
      recipients: [{ id: UUIDS[0], name: "Ani", telegramLinked: true }],
      channel: "both",
      allowChannelSelect: true,
      editable: true,
      draft: { title: "Review Logo", description: "", link: "", due: "2030-12-01T17:00", newieIds: [UUIDS[0]], channel: "both" },
      allNewies: [{ id: UUIDS[0], name: "Ani", telegramLinked: true }],
      confirmLabel: "Buat CTA",
      token: "signed.hmac.token",
    });

    const pendingHtml = renderToStaticMarkup(
      React.createElement(AgentActionWidget, { data: pendingPayload.data })
    );
    expect(pendingHtml).toContain("Buat CTA: Review Logo");
    expect(pendingHtml).toContain("Edit details");
    expect(pendingHtml).toContain("Buat CTA");
    expect(pendingHtml).toContain("Cancel");
    expect(pendingHtml).toContain("is-pending");
    expect(pendingHtml).toContain("agent-action-edit-toggle");
    expect(pendingHtml).toContain("agent-action-cancel-btn");
    expect(pendingHtml).toContain("agent-action-btn-arrow");
    expect(pendingHtml).not.toContain("agent-action-state-pill");
    expect(pendingHtml).not.toContain("<dt>Telegram Status</dt>");
    expect(pendingHtml).not.toContain("Notification channel");
    expect(pendingHtml).not.toContain("agent-action-bezel");
    expect(pendingHtml).not.toContain("agent-action-btn-orb");

    // Token stripped -> renders expired state when reloaded from storage
    const stripped = stripActionTokens(pendingPayload);
    expect(stripped.params.token).toBeNull();
    const expiredHtml = renderToStaticMarkup(
      React.createElement(AgentActionWidget, { data: buildWidgetPayload("AGENT_ACTION_WIDGET", stripped.params).data })
    );
    expect(expiredHtml).toContain("expired");

    const executedHtml = renderToStaticMarkup(
      React.createElement(AgentActionWidget, {
        data: buildWidgetPayload("AGENT_ACTION_WIDGET", {
          actionType: "toggle_my_cta",
          status: "executed",
          title: "Tandai Selesai: Logo",
          resultText: "CTA ditandai selesai.",
          linkHref: "/cta",
          linkLabel: "Buka halaman CTA",
          undoToken: "undo.tok",
          undoLabel: "Batalkan (Buka lagi)",
        }).data,
      })
    );
    expect(executedHtml).toContain("CTA ditandai selesai.");
    expect(executedHtml).toContain("Batalkan (Buka lagi)");

    const myCtaPayload = buildWidgetPayload("MY_CTA_WIDGET", {
      telegramLinked: false,
      counts: { open: 1, overdue: 0, done: 0, total: 1 },
      items: [
        {
          id: UUIDS[0],
          title: "Pelajari Brand Colors",
          dueAt: "2030-12-01T10:00:00Z",
          dueFormatted: "Minggu, 1 Desember 2030 pukul 17.00 WIB",
          status: "open",
          dueCode: "upcoming",
          dueLabel: "3 hari lagi",
          dueTone: "neutral",
        },
      ],
    });
    const myCtaHtml = renderToStaticMarkup(
      React.createElement(MyCtaWidget, { data: myCtaPayload.data, onAsk: () => {} })
    );
    expect(myCtaHtml).toContain("Pelajari Brand Colors");
    expect(myCtaHtml).toContain("Help me do it");
    expect(myCtaHtml).toContain("Mark as done");
  });
});

describe("7. Multi-widget slider, deterministic parallel proposals & >10 probies scalability", () => {
  const sse = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const streamRes = (parts) =>
    new Response(
      new ReadableStream({
        start(c) {
          parts.forEach((p) => c.enqueue(new TextEncoder().encode(p)));
          c.close();
        },
      })
    );
  const parseSse = (text) =>
    text
      .split("\n\n")
      .filter((b) => b.trim())
      .map((b) => ({
        event: b.match(/^event: (.*)$/m)?.[1],
        data: JSON.parse(b.match(/^data: (.*)$/m)[1]),
      }));

  it("collects multiple parallel propose_nudge_cta cards in tool-call order without race overwrite, and streams all via /api/chat", async () => {
    const { mem } = await setupEnv();
    const service = await import("../lib/cta/service");
    const cfg = getAuthConfig(ENV);
    const mentor = { cfg, email: "mentor@x.com", isMentor: true, newie: null };

    await service.addNewie(mentor, { email: "agatha@x.com", name: "Agatha Umbra" });
    await service.addNewie(mentor, { email: "zabalata@x.com", name: "Zabalata Arteta" });
    const cta1 = await service.createCta(mentor, {
      title: "Pelajari Standar Brand Kit AIESEC",
      due: wibFuture(3),
      newieIds: [mem.db.newies[0].id],
    });
    const cta2 = await service.createCta(mentor, {
      title: "Submit Draft Booklet Induction",
      due: wibFuture(4),
      newieIds: [mem.db.newies[1].id],
    });

    // Make CTA 1 resolve SLOWER than CTA 2 to prove parallel execution cannot flip card order.
    const origListOpen = mem.listOpenAssignmentsForCta.bind(mem);
    mem.listOpenAssignmentsForCta = vi.fn(async (cid) => {
      if (cid === cta1.ctaId) await new Promise((r) => setTimeout(r, 35));
      return origListOpen(cid);
    });

    const toolTurn = [
      sse({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call_1",
                  function: {
                    name: "propose_nudge_cta",
                    arguments: JSON.stringify({ ctaId: cta1.ctaId, channel: "gmail" }),
                  },
                },
                {
                  index: 1,
                  id: "call_2",
                  function: {
                    name: "propose_nudge_cta",
                    arguments: JSON.stringify({ ctaId: cta2.ctaId, channel: "gmail" }),
                  },
                },
              ],
            },
          },
        ],
      }),
      "data: [DONE]\n\n",
    ];
    const finalTextTurn = [
      sse({ choices: [{ delta: { content: "Dua kartu konfirmasi siap dicek." } }] }),
      "data: [DONE]\n\n",
    ];

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(streamRes(toolTurn))
      .mockResolvedValueOnce(streamRes(finalTextTurn))
      .mockResolvedValueOnce(streamRes(toolTurn))
      .mockResolvedValueOnce(streamRes(finalTextTurn));
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await import("../app/api/chat/route.js");
    const mentorCookie = `minerva_admin=${createSession(cfg, "mentor@x.com")}`;

    // 1. SSE path emits 2 distinct widget events + done.widgets array in exact tool-call order
    const sseRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.97.0.1", cookie: mentorCookie },
        body: JSON.stringify({ message: "siapkan pengingat gmail kedua CTA terbuka", stream: true }),
      })
    );
    const events = parseSse(await sseRes.text());
    const widgetEvents = events.filter((e) => e.event === "widget").map((e) => e.data);
    expect(widgetEvents).toHaveLength(2);
    expect(widgetEvents[0].data.title).toContain("Pelajari Standar Brand Kit AIESEC");
    expect(widgetEvents[1].data.title).toContain("Submit Draft Booklet Induction");
    expect(widgetEvents[0].data.token).toBeTruthy();
    expect(widgetEvents[1].data.token).toBeTruthy();
    expect(widgetEvents[0].data.token).not.toBe(widgetEvents[1].data.token);

    const donePayload = events.find((e) => e.event === "done").data;
    expect(donePayload.widgets).toHaveLength(2);

    // 2. JSON path returns full widgets array
    const jsonRes = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.97.0.2", cookie: mentorCookie },
        body: JSON.stringify({ message: "siapkan pengingat gmail kedua CTA terbuka", stream: false }),
      })
    );
    const jsonData = await jsonRes.json();
    expect(jsonData.widgets).toHaveLength(2);
    expect(jsonData.widget.data.title).toBe(jsonData.widgets[0].data.title);
  });

  it("handles 75 probies with compact assignAll token, deduplicated OAuth, bounded concurrency, and collapsible UI chips", async () => {
    const { mem } = await setupEnv({
      GMAIL_CLIENT_ID: "cid",
      GMAIL_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    });
    const service = await import("../lib/cta/service");
    const { clearGmailTokenCache } = await import("../lib/gmail");
    clearGmailTokenCache();
    const { runTool } = await import("../lib/agent/tools");
    const { POST: actionPost } = await import("../app/api/agent/action/route.js");

    const cfg = getAuthConfig(ENV);
    const mentor = { cfg, email: "mentor@x.com", isMentor: true, newie: null };

    // Seed 75 probies directly (50 Telegram-linked + 25 email-only)
    for (let i = 1; i <= 75; i++) {
      await service.addNewie(mentor, { email: `probie${i}@x.com`, name: `Probie ${String(i).padStart(2, "0")}` });
      if (i <= 50) mem.db.newies[i - 1].telegram_chat_id = 1000 + i;
    }

    let widget = null;
    const prop = await runTool(
      "propose_create_cta",
      { title: "Batch 75 Onboarding", due: wibFuture(5), assignAll: true },
      { viewer: mentor, setWidget: (t, p) => (widget = [t, p]), addSources: () => {} }
    );
    expect(prop.proposed).toBe(true);
    expect(prop.assignedCount).toBe(75);
    expect(prop.channel).toBe("gmail");
    expect(widget[1].recipients).toHaveLength(75);
    expect(widget[1].allNewies).toHaveLength(75);
    // Token stays compact because assignAll flag replaces 75 UUIDs in HMAC payload.
    expect(widget[1].token.length).toBeLessThan(1200);

    const built = buildWidgetPayload("AGENT_ACTION_WIDGET", widget[1]);
    expect(built.data.recipients).toHaveLength(75);
    expect(built.data.token).toBe(widget[1].token);
    expect(built.data.allowChannelSelect).toBe(false);
    expect(built.data.channel).toBe("gmail");

    // Track concurrent Gmail delivery + single OAuth refresh across all 75 notifications (zero Telegram for create_cta)
    let oauthCalls = 0;
    let tgCalls = 0;
    let gmailCalls = 0;
    let inFlight = 0;
    let maxInFlight = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const s = String(url);
        if (s.includes("oauth2.googleapis.com/token")) {
          oauthCalls++;
          await new Promise((r) => setTimeout(r, 15));
          return new Response(JSON.stringify({ access_token: "acc-75", expires_in: 3600 }));
        }
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        if (s.includes("api.telegram.org")) {
          tgCalls++;
          return new Response(JSON.stringify({ ok: true, result: {} }));
        }
        gmailCalls++;
        return new Response(JSON.stringify({ id: `g-${gmailCalls}` }));
      })
    );

    const mentorCookie = `minerva_admin=${createSession(cfg, "mentor@x.com")}`;
    const execRes = await actionPost(
      new Request("https://minerva.test/api/agent/action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://minerva.test",
          "sec-fetch-site": "same-origin",
          cookie: mentorCookie,
        },
        body: JSON.stringify({ token: built.data.token }),
      })
    );
    expect(execRes.status).toBe(200);
    const execJson = await execRes.json();
    expect(execJson.stats).toEqual({ assigned: 75, notified: 75 });
    expect(oauthCalls).toBe(1);
    expect(tgCalls).toBe(0);
    expect(gmailCalls).toBe(75);
    // Bounded worker pool is 5 newies concurrency for Gmail send
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(5);

    // UI SSR for create_cta: plain-text Probies, collapses >6 names, hides Status Telegram & channel selector
    const { AgentActionWidget, WidgetDeckSlider } = await import("../components/agent-action-widget.jsx");
    const largeCardHtml = renderToStaticMarkup(React.createElement(AgentActionWidget, { data: built.data }));
    expect(largeCardHtml.indexOf("<dt>Members</dt>")).toBeLessThan(largeCardHtml.indexOf("<dt>Deadline (WIB)</dt>"));
    expect(largeCardHtml).toContain("Probie 01, Probie 02");
    expect(largeCardHtml).toContain("+69 more");
    expect(largeCardHtml).not.toContain("<dt>Telegram Status</dt>");
    expect(largeCardHtml).not.toContain("Notification channel");
    expect(largeCardHtml).not.toContain("Probie 75");
    expect(largeCardHtml).not.toContain("agent-action-chip");
    expect(largeCardHtml).not.toContain("Penerima");

    // 1 email-only recipient nudge still renders plain-text Probies at top, Telegram Status row & channel selector
    const singleNudgePayload = buildWidgetPayload("AGENT_ACTION_WIDGET", {
      actionType: "nudge_cta",
      status: "pending",
      title: "Send Reminder: Submit Draft Booklet Induction",
      summary: 'Will remind 1 probies who have not completed "Submit Draft Booklet Induction".',
      details: [
        { label: "CTA", value: "Submit Draft Booklet Induction" },
        { label: "Deadline (WIB)", value: "Wednesday, November 25, 2026 at 17:00 WIB" },
        { label: "Open recipients", value: "1 probies" },
      ],
      recipients: [{ id: UUIDS[0], name: "Zabalata Arteta", telegramLinked: false }],
      channel: "gmail",
      allowChannelSelect: true,
      confirmLabel: "Send Reminder (1)",
      token: "tok-single-nudge",
    });
    const singleNudgeHtml = renderToStaticMarkup(
      React.createElement(AgentActionWidget, { data: singleNudgePayload.data })
    );
    expect(singleNudgeHtml.indexOf("<dt>Members</dt>")).toBeLessThan(singleNudgeHtml.indexOf("<dt>CTA</dt>"));
    expect(singleNudgeHtml).toContain("Zabalata Arteta");
    expect(singleNudgeHtml).toContain("<dt>Telegram Status</dt>");
    expect(singleNudgeHtml).toContain("Telegram account not linked");
    expect(singleNudgeHtml).toContain("Notification channel");
    expect(singleNudgeHtml).not.toContain("agent-action-chip");
    expect(singleNudgeHtml).not.toContain("Open recipients");
    expect(singleNudgeHtml).not.toContain("0 TG");
    expect(singleNudgeHtml).not.toContain("1 Gmail");
    expect(singleNudgeHtml).not.toContain("agent-action-state-pill");

    const linkedNudgeHtml = renderToStaticMarkup(
      React.createElement(AgentActionWidget, {
        data: buildWidgetPayload("AGENT_ACTION_WIDGET", {
          actionType: "nudge_cta",
          status: "pending",
          title: "Send Reminder: Brand Kit",
          recipients: [{ id: UUIDS[1], name: "Agatha Umbra", telegramLinked: true }],
          details: [{ label: "CTA", value: "Brand Kit" }],
          token: "tok-linked",
        }).data,
      })
    );
    expect(linkedNudgeHtml).toContain("Telegram account linked");

    // WidgetDeckSlider renders zero carousel chrome for 1 item, full carousel for 2+ items
    const singleHtml = renderToStaticMarkup(
      React.createElement(WidgetDeckSlider, {
        items: [built],
        renderItem: (w, _idx, deckNav) =>
          React.createElement(AgentActionWidget, { data: w.data, deckNav }),
      })
    );
    expect(singleHtml).not.toContain('aria-roledescription="carousel"');

    const secondCard = buildWidgetPayload("AGENT_ACTION_WIDGET", {
      ...widget[1],
      title: "Create CTA: Second",
      token: "tok-2",
    });
    const deckHtml = renderToStaticMarkup(
      React.createElement(WidgetDeckSlider, {
        items: [built, secondCard],
        renderItem: (w, _idx, deckNav) =>
          React.createElement(AgentActionWidget, { data: w.data, deckNav }),
      })
    );
    expect(deckHtml).toContain('aria-roledescription="carousel"');
    expect(deckHtml).toContain("1 / 2");
    expect(deckHtml).toContain("2 need confirmation");
    expect(deckHtml).toContain('aria-label="Previous card"');
    expect(deckHtml).toContain('aria-label="Next card"');
    expect(deckHtml).toContain('aria-label="1 of 2"');
    expect(deckHtml).toContain('aria-label="2 of 2"');
    expect(deckHtml).toContain('aria-current="true"');
  });

  it("buildEditedCtaDisplay reflects edited create_cta fields in card title, summary, details, and recipients", async () => {
    const { buildEditedCtaDisplay, AgentActionWidget } = await import("../components/agent-action-widget.jsx");
    const baseData = {
      actionType: "create_cta",
      status: "pending",
      title: "Buat CTA: Review Logo BlueBook",
      summary: 'Menugaskan "Review Logo BlueBook" ke 2 probies via Gmail.',
      details: [
        { label: "Tenggat WIB", value: "Jumat, 27 November 2026 pukul 17.00 WIB" },
        { label: "Instruksi", value: "Pelajari aturan logo BlueBook." },
      ],
      recipients: [
        { id: "id-1", name: "Agatha Umbra", telegramLinked: false },
        { id: "id-2", name: "Zabalata Arteta", telegramLinked: true },
      ],
      allNewies: [
        { id: "id-1", name: "Agatha Umbra", telegramLinked: false },
        { id: "id-2", name: "Zabalata Arteta", telegramLinked: true },
      ],
      draft: {
        title: "Review Logo BlueBook",
        due: "2026-11-27T17:00",
        description: "Pelajari aturan logo BlueBook.",
        link: "",
        newieIds: ["id-1", "id-2"],
        channel: "gmail",
      },
    };

    const edited = buildEditedCtaDisplay(baseData, {
      title: "Review Parahyangan Essence",
      due: "2026-11-30T18:00",
      description: "Pelajari supergraphic khas AIESEC in Bandung.",
      link: "https://docs.example.com/essence",
      newieIds: ["id-2"],
    });

    expect(edited.title).toBe("Create CTA: Review Parahyangan Essence");
    expect(edited.summary).toBe('Assigning "Review Parahyangan Essence" to 1 members via Gmail.');
    expect(edited.recipients).toEqual([{ id: "id-2", name: "Zabalata Arteta", telegramLinked: true }]);
    expect(edited.details).toEqual([
      { label: "Deadline (WIB)", value: expect.stringContaining("November 30, 2026") },
      { label: "Instructions", value: "Pelajari supergraphic khas AIESEC in Bandung." },
      { label: "Reference Link", value: "https://docs.example.com/essence" },
    ]);

    const html = renderToStaticMarkup(
      React.createElement(AgentActionWidget, {
        data: { ...baseData, ...edited, status: "executed", resultText: "CTA created for 1 probies." },
      })
    );
    expect(html).toContain("Create CTA: Review Parahyangan Essence");
    expect(html).toContain("Pelajari supergraphic khas AIESEC in Bandung.");
    expect(html).toContain("Zabalata Arteta");
    expect(html).not.toContain("Review Logo BlueBook");
  });

  it("records multi-widget action statuses in historyForRequest", () => {
    const hist = historyForRequest([
      { role: "user", content: "Nudge dua CTA" },
      {
        role: "assistant",
        content: "Dua kartu disiapkan.",
        status: "complete",
        widgets: [
          {
            type: "AGENT_ACTION_WIDGET",
            params: { actionType: "nudge_cta", status: "executed", title: "Kirim Pengingat: A", resultText: "Terkirim." },
          },
          {
            type: "AGENT_ACTION_WIDGET",
            params: { actionType: "nudge_cta", status: "cancelled", title: "Kirim Pengingat: B" },
          },
        ],
      },
    ]);
    expect(hist[1].content).toContain('[Action status "Kirim Pengingat: A": executed successfully');
    expect(hist[1].content).toContain('[Action status "Kirim Pengingat: B": cancelled by user');
  });

  it("allows signed-in probie or mentor to propose, quick-edit, execute, and read Google Docs Raw Material via HITL", async () => {
    const { mem } = await setupEnv({
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
      GDOCS_ENABLED: "1",
    });
    await mem.addNewie({ email: "probie@x.com", name: "Probie Satu", createdBy: "mentor@x.com" });

    const { getToolDefinitions, runTool } = await import("../lib/agent/tools/index.js");
    expect(getToolDefinitions(null).map((d) => d.function.name)).not.toContain("propose_create_raw_material");
    const probieToolNames = getToolDefinitions({ email: "probie@x.com", newie: mem.db.newies[0], isMentor: false }).map(
      (d) => d.function.name
    );
    expect(probieToolNames).toContain("propose_create_raw_material");
    expect(probieToolNames).toContain("read_raw_material_doc");

    const cfg = getAuthConfig(process.env);
    const widgets = [];
    const ctx = {
      viewer: { email: "probie@x.com", newie: mem.db.newies[0], isMentor: false, cfg },
      setWidget: (t, p) => widgets.push({ type: t, params: p }),
      addSources: () => {},
    };

    const badBrand = await runTool(
      "propose_create_raw_material",
      { title: "Promo", slides: [{ copywriting: "Ikut AIESEC Volunteer ya" }] },
      ctx
    );
    expect(badBrand.proposed).toBe(false);
    expect(widgets).toHaveLength(0);

    const proposed = await runTool(
      "propose_create_raw_material",
      {
        title: "Feeds Go Real",
        type: "Feeds",
        campaign: "Go Real",
        slides: [{ copywriting: "Global Volunteer (GV) bersama AIESEC in Bandung.", notes: "Pakai AIESEC Blue" }],
        caption: "Yuk daftar #AIESECinBandung",
      },
      ctx
    );
    expect(proposed).toMatchObject({ proposed: true, requiresConfirmation: true, slideCount: 1 });
    expect(widgets[0].params.actionType).toBe("create_raw_material");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const u = String(url);
        if (u.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "acc", expires_in: 3600 }));
        if (u.includes("/upload/drive/v3/files")) return new Response(JSON.stringify({ id: "gdoc_abcdefghijklmnopqrst" }));
        if (u.includes("/permissions")) return new Response(JSON.stringify({ id: "p1" }));
        if (u.includes("docs.googleapis.com/v1/documents/")) {
          return new Response(
            JSON.stringify({
              title: "Feeds Go Real",
              body: { content: [{ paragraph: { elements: [{ textRun: { content: "Global Volunteer\n" } }] } }] },
            })
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const { POST: actionPost } = await import("../app/api/agent/action/route.js");
    const cookie = `minerva_admin=${createSession(cfg, "probie@x.com")}`;
    const execRes = await actionPost(
      new Request("https://minerva.test/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "https://minerva.test", cookie },
        body: JSON.stringify({
          token: widgets[0].params.token,
          overrides: { title: "Feeds Go Real Edited", slides: [{ copywriting: "Global Volunteer (GV) updated", notes: "Logo putih" }] },
        }),
      })
    );
    const execJson = await execRes.json();
    expect(execRes.status).toBe(200);
    expect(execJson).toMatchObject({
      ok: true,
      linkHref: "https://docs.google.com/document/d/gdoc_abcdefghijklmnopqrst/edit",
      linkLabel: "Open Google Docs",
    });

    const sanitized = buildWidgetPayload("AGENT_ACTION_WIDGET", {
      ...widgets[0].params,
      status: "executed",
      resultText: execJson.message,
      linkHref: execJson.linkHref,
      linkLabel: execJson.linkLabel,
    });
    const { AgentActionWidget } = await import("../components/agent-action-widget.jsx");
    const cardHtml = renderToStaticMarkup(React.createElement(AgentActionWidget, { data: sanitized.data }));
    expect(cardHtml).toContain('href="https://docs.google.com/document/d/gdoc_abcdefghijklmnopqrst/edit"');
    expect(cardHtml).toContain('target="_blank"');
    expect(cardHtml).toContain('rel="noopener noreferrer"');

    const readRes = await runTool(
      "read_raw_material_doc",
      { docUrl: "https://docs.google.com/document/d/gdoc_abcdefghijklmnopqrst/edit" },
      ctx
    );
    expect(readRes.title).toBe("Feeds Go Real");
    expect(readRes.text).toContain("Global Volunteer");
  });
});
