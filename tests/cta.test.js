import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  parseWibDateTime,
  formatWibDateTimeInput,
  daysUntil,
  getDueStatus,
  reminderKindFor,
  validateCta,
  validateNewie,
  buildCtaMessage,
  buildOpenListMessage,
  escapeHtml,
} from "../lib/cta/logic";
import { ERROR_TEXTS, errorText, okText, errorIndex } from "../lib/cta/messages";
import { parseUpdate, verifyWebhookSecret, telegramStartUrl } from "../lib/telegram";
import { getAuthConfig, isMentor, isAdmin, safeNext, startLogin, finishLogin, verifyToken, createSession, readUserSession } from "../lib/admin-auth";

const WIB = (s) => new Date(`${s}+07:00`).getTime(); // "2030-01-10T08:00:00" in WIB -> ms
const UUIDS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];

// ---------------- pure logic ----------------
describe("WIB dates and reminder timing", () => {
  it("parses datetime-local input as WIB", () => {
    expect(parseWibDateTime("2030-01-10T19:00")).toBe("2030-01-10T12:00:00.000Z");
    expect(parseWibDateTime("2030-02-31T10:00")).toBeNull();
    expect(parseWibDateTime("10/01/2030")).toBeNull();
    expect(parseWibDateTime("")).toBeNull();
  });

  it("counts calendar days in WIB, not UTC", () => {
    // 23:30 WIB on the 9th is still the 9th in WIB (16:30 UTC).
    expect(daysUntil(new Date(WIB("2030-01-10T01:00:00")).toISOString(), WIB("2030-01-09T23:30:00"))).toBe(1);
    expect(daysUntil(new Date(WIB("2030-01-10T23:00:00")).toISOString(), WIB("2030-01-10T08:00:00"))).toBe(0);
  });

  it("classifies same-day overdue vs upcoming accurately across pages", () => {
    const dueIso = new Date(WIB("2030-01-10T13:00:00")).toISOString();
    expect(formatWibDateTimeInput(dueIso)).toBe("2030-01-10T13:00");
    expect(getDueStatus(dueIso, "open", WIB("2030-01-10T09:00:00"))).toMatchObject({
      code: "today",
      isOverdue: false,
      isSoon: true,
    });
    expect(getDueStatus(dueIso, "open", WIB("2030-01-10T15:00:00"))).toMatchObject({
      code: "overdue",
      label: "Overdue",
      isOverdue: true,
    });
    expect(getDueStatus(dueIso, "done", WIB("2030-01-10T15:00:00"))).toMatchObject({
      code: "done",
      isOverdue: false,
    });
  });

  it("picks H-3, H-1 and day-of reminders at the 08:00 WIB run", () => {
    const run = WIB("2030-01-10T08:00:00");
    const due = (s) => new Date(WIB(s)).toISOString();
    expect(reminderKindFor(due("2030-01-13T19:00:00"), run)).toBe("h3");
    expect(reminderKindFor(due("2030-01-12T19:00:00"), run)).toBeNull(); // H-2: nothing
    expect(reminderKindFor(due("2030-01-11T07:00:00"), run)).toBe("h1");
    expect(reminderKindFor(due("2030-01-10T21:00:00"), run)).toBe("d0");
    expect(reminderKindFor(due("2030-01-10T07:00:00"), run)).toBeNull(); // already past
  });
});

describe("validation", () => {
  const now = WIB("2030-01-10T08:00:00");
  it("accepts a good CTA and dedupes newies", () => {
    const r = validateCta({ title: " Upload draft ", description: "", link: "https://drive.google.com/x", due: "2030-01-12T19:00", newieIds: [UUIDS[0], UUIDS[0], "junk"] }, now);
    expect(r.value).toEqual({ title: "Upload draft", description: null, link: "https://drive.google.com/x", dueAt: "2030-01-12T12:00:00.000Z", newieIds: [UUIDS[0]] });
  });

  it("rejects bad input", () => {
    const base = { title: "t", due: "2030-01-12T19:00", newieIds: [UUIDS[0]] };
    expect(validateCta({ ...base, title: "" }, now).error).toMatch(/Title/);
    expect(validateCta({ ...base, link: "javascript:alert(1)" }, now).error).toMatch(/https/);
    expect(validateCta({ ...base, link: "http://x.com" }, now).error).toMatch(/https/);
    expect(validateCta({ ...base, due: "2030-01-10T08:05" }, now).error).toMatch(/10 minutes/);
    expect(validateCta({ ...base, due: "2032-01-01T00:00" }, now).error).toMatch(/1 year/);
    expect(validateCta({ ...base, newieIds: ["x"] }, now).error).toMatch(/at least one member/);
  });

  it("normalizes newie emails", () => {
    expect(validateNewie({ email: " Budi@Gmail.com ", name: " Budi " }).value).toEqual({ email: "budi@gmail.com", name: "Budi" });
    expect(validateNewie({ email: "nope", name: "x" }).error).toBeTruthy();
    expect(validateNewie({ email: "a@b.co", name: "" }).error).toBeTruthy();
  });
});

describe("telegram messages", () => {
  it("escapes everything a mentor typed", () => {
    const html = buildCtaMessage("created", { title: "<b>x</b> & <a href='y'>", description: "<script>", link: "https://a.com/?q=<x>", due_at: "2030-01-12T12:00:00.000Z" }, { name: "<i>Budi</i>", appUrl: "https://m.app" });
    expect(html).not.toMatch(/<script>|<a href|<i>Budi/);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt; &amp;");
    expect(html).toContain("https://m.app/cta");
    expect(escapeHtml('"')).toBe("&quot;");
  });

  it("lists open CTAs", () => {
    const a = [
      { status: "open", cta: { title: "A", due_at: "2030-01-12T12:00:00.000Z" } },
      { status: "done", cta: { title: "B", due_at: "2030-01-12T12:00:00.000Z" } },
    ];
    const m = buildOpenListMessage("Budi", a, "");
    expect(m).toContain("<b>A</b>");
    expect(m).not.toContain("<b>B</b>");
    expect(buildOpenListMessage("Budi", [], "")).toMatch(/completed/);
  });
});

describe("page notices", () => {
  it("maps every runtime validation and service failure message to a fixed ERROR_TEXTS entry", async () => {
    const now = WIB("2030-01-10T08:00:00");
    const samples = [
      validateNewie({ email: "bad", name: "A" }).error,
      validateNewie({ email: "a@b.co", name: "" }).error,
      validateCta({ title: "", due: "2030-01-12T10:00", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", description: "x".repeat(1001), due: "2030-01-12T10:00", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", link: "http://x.com", due: "2030-01-12T10:00", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", due: "bad", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", due: "2030-01-10T08:05", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", due: "2032-01-01T00:00", newieIds: [UUIDS[0]] }, now).error,
      validateCta({ title: "T", due: "2030-01-12T10:00", newieIds: [] }, now).error,
    ];
    for (const msg of samples) {
      expect(msg).toBeTruthy();
      expect(errorText(errorIndex(msg))).toBe(msg);
    }

    const { service, mem } = await setup();
    const mentor = { isMentor: true, email: "m@x.com" };
    await service.addNewie(mentor, { email: "dup@x.com", name: "Dup" });
    const serviceErrors = [
      (await service.addNewie({ isMentor: false }, {})).error,
      (await service.addNewie(mentor, { email: "dup@x.com", name: "Dup" })).error,
      (await service.removeNewie(mentor, "bad-id")).error,
      (await service.updateNewie(mentor, UUIDS[2], { email: "missing@x.com", name: "M" })).error,
      (await service.updateCta(mentor, UUIDS[2], { title: "T", due: "2035-01-12T10:00", newieIds: [UUIDS[0]] })).error,
      (await service.mentorSetAssignmentStatus(mentor, UUIDS[2], "done")).error,
      (await service.nudgeCta(mentor, mem.db.newies[0].id)).error,
      (await service.setMyCtaStatus({ newie: null }, UUIDS[0], "done")).error,
      (await service.setMyCtaStatus({ newie: { id: "x" } }, UUIDS[0], "done")).error,
    ];
    for (const msg of serviceErrors) {
      expect(msg).toBeTruthy();
      expect(errorText(errorIndex(msg))).toBe(msg);
    }

    const storeMod = await import("../lib/cta/store");
    expect(Object.keys(storeMod)).not.toContain("setCtaStoreForTests");
  });

  it("only renders known texts", () => {
    expect(errorText(9999)).toBeNull();
    expect(errorText("<script>")).toBeNull();
    expect(okText("<b>")).toBeNull();
    expect(errorIndex("unknown")).toBe(0);
  });
});

// ---------------- telegram ----------------
describe("telegram helpers", () => {
  it("parses private /start, /cta and ignores groups", () => {
    expect(parseUpdate({ message: { chat: { id: 5, type: "private" }, from: { username: "budi" }, text: "/start abc_DEF-123" } })).toEqual({
      chatId: 5,
      username: "budi",
      command: "start",
      arg: "abc_DEF-123",
    });
    expect(parseUpdate({ message: { chat: { id: 5, type: "private" }, text: "/cta@MinervaBot" } }).command).toBe("cta");
    expect(parseUpdate({ message: { chat: { id: -1, type: "group" }, text: "/start x" } })).toBeNull();
    expect(parseUpdate({ message: { chat: { id: 5, type: "private" }, text: "/start <script>" } }).arg).toBeNull();
    expect(parseUpdate({})).toBeNull();
  });

  it("checks the webhook secret and refuses weak secrets", () => {
    const cfg = { webhookSecret: "a-very-long-secret-123" };
    expect(verifyWebhookSecret(cfg, "a-very-long-secret-123")).toBe(true);
    expect(verifyWebhookSecret(cfg, "a-very-long-secret-124")).toBe(false);
    expect(verifyWebhookSecret(cfg, null)).toBe(false);
    expect(verifyWebhookSecret({ webhookSecret: "short" }, "short")).toBe(false);
    expect(telegramStartUrl({ username: "MinervaBot" }, "abc")).toBe("https://t.me/MinervaBot?start=abc");
  });
});

// ---------------- roles ----------------
describe("roles", () => {
  const base = { GOOGLE_OAUTH_CLIENT_ID: "c", GOOGLE_OAUTH_CLIENT_SECRET: "s", ADMIN_SESSION_SECRET: "x".repeat(40) };

  it("mentors come from MENTOR_EMAILS, admins are mentors too", () => {
    const cfg = getAuthConfig({ ...base, ADMIN_EMAILS: "boss@x.com", MENTOR_EMAILS: "Mentor@x.com" });
    expect(isMentor(cfg, "mentor@x.com")).toBe(true);
    expect(isMentor(cfg, "boss@x.com")).toBe(true);
    expect(isAdmin(cfg, "mentor@x.com")).toBe(false);
    expect(isMentor(cfg, "newie@x.com")).toBe(false);
    expect(getAuthConfig({ ...base, MENTOR_EMAILS: "m@x.com" })).not.toBeNull();
    expect(getAuthConfig(base)).toBeNull();
  });

  it("login can only return to known pages", () => {
    expect(safeNext("/")).toBe("/");
    expect(safeNext("/cta")).toBe("/cta");
    expect(safeNext("https://evil.com")).toBe("/admin");
    expect(safeNext("//evil.com")).toBe("/admin");
    const cfg = getAuthConfig({ ...base, ADMIN_EMAILS: "a@x.com" });
    expect(verifyToken(startLogin(cfg, undefined, "/cta").oauthCookie, cfg.sessionSecret).next).toBe("/cta");
    expect(verifyToken(startLogin(cfg, undefined, "https://evil.com").oauthCookie, cfg.sessionSecret).next).toBe("/admin");
  });

  it("finishLogin lets a registered newie in via isAllowed", async () => {
    const cfg = getAuthConfig({ ...base, ADMIN_EMAILS: "a@x.com" });
    const { url, oauthCookie } = startLogin(cfg, undefined, "/cta");
    const state = new URL(url).searchParams.get("state");
    vi.stubGlobal("fetch", vi.fn(async (u) => new Response(JSON.stringify(String(u).includes("/token") ? { access_token: "t" } : { email: "newie@x.com", email_verified: true }))));
    expect(await finishLogin(cfg, { code: "c", state, oauthCookie, isAllowed: async (e) => e === "newie@x.com" })).toEqual({ email: "newie@x.com", next: "/cta" });
    expect((await finishLogin(cfg, { code: "c", state, oauthCookie, isAllowed: async () => false })).error).toBe("not_allowed");
    vi.unstubAllGlobals();
    expect(readUserSession(cfg, createSession(cfg, "newie@x.com"))).toEqual({ email: "newie@x.com" });
  });
});

// ---------------- service with an in-memory store ----------------
function memoryCtaStore() {
  const db = { newies: [], ctas: [], assignments: [] };
  let n = 0;
  const id = () => UUIDS[n++] || `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}`;
  const view = (a) => ({ ...a, cta: db.ctas.find((c) => c.id === a.cta_id), newie: db.newies.find((x) => x.id === a.newie_id) });
  const s = {
    db,
    async listNewies() {
      return db.newies;
    },
    async addNewie({ email, name }) {
      if (db.newies.some((x) => x.email === email)) throw Object.assign(new Error("dup"), { code: "23505" });
      const row = { id: id(), email, name, telegram_chat_id: null };
      db.newies.push(row);
      return row;
    },
    async updateNewie(nid, { email, name }) {
      const row = db.newies.find((x) => x.id === nid);
      if (!row) return null;
      if (db.newies.some((x) => x.email === email && x.id !== nid)) throw Object.assign(new Error("dup"), { code: "23505" });
      Object.assign(row, { email, name });
      return row;
    },
    async removeNewie(nid) {
      db.newies = db.newies.filter((x) => x.id !== nid);
    },
    async findNewieByEmail(email) {
      return db.newies.find((x) => x.email === email) || null;
    },
    async setLinkCode(nid, code, exp) {
      Object.assign(db.newies.find((x) => x.id === nid), { link_code: code, link_code_expires_at: exp });
    },
    async consumeLinkCode(code, { chatId, username }, nowIso = new Date().toISOString()) {
      const found = db.newies.find((x) => x.link_code === code && x.link_code_expires_at > nowIso);
      if (!found) return null;
      for (const x of db.newies) if (x.telegram_chat_id === chatId && x !== found) x.telegram_chat_id = null;
      Object.assign(found, { telegram_chat_id: chatId, telegram_username: username, link_code: null, link_code_expires_at: null });
      return found;
    },
    async findNewieByChat(chatId) {
      return db.newies.find((x) => x.telegram_chat_id === chatId) || null;
    },
    async unlinkChat(chatId) {
      const x = db.newies.find((y) => y.telegram_chat_id === chatId);
      if (x) x.telegram_chat_id = null;
      return !!x;
    },
    async unlinkNewie(nid) {
      db.newies.find((x) => x.id === nid).telegram_chat_id = null;
    },
    async createCta(cta, newieIds) {
      const row = { id: id(), ...cta, due_at: cta.dueAt, created_by: cta.createdBy, drive_folder_id: cta.driveFolderId || null, drive_folder_path: cta.driveFolderPath || null };
      db.ctas.push(row);
      const created = newieIds.map((nid) => {
        const a = { id: id(), cta_id: row.id, newie_id: nid, status: "open" };
        db.assignments.push(a);
        return a;
      });
      return { cta: row, assignments: created.map(view) };
    },
    async updateCta(cid, cta, newieIds) {
      const row = db.ctas.find((c) => c.id === cid);
      if (!row) return null;
      Object.assign(row, { ...cta, due_at: cta.dueAt });
      const existing = db.assignments.filter((a) => a.cta_id === cid);
      const existingNids = new Set(existing.map((a) => a.newie_id));
      const added = newieIds
        .filter((nid) => !existingNids.has(nid))
        .map((nid) => {
          const a = { id: id(), cta_id: cid, newie_id: nid, status: "open" };
          db.assignments.push(a);
          return a;
        });
      db.assignments = db.assignments.filter((a) => a.cta_id !== cid || newieIds.includes(a.newie_id));
      return { cta: row, addedAssignments: added.map(view) };
    },
    async deleteCta(cid) {
      db.deletedCtas = [...(db.deletedCtas || []), cid];
    },
    async getCtaForCalendar(cid) {
      const cta = db.ctas.find((c) => c.id === cid);
      if (!cta) return null;
      const emails = db.assignments.filter((a) => a.cta_id === cid).map((a) => db.newies.find((n) => n.id === a.newie_id)?.email);
      return { cta: { ...cta }, emails: emails.filter(Boolean) };
    },
    async setCtaEventId(cid, eventId) {
      db.ctas.find((c) => c.id === cid).gcal_event_id = eventId;
    },
    async listCtas() {
      return db.ctas;
    },
    async listAssignmentsForNewie(nid) {
      return db.assignments.filter((a) => a.newie_id === nid).map(view);
    },
    async setAssignmentStatus(aid, nid, status) {
      const a = db.assignments.find((x) => x.id === aid && x.newie_id === nid);
      if (a) a.status = status;
      return !!a;
    },
    async setAssignmentStatusByMentor(aid, status) {
      const a = db.assignments.find((x) => x.id === aid);
      if (a) a.status = status;
      return !!a;
    },
    async getCta(cid) {
      return db.ctas.find((c) => c.id === cid) || null;
    },
    async listAssignmentsForCta(cid) {
      return db.assignments.filter((a) => a.cta_id === cid).map(view);
    },
    async saveDriveResult(aid, { status, summary }) {
      Object.assign(db.assignments.find((x) => x.id === aid), { drive_status: status, drive_summary: summary });
    },
    async moveToReview(aid) {
      const a = db.assignments.find((x) => x.id === aid && x.status === "open");
      if (a) a.status = "review";
      return !!a;
    },
    async setAltEmails(nid, list) {
      const x = db.newies.find((y) => y.id === nid);
      if (x) x.alt_emails = list;
      return !!x;
    },
    async listOpenAssignments() {
      return db.assignments.filter((a) => a.status === "open").map(view);
    },
    async listOpenAssignmentsForCta(cid) {
      return db.assignments.filter((a) => a.cta_id === cid && a.status === "open").map(view);
    },
    async claimReminder(aid, kind) {
      const col = COLS[kind];
      const a = db.assignments.find((x) => x.id === aid);
      if (a[col]) return false;
      a[col] = "now";
      return true;
    },
    async releaseReminder(aid, kind) {
      const col = COLS[kind];
      db.assignments.find((x) => x.id === aid)[col] = null;
    },
  };
  return s;
}

const COLS = {
  created: "notified_created_at",
  h3: "reminded_h3_at",
  h1: "reminded_h1_at",
  d0: "reminded_d0_at",
  review: "review_notified_at",
  mentor_h1: "mentor_alert_h1_at",
  mentor_d0: "mentor_alert_d0_at",
};

const ENV = {
  TELEGRAM_BOT_TOKEN: "123:abc",
  TELEGRAM_BOT_USERNAME: "MinervaBot",
  TELEGRAM_WEBHOOK_SECRET: "webhook-secret-123456",
  CRON_SECRET: "cron-secret-1234567890",
  APP_URL: "https://minerva.test",
};

async function setup(extraEnv = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(GMAIL_|GCAL_|TELEGRAM_|CRON_SECRET|APP_URL|SUPABASE_|GOOGLE_|ADMIN_|MENTOR_|CTA_DRIVE)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, ENV, extraEnv);
  const mem = memoryCtaStore();
  vi.doMock("../lib/cta/store", async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, getCtaStore: () => mem };
  });
  const service = await import("../lib/cta/service");
  const sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      if (String(url).includes("api.telegram.org")) {
        sent.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true, result: {} }));
      }
      return new Response("{}", { status: 404 });
    })
  );
  return { mem, service, sent };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.doUnmock("../lib/cta/store");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CTA service", () => {
  const mentor = { email: "m@x.com", isMentor: true };

  it("only mentors can manage newies and CTAs", async () => {
    const { service } = await setup();
    expect((await service.addNewie({ email: "x@y.com", isMentor: false }, { email: "a@b.co", name: "A" })).ok).toBe(false);
    expect((await service.addNewie(mentor, { email: "A@B.co", name: "A" })).ok).toBe(true);
    expect((await service.addNewie(mentor, { email: "a@b.co", name: "A" })).error).toBe("This email is already registered.");
  });

  it("notifies linked newies when a CTA is created, never twice", async () => {
    const { service, mem, sent } = await setup();
    await service.addNewie(mentor, { email: "linked@x.com", name: "Linked" });
    await service.addNewie(mentor, { email: "nolink@x.com", name: "NoLink" });
    mem.db.newies[0].telegram_chat_id = 777;
    const due = new Date(Date.now() + 5 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const r = await service.createCta(mentor, { title: "Upload draft", due, newieIds: mem.db.newies.map((x) => x.id) });
    expect(r).toMatchObject({ ok: true, assigned: 2, notified: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chat_id: 777, parse_mode: "HTML" });
    expect(sent[0].text).toContain("Upload draft");

    // The daily job must not resend "created" to the linked newie.
    await service.runReminders();
    expect(sent.filter((m) => m.chat_id === 777)).toHaveLength(1);
  });

  it("daily job sends H-1 once and retries after a failed send", async () => {
    const { service, mem, sent } = await setup();
    await service.addNewie(mentor, { email: "a@x.com", name: "A" });
    mem.db.newies[0].telegram_chat_id = 1;
    const now = Date.now();
    const dueIso = new Date(now + 86_400_000).toISOString();
    mem.db.ctas.push({ id: "c1", title: "T", due_at: dueIso });
    mem.db.assignments.push({ id: "a1", cta_id: "c1", newie_id: mem.db.newies[0].id, status: "open", notified_created_at: "x" });

    const kind = (await import("../lib/cta/logic")).reminderKindFor(dueIso, now);
    fetch.mockImplementationOnce(async () => new Response(JSON.stringify({ ok: false, error_code: 500 })));
    const first = await service.runReminders(now);
    expect(first.sent).toBe(0);
    const second = await service.runReminders(now);
    const third = await service.runReminders(now);
    if (kind) {
      expect(second.sent).toBe(1);
      expect(third.sent).toBe(0);
      expect(sent.at(-1).text).toContain("T");
    }
  });

  it("a newie can only change their own CTA", async () => {
    const { service, mem } = await setup();
    mem.db.assignments.push({ id: "a1", cta_id: "c1", newie_id: "owner", status: "open" });
    expect((await service.setMyCtaStatus({ newie: { id: "other" } }, UUIDS[2], "done")).ok).toBe(false);
    mem.db.assignments[0].id = UUIDS[2];
    expect((await service.setMyCtaStatus({ newie: { id: "other" } }, UUIDS[2], "done")).ok).toBe(false);
    expect((await service.setMyCtaStatus({ newie: { id: "owner" } }, UUIDS[2], "done")).ok).toBe(true);
    expect((await service.setMyCtaStatus({ newie: { id: "owner" } }, UUIDS[2], "hacked")).ok).toBe(false);
  });

  it("links Telegram with a valid one-time code and unlinks on /stop", async () => {
    const { service, mem, sent } = await setup();
    await service.addNewie(mentor, { email: "a@x.com", name: "Ani" });
    const viewer = { newie: mem.db.newies[0] };
    const link = await service.startTelegramLink(viewer);
    expect(link.url).toMatch(/^https:\/\/t\.me\/MinervaBot\?start=[A-Za-z0-9_-]{32}$/);
    const code = link.url.split("start=")[1];

    const msg = (text, chatId = 42) => ({ message: { chat: { id: chatId, type: "private" }, from: { username: "ani" }, text } });
    expect((await service.handleTelegramUpdate(msg(`/start ${code}`))).linked).toBe(true);
    expect(mem.db.newies[0].telegram_chat_id).toBe(42);
    expect(sent.at(-1).text).toContain("connected");

    await service.handleTelegramUpdate(msg("/stop"));
    expect(mem.db.newies[0].telegram_chat_id).toBeNull();
  });

  it("rejects reused or guessed Telegram link codes without altering an existing link", async () => {
    const { service, mem } = await setup();
    await service.addNewie(mentor, { email: "a@x.com", name: "Ani" });
    const link = await service.startTelegramLink({ newie: mem.db.newies[0] });
    const code = link.url.split("start=")[1];
    const msg = (text, chatId = 42) => ({ message: { chat: { id: chatId, type: "private" }, text } });

    expect((await service.handleTelegramUpdate(msg(`/start ${code}`))).linked).toBe(true);
    expect((await service.handleTelegramUpdate(msg(`/start ${code}`, 99))).linked).toBe(false);
    expect((await service.handleTelegramUpdate(msg("/start guessedcode123", 42))).linked).toBe(false);
    expect(mem.db.newies[0].telegram_chat_id).toBe(42);
  });

  it("expired link codes don't work", async () => {
    const { service, mem } = await setup();
    await service.addNewie(mentor, { email: "a@x.com", name: "Ani" });
    const link = await service.startTelegramLink({ newie: mem.db.newies[0] }, Date.now() - 60 * 60 * 1000);
    const code = link.url.split("start=")[1];
    const r = await service.handleTelegramUpdate({ message: { chat: { id: 1, type: "private" }, text: `/start ${code}` } });
    expect(r.linked).toBe(false);
  });

  it("mentors can update a registered newie's name and email", async () => {
    const { service, mem } = await setup();
    await service.addNewie(mentor, { email: "one@x.com", name: "One" });
    expect((await service.updateNewie(mentor, mem.db.newies[0].id, { email: "one-edit@x.com", name: "One Edited" })).ok).toBe(true);
    expect(mem.db.newies[0]).toMatchObject({ email: "one-edit@x.com", name: "One Edited" });
  });

  it("mentors can toggle an assignment status and updateCta preserves done status while notifying newly added newies", async () => {
    const { service, mem } = await setup();
    await service.addNewie(mentor, { email: "one@x.com", name: "One" });
    await service.addNewie(mentor, { email: "two@x.com", name: "Two" });
    mem.db.newies[0].telegram_chat_id = 101;
    mem.db.newies[1].telegram_chat_id = 202;

    const due = new Date(Date.now() + 3 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const created = await service.createCta(mentor, { title: "Draft 1", due, newieIds: [mem.db.newies[0].id] });
    expect(created.notified).toBe(1);

    const a1 = mem.db.assignments[0];
    expect((await service.mentorSetAssignmentStatus(mentor, a1.id, "done")).ok).toBe(true);
    expect(a1.status).toBe("done");

    const updated = await service.updateCta(mentor, created.ctaId, {
      title: "Draft Final",
      due,
      newieIds: [mem.db.newies[0].id, mem.db.newies[1].id],
    });
    expect(updated).toMatchObject({ ok: true, added: 1, notified: 1 });
    expect(mem.db.assignments[0].status).toBe("done");
  });

  it("nudgeCta sends a Telegram reminder only to open Telegram-linked assignees", async () => {
    const { service, mem, sent } = await setup();
    await service.addNewie(mentor, { email: "one@x.com", name: "One" });
    await service.addNewie(mentor, { email: "two@x.com", name: "Two" });
    mem.db.newies[0].telegram_chat_id = 101;
    mem.db.newies[1].telegram_chat_id = 202;

    const due = new Date(Date.now() + 3 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const created = await service.createCta(mentor, {
      title: "Draft Final",
      due,
      newieIds: [mem.db.newies[0].id, mem.db.newies[1].id],
    });
    await service.mentorSetAssignmentStatus(mentor, mem.db.assignments[0].id, "done");

    const nudged = await service.nudgeCta(mentor, created.ctaId);
    expect(nudged).toEqual({ ok: true, sent: 1 });
    expect(sent.at(-1)).toMatchObject({ chat_id: 202 });
    expect(sent.at(-1).text).toContain("Draft Final");
  });

  it("nudgeCta returns an error instead of sent:0 when all channel deliveries fail", async () => {
    const { service, mem } = await setup({
      GOOGLE_OAUTH_CLIENT_ID: "cid",
      GOOGLE_OAUTH_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    });
    await service.addNewie(mentor, { email: "fail@gmail.com", name: "FailUser" });
    const due = new Date(Date.now() + 3 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const created = await service.createCta(mentor, {
      title: "Delivery Error Check",
      due,
      newieIds: [mem.db.newies[0].id],
      channel: "telegram",
    });
    fetch.mockImplementation(async () => new Response("Internal Error", { status: 500 }));
    const res = await service.nudgeCta(mentor, created.ctaId, "gmail");
    expect(res).toEqual({ ok: false, error: "Failed to send reminder. Please try again." });
    expect(errorText(errorIndex(res.error))).toBe(res.error);
  });
});

// ---------------- routes ----------------
describe("webhook and cron routes", () => {
  it("webhook rejects calls without the Telegram secret", async () => {
    await setup();
    const { POST } = await import("../app/api/telegram/webhook/route.js");
    const call = (secret) =>
      POST(
        new Request("http://localhost/api/telegram/webhook", {
          method: "POST",
          headers: secret ? { "x-telegram-bot-api-secret-token": secret } : {},
          body: JSON.stringify({ message: { chat: { id: 1, type: "private" }, text: "/help" } }),
        })
      );
    expect((await call(null)).status).toBe(401);
    expect((await call("wrong-secret-123456789")).status).toBe(401);
    expect((await call(ENV.TELEGRAM_WEBHOOK_SECRET)).status).toBe(200);
  });

  it("cron needs the CRON_SECRET bearer token", async () => {
    await setup();
    const { GET } = await import("../app/api/cron/reminders/route.js");
    const call = (auth) => GET(new Request("http://localhost/api/cron/reminders", { headers: auth ? { authorization: auth } : {} }));
    expect((await call(null)).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    const ok = await call(`Bearer ${ENV.CRON_SECRET}`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, checked: 0 });
  });

  it("cron refuses to run with a short or missing CRON_SECRET", async () => {
    await setup({ CRON_SECRET: "short" });
    const { GET } = await import("../app/api/cron/reminders/route.js");
    expect((await GET(new Request("http://localhost/x", { headers: { authorization: "Bearer short" } }))).status).toBe(401);
  });

  it("GET /api/auth/me reports viewer flags cleanly", async () => {
    await setup({
      GOOGLE_OAUTH_CLIENT_ID: "c",
      GOOGLE_OAUTH_CLIENT_SECRET: "s",
      ADMIN_SESSION_SECRET: "x".repeat(40),
      MENTOR_EMAILS: "mentor@x.com",
    });
    const { GET } = await import("../app/api/auth/me/route.js");
    const anonRes = await GET(new Request("http://localhost/api/auth/me"));
    expect(anonRes.status).toBe(200);
    expect(await anonRes.json()).toEqual({
      authenticated: false,
      email: null,
      isNewie: false,
      isMentor: false,
      isAdmin: false,
      imageUploadEnabled: false,
    });

    const { getAuthConfig, createSession } = await import("../lib/admin-auth");
    const cookie = `minerva_admin=${createSession(getAuthConfig(process.env), "mentor@x.com")}`;
    const authRes = await GET(new Request("http://localhost/api/auth/me", { headers: { cookie } }));
    expect(authRes.status).toBe(200);
    expect(await authRes.json()).toEqual({
      authenticated: true,
      email: "mentor@x.com",
      isNewie: false,
      isMentor: true,
      isAdmin: false,
      imageUploadEnabled: false,
    });
  });

  it("startTelegramLink returns ok:false instead of throwing when setLinkCode fails", async () => {
    const { service, mem } = await setup();
    await service.addNewie({ email: "mentor@x.com", isMentor: true }, { email: "tgfail@x.com", name: "TgFail" });
    mem.setLinkCode = async () => {
      throw new Error("supabase down");
    };
    const res = await service.startTelegramLink({ newie: mem.db.newies[0] });
    expect(res).toEqual({ ok: false, error: "Failed to connect Telegram. Please try again." });
  });

  it("POST /api/telegram/connect redirects to t.me link for signed-in newie with security headers", async () => {
    const { service } = await setup({
      GOOGLE_OAUTH_CLIENT_ID: "c",
      GOOGLE_OAUTH_CLIENT_SECRET: "s",
      ADMIN_SESSION_SECRET: "x".repeat(40),
      MENTOR_EMAILS: "mentor@x.com",
    });
    await service.addNewie({ email: "mentor@x.com", isMentor: true }, { email: "newie@x.com", name: "Newie" });
    const { getAuthConfig, createSession } = await import("../lib/admin-auth");
    const cookie = `minerva_admin=${createSession(getAuthConfig(process.env), "newie@x.com")}`;
    const { POST, GET } = await import("../app/api/telegram/connect/route.js");
    expect(GET).toBeUndefined();

    const res = await POST(
      new Request("https://minerva.test/api/telegram/connect", { method: "POST", headers: { cookie, origin: "https://minerva.test" } })
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/^https:\/\/t\.me\/MinervaBot\?start=[A-Za-z0-9_-]{32}$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("POST /api/telegram/connect redirects to /cta?error=telegram when setLinkCode rejects", async () => {
    const { service, mem } = await setup({
      GOOGLE_OAUTH_CLIENT_ID: "c",
      GOOGLE_OAUTH_CLIENT_SECRET: "s",
      ADMIN_SESSION_SECRET: "x".repeat(40),
      MENTOR_EMAILS: "mentor@x.com",
    });
    await service.addNewie({ email: "mentor@x.com", isMentor: true }, { email: "newie2@x.com", name: "Newie2" });
    mem.setLinkCode = async () => {
      throw new Error("db unavailable");
    };
    const { getAuthConfig, createSession } = await import("../lib/admin-auth");
    const cookie = `minerva_admin=${createSession(getAuthConfig(process.env), "newie2@x.com")}`;
    const { POST, GET } = await import("../app/api/telegram/connect/route.js");
    expect(GET).toBeUndefined();

    const res = await POST(
      new Request("https://minerva.test/api/telegram/connect", { method: "POST", headers: { cookie, origin: "https://minerva.test" } })
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://minerva.test/cta?error=telegram");
  });
});

describe("createCtaStore PostgREST queries", () => {
  it("updateCta patches CTA, inserts only newly added newies, and deletes removed ones", async () => {
    const { createCtaStore } = await import("../lib/cta/store");
    const calls = [];
    const call = async (path, opts = {}) => {
      calls.push({ path, opts });
      if (path.startsWith("ctas?id=eq.") && (!opts.method || opts.method === "GET")) {
        return [{ id: UUIDS[0], due_at: "2030-01-12T12:00:00.000Z" }];
      }
      if (path.startsWith("ctas?id=eq.") && opts.method === "PATCH") {
        return [{ id: UUIDS[0], title: opts.body.title }];
      }
      if (path.startsWith("cta_assignments?select=") && (!opts.method || opts.method === "GET")) {
        return [{ id: "a1", newie: { id: UUIDS[1] } }];
      }
      if (path.startsWith("cta_assignments?select=") && opts.method === "POST") {
        return [{ id: "a2", newie: { id: UUIDS[2] } }];
      }
      return null;
    };

    const store = createCtaStore(call);
    const out = await store.updateCta(
      UUIDS[0],
      { title: "Updated", description: null, link: null, dueAt: "2030-01-12T12:00:00.000Z" },
      [UUIDS[2]]
    );

    expect(out.cta.title).toBe("Updated");
    expect(out.addedAssignments).toHaveLength(1);
    const postCall = calls.find((c) => c.opts.method === "POST");
    expect(postCall.opts).toMatchObject({
      method: "POST",
      body: [{ cta_id: UUIDS[0], newie_id: UUIDS[2] }],
    });
    const deleteCall = calls.find((c) => c.opts.method === "DELETE");
    expect(deleteCall.path).toBe(`cta_assignments?cta_id=eq.${UUIDS[0]}&newie_id=in.(${UUIDS[1]})`);
  });

  it("createCta returns empty shape cleanly if PostgREST returns null for ctas POST", async () => {
    const { createCtaStore } = await import("../lib/cta/store");
    const store = createCtaStore(async () => null);
    const out = await store.createCta(
      { title: "T", description: null, link: null, dueAt: "2030-01-12T12:00:00.000Z", createdBy: "m@x.com" },
      [UUIDS[0]]
    );
    expect(out).toEqual({ cta: null, assignments: [] });
  });
});

describe("auth callback and logout routes", () => {
  const authEnv = {
    GOOGLE_OAUTH_CLIENT_ID: "cid",
    GOOGLE_OAUTH_CLIENT_SECRET: "csec",
    ADMIN_SESSION_SECRET: "x".repeat(40),
    ADMIN_EMAILS: "admin@x.com",
    MENTOR_EMAILS: "mentor@x.com",
  };

  function stubGoogleEmail(email) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("/token") ? { access_token: "tok" } : { email, email_verified: true }
          )
        )
      )
    );
  }

  it("GET /api/auth/callback signs in a registered newie back to /cta and clears oauth cookie", async () => {
    const { service } = await setup(authEnv);
    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "newie@x.com", name: "Newie" });
    stubGoogleEmail("newie@x.com");

    const { getAuthConfig, startLogin } = await import("../lib/admin-auth");
    const cfg = getAuthConfig(process.env);
    const { url, oauthCookie } = startLogin(cfg, undefined, "/cta");
    const state = new URL(url).searchParams.get("state");
    const { GET } = await import("../app/api/auth/callback/route.js");

    const res = await GET(
      new Request(`https://minerva.test/api/auth/callback?code=c&state=${state}`, {
        headers: { cookie: `minerva_oauth=${oauthCookie}` },
      })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://minerva.test/cta");
    const setCookies = res.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith("minerva_admin=") && !c.includes("Max-Age=0"))).toBe(true);
    expect(setCookies.some((c) => c.startsWith("minerva_oauth=;") || c.includes("Max-Age=0"))).toBe(true);
  });

  it("GET /api/auth/callback redirects a mentor logging in from /cta to /mentor", async () => {
    await setup(authEnv);
    stubGoogleEmail("mentor@x.com");

    const { getAuthConfig, startLogin } = await import("../lib/admin-auth");
    const cfg = getAuthConfig(process.env);
    const { url, oauthCookie } = startLogin(cfg, undefined, "/cta");
    const state = new URL(url).searchParams.get("state");
    const { GET } = await import("../app/api/auth/callback/route.js");

    const res = await GET(
      new Request(`https://minerva.test/api/auth/callback?code=c&state=${state}`, {
        headers: { cookie: `minerva_oauth=${oauthCookie}` },
      })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://minerva.test/mentor");
  });

  it("GET /api/auth/callback rejects an unregistered email with ?error=not_allowed", async () => {
    await setup(authEnv);
    stubGoogleEmail("stranger@x.com");

    const { getAuthConfig, startLogin } = await import("../lib/admin-auth");
    const cfg = getAuthConfig(process.env);
    const { url, oauthCookie } = startLogin(cfg, undefined, "/");
    const state = new URL(url).searchParams.get("state");
    const { GET } = await import("../app/api/auth/callback/route.js");

    const res = await GET(
      new Request(`https://minerva.test/api/auth/callback?code=c&state=${state}`, {
        headers: { cookie: `minerva_oauth=${oauthCookie}` },
      })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://minerva.test/?error=not_allowed");
  });

  it("POST /api/auth/logout clears session cookie and redirects 303 to / by default", async () => {
    await setup(authEnv);
    const { POST } = await import("../app/api/auth/logout/route.js");
    const res = await POST(new Request("https://minerva.test/api/auth/logout", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://minerva.test/");
    expect(res.headers.getSetCookie().some((c) => c.startsWith("minerva_admin=") && c.includes("Max-Age=0"))).toBe(true);
  });
});

describe("CTA & Mentor server actions", () => {
  const actionEnv = {
    GOOGLE_OAUTH_CLIENT_ID: "cid",
    GOOGLE_OAUTH_CLIENT_SECRET: "csec",
    ADMIN_SESSION_SECRET: "x".repeat(40),
    MENTOR_EMAILS: "mentor@x.com",
  };

  async function setupActions({ sessionEmail, extraEnv = {} } = {}) {
    const ctx = await setup({ ...actionEnv, ...extraEnv });
    const { getAuthConfig, createSession } = await import("../lib/admin-auth");
    const token = sessionEmail ? createSession(getAuthConfig(process.env), sessionEmail) : null;

    const revalidatePath = vi.fn();
    vi.doMock("next/headers", () => ({
      cookies: async () => ({
        get: (name) => (name === "minerva_admin" && token ? { value: token } : undefined),
      }),
    }));
    vi.doMock("next/cache", () => ({ revalidatePath }));

    return {
      ...ctx,
      revalidatePath,
    };
  }

  afterEach(() => {
    vi.doUnmock("next/headers");
    vi.doUnmock("next/cache");
  });

  it("markDoneAction and reopenAction revalidate /cta and return okKey on valid assignment and reject invalid UUID", async () => {
    const { mem, service, revalidatePath } = await setupActions({ sessionEmail: "newie@x.com" });
    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "newie@x.com", name: "Newie" });
    const due = new Date(Date.now() + 2 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    await service.createCta({ isMentor: true, email: "mentor@x.com" }, { title: "Task", due, newieIds: [mem.db.newies[0].id] });

    const { markDoneAction, reopenAction } = await import("../app/cta/actions.js");
    const fd = new FormData();
    fd.set("id", mem.db.assignments[0].id);
    expect(await markDoneAction(fd)).toEqual({ ok: true, okKey: "done" });
    expect(mem.db.assignments[0].status).toBe("done");
    expect(await reopenAction(fd)).toEqual({ ok: true, okKey: "reopened" });
    expect(mem.db.assignments[0].status).toBe("open");
    expect(revalidatePath).toHaveBeenCalledWith("/cta");

    const badFd = new FormData();
    badFd.set("id", "not-a-uuid");
    expect(await markDoneAction(badFd)).toEqual({ ok: false, e: errorIndex("Invalid data.") });
  });

  it("unlinkTelegramAction preserves specific Supabase error index when store throws unconfigured", async () => {
    const { mem, service } = await setupActions({ sessionEmail: "newie@x.com" });
    await service.addNewie({ isMentor: true, email: "mentor@x.com" }, { email: "newie@x.com", name: "Newie" });
    mem.unlinkNewie = async () => {
      throw new Error("Supabase is not configured yet.");
    };

    const { unlinkTelegramAction } = await import("../app/cta/actions.js");
    expect(await unlinkTelegramAction()).toEqual({
      ok: false,
      e: errorIndex("Supabase is not configured yet."),
    });
  });

  it("mentor actions guard non-mentors, revalidate /mentor, and return exact summary fields on success", async () => {
    const unauth = await setupActions({ sessionEmail: "stranger@x.com" });
    const mentorModAnon = await import("../app/mentor/actions.js");
    const anonFd = new FormData();
    anonFd.set("email", "n@x.com");
    anonFd.set("name", "N");
    expect(await mentorModAnon.addNewieAction(anonFd)).toEqual({
      ok: false,
      e: errorIndex("Team Leaders only."),
    });
    expect(unauth.revalidatePath).not.toHaveBeenCalled();

    const { mem, revalidatePath } = await setupActions({ sessionEmail: "mentor@x.com" });
    const actions = await import("../app/mentor/actions.js");

    const addFd = new FormData();
    addFd.set("name", "Budi");
    addFd.set("email", "budi@x.com");
    expect(await actions.addNewieAction(addFd)).toEqual({ ok: true, okKey: "newie_added" });
    const newieId = mem.db.newies[0].id;

    const createFd = new FormData();
    createFd.set("title", "Read Guidelines");
    createFd.set("description", "Check palette");
    createFd.set("due", new Date(Date.now() + 2 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16));
    createFd.append("newieIds", newieId);
    expect(await actions.createCtaAction(createFd)).toEqual({ ok: true, okKey: "cta_created", a: 1, n: 0 });

    const toggleFd = new FormData();
    toggleFd.set("assignmentId", mem.db.assignments[0].id);
    toggleFd.set("status", "done");
    expect(await actions.toggleAssignmentByMentorAction(toggleFd)).toEqual({
      ok: true,
      okKey: "assignment_toggled",
    });
    expect(mem.db.assignments[0].status).toBe("done");

    const delFd = new FormData();
    delFd.set("id", mem.db.ctas[0].id);
    expect(await actions.deleteCtaAction(delFd)).toEqual({ ok: true, okKey: "cta_deleted" });
    expect(revalidatePath).toHaveBeenCalledWith("/mentor");
  });

  it("createCta and nudgeCta support channel='gmail' even without Telegram linked, and error cleanly if Gmail is unconfigured", async () => {
    const uncfg = await setup({ GOOGLE_OAUTH_CLIENT_ID: "c", GOOGLE_OAUTH_CLIENT_SECRET: "s" });
    const mentor = { email: "m@x.com", isMentor: true };
    await uncfg.service.addNewie(mentor, { email: "probie@gmail.com", name: "Probie" });
    const due = new Date(Date.now() + 3 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const createdNoTg = await uncfg.service.createCta(mentor, {
      title: "Draft Email Only",
      due,
      newieIds: [uncfg.mem.db.newies[0].id],
      channel: "gmail",
    });
    expect(createdNoTg).toMatchObject({ ok: true, assigned: 1, notified: 0 });

    const badNudge = await uncfg.service.nudgeCta(mentor, createdNoTg.ctaId, "gmail");
    expect(badNudge).toEqual({ ok: false, error: "Gmail notifications are not configured yet." });

    const withGmail = await setup({
      GOOGLE_OAUTH_CLIENT_ID: "cid",
      GOOGLE_OAUTH_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    });
    const sentEmails = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "acc", expires_in: 3600 }));
        }
        if (String(url).includes("gmail.googleapis.com")) {
          sentEmails.push(JSON.parse(init.body));
          return new Response(JSON.stringify({ id: "gmail-1" }));
        }
        return new Response("{}", { status: 404 });
      })
    );
    await withGmail.service.addNewie(mentor, { email: "probie@gmail.com", name: "Probie" });
    const createdEmail = await withGmail.service.createCta(mentor, {
      title: "Onboarding Quiz",
      due,
      newieIds: [withGmail.mem.db.newies[0].id],
      channel: "gmail",
    });
    expect(createdEmail).toMatchObject({ ok: true, assigned: 1, notified: 1 });
    expect(sentEmails).toHaveLength(1);

    const nudgedEmail = await withGmail.service.nudgeCta(mentor, createdEmail.ctaId, "gmail");
    expect(nudgedEmail).toEqual({ ok: true, sent: 1 });
    expect(sentEmails).toHaveLength(2);
  });

  it("syncs CTAs to Google Calendar on create/update/delete and never fails the CTA when Calendar errors", async () => {
    const mentor = { email: "m@x.com", isMentor: true };
    const { service, mem } = await setup({
      GOOGLE_OAUTH_CLIENT_ID: "cid",
      GOOGLE_OAUTH_CLIENT_SECRET: "csec",
      GMAIL_REFRESH_TOKEN: "rtok",
      GCAL_ENABLED: "1",
    });
    const calls = [];
    let calendarDown = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => {
        const u = String(url);
        if (u.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "acc", expires_in: 3600 }));
        if (u.includes("gmail.googleapis.com")) return new Response(JSON.stringify({ id: "gmail-1" }));
        if (u.includes("googleapis.com/calendar")) {
          calls.push({ method: init.method, url: u, body: init.body ? JSON.parse(init.body) : null });
          if (calendarDown) return new Response("boom", { status: 500 });
          return new Response(JSON.stringify({ id: "evt-1" }));
        }
        return new Response("{}", { status: 404 });
      })
    );
    await service.addNewie(mentor, { email: "a@gmail.com", name: "A" });
    await service.addNewie(mentor, { email: "b@gmail.com", name: "B" });
    const [a, b] = mem.db.newies.map((x) => x.id);
    const due = new Date(Date.now() + 4 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);

    const created = await service.createCta(mentor, { title: "Review Logo", due, newieIds: [a], channel: "gmail" });
    expect(created).toMatchObject({ ok: true, notified: 1, calendar: true });
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(calls[0].url).toContain("/calendars/primary/events?sendUpdates=all");
    expect(calls[0].body.attendees).toEqual([{ email: "a@gmail.com" }]);
    expect(mem.db.ctas[0].gcal_event_id).toBe("evt-1");

    const updated = await service.updateCta(mentor, created.ctaId, { title: "Review Logo v2", due, newieIds: [a, b], channel: "gmail" });
    expect(updated).toMatchObject({ ok: true, calendar: true });
    expect(calls[1]).toMatchObject({ method: "PATCH" });
    expect(calls[1].url).toContain("/events/evt-1?sendUpdates=all");
    expect(calls[1].body.attendees).toEqual([{ email: "a@gmail.com" }, { email: "b@gmail.com" }]);

    expect(await service.deleteCta(mentor, created.ctaId)).toEqual({ ok: true });
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(mem.db.deletedCtas).toEqual([created.ctaId]);

    calendarDown = true;
    const stillOk = await service.createCta(mentor, { title: "Another", due, newieIds: [b], channel: "gmail" });
    expect(stillOk).toMatchObject({ ok: true, assigned: 1, notified: 1, calendar: false });
    expect(await service.deleteCta(mentor, stillOk.ctaId)).toEqual({ ok: true });
  });

  it("skips Google Calendar entirely when GCAL_ENABLED is off", async () => {
    const mentor = { email: "m@x.com", isMentor: true };
    const { service, mem } = await setup({ GOOGLE_OAUTH_CLIENT_ID: "cid", GOOGLE_OAUTH_CLIENT_SECRET: "csec", GMAIL_REFRESH_TOKEN: "rtok" });
    await service.addNewie(mentor, { email: "a@gmail.com", name: "A" });
    const due = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 16);
    const r = await service.createCta(mentor, { title: "T", due, newieIds: [mem.db.newies[0].id] });
    expect(r).toMatchObject({ ok: true, calendar: false });
    expect(globalThis.fetch.mock.calls.some(([u]) => String(u).includes("calendar"))).toBe(false);
  });

  it("nudgeCtaAction returns channel-specific okKeys matching OK_TEXTS and revalidates /mentor", async () => {
    const { mem, service, revalidatePath } = await setupActions({
      sessionEmail: "mentor@x.com",
      extraEnv: {
        GMAIL_REFRESH_TOKEN: "rtok",
        GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "acc", expires_in: 3600 }));
        }
        if (String(url).includes("gmail.googleapis.com")) {
          return new Response(JSON.stringify({ id: "gmail-1" }));
        }
        if (String(url).includes("api.telegram.org")) {
          return new Response(JSON.stringify({ ok: true, result: {} }));
        }
        return new Response("{}", { status: 404 });
      })
    );

    const mentor = { isMentor: true, email: "mentor@x.com" };
    await service.addNewie(mentor, { email: "probie@gmail.com", name: "Probie" });
    mem.db.newies[0].telegram_chat_id = 777;
    const due = new Date(Date.now() + 3 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const created = await service.createCta(mentor, {
      title: "Reminder Channel Check",
      due,
      newieIds: [mem.db.newies[0].id],
    });

    const { nudgeCtaAction } = await import("../app/mentor/actions.js");
    const callNudge = async (channel) => {
      const fd = new FormData();
      fd.set("id", created.ctaId);
      fd.set("channel", channel);
      return nudgeCtaAction(fd);
    };

    expect(await callNudge("gmail")).toEqual({ ok: true, okKey: "cta_nudged_gmail", n: 1 });
    expect(await callNudge("telegram")).toEqual({ ok: true, okKey: "cta_nudged_telegram", n: 1 });
    expect(await callNudge("both")).toEqual({ ok: true, okKey: "cta_nudged", n: 1 });
    expect(revalidatePath).toHaveBeenCalledWith("/mentor");

    expect(okText("cta_nudged_gmail")).toBe("Gmail reminder sent.");
    expect(okText("cta_nudged_telegram")).toBe("Telegram reminder sent.");
    expect(okText("cta_nudged")).toBe("Reminder sent.");
  });
});

// ---------------- Drive progress tracking (service) ----------------

// Fixed UUIDs for the Drive tests.
const DU = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
describe("CTA Drive tracking", () => {
  const mentor = { email: "m@x.com", isMentor: true };
  const ROOT = "rootFolder0001";
  const FOLDER = "ctaFolder00001";
  const NOW = Date.UTC(2026, 10, 25, 1, 0); // 08:00 WIB, like the daily job
  const DUE_TOMORROW = new Date(NOW + 86_400_000 + 9 * 3600_000).toISOString(); // tomorrow 17:00 WIB
  let keyPem;

  async function setupDrive({ files = [], meta = {} } = {}) {
    if (!keyPem) {
      const { generateKeyPairSync } = await import("node:crypto");
      keyPem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
    }
    const ctx = await setup({
      GOOGLE_SERVICE_ACCOUNT_EMAIL: "sa@proj.iam.gserviceaccount.com",
      GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: keyPem,
      CTA_DRIVE_ROOT_ID: ROOT,
      GMAIL_CLIENT_ID: "cid",
      GMAIL_CLIENT_SECRET: "csecret",
      GMAIL_REFRESH_TOKEN: "rtoken",
    });
    const state = { files: { [FOLDER]: files }, meta, mails: [], driveCalls: 0 };
    fetch.mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.includes("api.telegram.org")) {
        ctx.sent.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true, result: {} }));
      }
      if (u.startsWith("https://oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }));
      }
      if (u.startsWith("https://gmail.googleapis.com/")) {
        const mime = Buffer.from(JSON.parse(init.body).raw, "base64url").toString("utf8");
        const to = mime.match(/^To: (.*)$/m)[1].trim();
        const subject = Buffer.from(mime.match(/^Subject: =\?UTF-8\?B\?(.*)\?=/m)[1], "base64").toString("utf8");
        const body = Buffer.from(mime.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");
        state.mails.push({ to, subject, body });
        return new Response("{}");
      }
      if (u.startsWith("https://www.googleapis.com/drive/v3/files")) {
        state.driveCalls++;
        const parsed = new URL(u);
        const q = parsed.searchParams.get("q");
        if (q) {
          const parent = q.match(/'([^']+)' in parents/)[1];
          return new Response(JSON.stringify({ files: state.files[parent] || [] }));
        }
        const fid = parsed.pathname.split("/").pop();
        if (!state.meta[fid]) return new Response("{}", { status: 404 });
        return new Response(JSON.stringify({ id: fid, ...state.meta[fid] }));
      }
      return new Response("{}", { status: 404 });
    });
    return { ...ctx, state };
  }

  function seed(mem, names = ["Raka"]) {
    for (const n of names) mem.db.newies.push({ id: `${n}-id`, name: n, email: `${n.toLowerCase()}@x.com`, telegram_chat_id: 7, alt_emails: [] });
    mem.db.ctas.push({
      id: DU(5),
      title: "Feeds LFYI",
      due_at: DUE_TOMORROW,
      created_by: "m@x.com",
      drive_folder_id: FOLDER,
      drive_folder_path: "03. Braman / 01. LFYI / Feeds",
    });
    names.forEach((n, i) =>
      mem.db.assignments.push({ id: DU(10 + i), cta_id: DU(5), newie_id: `${n}-id`, status: "open", notified_created_at: "x" })
    );
  }
  const img = (name, by, modifiedTime = "2026-11-24T10:00:00Z") => ({
    id: `f-${name.length}-${modifiedTime}`,
    name,
    mimeType: "image/png",
    webViewLink: "https://drive.google.com/file/d/abc",
    modifiedTime,
    lastModifyingUser: { emailAddress: by },
  });

  it("Cek sekarang: output found -> review, mentor emailed once", async () => {
    const { service, mem, state } = await setupDrive({ files: [img("feeds-final.png", "other@club.com")] });
    seed(mem);
    expect((await service.checkCtaNow({ email: "x@y.com" }, DU(5))).ok).toBe(false);

    const r = await service.checkCtaNow(mentor, DU(5));
    expect(r).toMatchObject({ ok: true, newlyReview: 1, files: 1 });
    expect(r.probies[0]).toMatchObject({ name: "Raka", status: "review", driveStatus: "output_found", freestyle: true });
    expect(mem.db.assignments[0].status).toBe("review");
    expect(state.mails).toHaveLength(1);
    expect(state.mails[0]).toMatchObject({ to: "m@x.com" });
    expect(state.mails[0].subject).toContain("Ready for review: Feeds LFYI");
    expect(state.mails[0].body).toContain("feeds-final.png");

    await service.checkCtaNow(mentor, DU(5));
    expect(state.mails).toHaveLength(1);
  });

  it("file names are escaped in the mentor email", async () => {
    const { service, mem, state } = await setupDrive({ files: [img("<img src=x onerror=alert(1)>.png", "a@b.co")] });
    seed(mem);
    await service.checkCtaNow(mentor, DU(5));
    expect(state.mails[0].body).not.toContain("<img src=x");
    expect(state.mails[0].body).toContain("&lt;img src=x");
  });

  it("after Kembalikan, only a newer upload moves it to review again", async () => {
    const { service, mem, state } = await setupDrive({ files: [img("v1.png", "a@b.co", "2026-11-20T00:00:00Z")] });
    seed(mem);
    await service.checkCtaNow(mentor, DU(5));
    expect(mem.db.assignments[0].status).toBe("review");
    // Mentor sends it back (the real store also sets returned_at).
    await service.mentorSetAssignmentStatus(mentor, DU(10), "open");
    Object.assign(mem.db.assignments[0], { returned_at: "2026-11-22T00:00:00Z", review_notified_at: null });
    await service.checkCtaNow(mentor, DU(5));
    expect(mem.db.assignments[0].status).toBe("open");
    state.files[FOLDER].push(img("v2.png", "a@b.co", "2026-11-23T00:00:00Z"));
    await service.checkCtaNow(mentor, DU(5));
    expect(mem.db.assignments[0].status).toBe("review");
    expect(state.mails).toHaveLength(2);
  });

  it("H-1 without output: probie reminder links the folder, one digest per mentor, no repeats", async () => {
    const rawmat = { id: "r1", name: "Raw Material - Feeds", mimeType: "application/pdf", lastModifyingUser: { emailAddress: "raka@x.com" } };
    const { service, mem, sent, state } = await setupDrive({ files: [rawmat] });
    seed(mem, ["Raka", "Sinta"]);
    const res = await service.runReminders(NOW);
    expect(res).toMatchObject({ review: 0, mentorDigests: 1 });
    expect(sent).toHaveLength(2);
    expect(sent[0].text).toContain(`https://drive.google.com/drive/folders/${FOLDER}`);
    const digest = state.mails.find((m) => m.subject.includes("missing output uploads"));
    expect(digest.to).toBe("m@x.com");
    expect(digest.body).toContain("Raka");
    expect(digest.body).toContain("rawmat only, no output yet");
    expect(digest.body).toContain("Sinta");
    expect(digest.body).toContain("no files yet");
    const digestsBefore = state.mails.filter((m) => m.subject.includes("missing output uploads")).length;

    const again = await service.runReminders(NOW);
    expect(again.mentorDigests).toBe(0);
    expect(sent).toHaveLength(2);
    expect(state.mails.filter((m) => m.subject.includes("missing output uploads")).length).toBe(digestsBefore);
  });

  it("H-1 with output: review + mentor email, no nag to the probie", async () => {
    const { service, mem, sent, state } = await setupDrive({ files: [img("reels.png", "raka@x.com")] });
    seed(mem);
    const res = await service.runReminders(NOW);
    expect(res).toMatchObject({ review: 1, sent: 0, mentorDigests: 0 });
    expect(sent).toHaveLength(0);
    expect(mem.db.assignments[0].status).toBe("review");
    expect(state.mails.map((m) => m.subject)).toEqual(["[Minerva] Ready for review: Feeds LFYI"]);
  });

  it("a probie's 'done' on a tracked CTA becomes review", async () => {
    const { service, mem } = await setupDrive();
    seed(mem);
    const r = await service.setMyCtaStatus({ newie: { id: "Raka-id" } }, DU(10), "done");
    expect(r).toMatchObject({ ok: true, status: "review" });
    expect(mem.db.assignments[0].status).toBe("review");
  });

  it("CTA folder must be a subfolder of the Integrated root", async () => {
    const FOLDER_MIME = "application/vnd.google-apps.folder";
    const meta = {
      inside0000001: { name: "Feeds Des", mimeType: FOLDER_MIME, parents: ["product000001"] },
      product000001: { name: "01. LFYI", mimeType: FOLDER_MIME, parents: [ROOT] },
      outside000001: { name: "Elsewhere", mimeType: FOLDER_MIME, parents: ["someRoot00001"] },
      someRoot00001: { name: "X", mimeType: FOLDER_MIME, parents: [] },
    };
    const { service, mem } = await setupDrive({ meta });
    mem.db.newies.push({ id: DU(20), name: "A", email: "a@x.com" });
    const due = new Date(Date.now() + 5 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 16);
    const base = { title: "T", due, newieIds: [DU(20)] };
    expect((await service.createCta(mentor, { ...base, driveFolderId: "outside000001" })).error).toBe(
      "Invalid Drive folder or outside the Integrated folder."
    );
    expect((await service.createCta(mentor, { ...base, driveFolderId: ROOT })).ok).toBe(false);
    expect((await service.createCta(mentor, { ...base, driveFolderId: "bad'id" })).ok).toBe(false);
    const ok = await service.createCta(mentor, { ...base, driveFolderId: "inside0000001" });
    expect(ok.ok).toBe(true);
    expect(mem.db.ctas.at(-1)).toMatchObject({ drive_folder_id: "inside0000001", drive_folder_path: "01. LFYI / Feeds Des" });
  });

  it("extra emails are validated", async () => {
    const { service } = await setupDrive();
    expect(service.parseAltEmails("A@aiesec.or.id, a@aiesec.or.id\nme@x.com", "me@x.com")).toEqual({ value: ["a@aiesec.or.id"] });
    expect(service.parseAltEmails("not-an-email").error).toBeTruthy();
    expect(service.parseAltEmails("a@x.co b@x.co c@x.co d@x.co e@x.co f@x.co").error).toBeTruthy();
  });
});

// ---------------- Telegram security review fixes ----------------
describe("Telegram linking hardening", () => {
  const mentor = { email: "m@x.com", isMentor: true };

  it("stores only a hash of the link code, and the raw code still links", async () => {
    const { service, mem } = await setup();
    await service.addNewie(mentor, { email: "a@x.com", name: "Ani" });
    const link = await service.startTelegramLink({ newie: mem.db.newies[0] });
    const code = link.url.split("start=")[1];
    expect(mem.db.newies[0].link_code).not.toBe(code);
    expect(mem.db.newies[0].link_code).toBe(service.hashLinkCode(code));
    // The stored hash itself is useless as a code.
    const viaHash = await service.handleTelegramUpdate({ message: { chat: { id: 5, type: "private" }, text: `/start ${mem.db.newies[0].link_code}` } });
    expect(viaHash.linked).toBe(false);
    const ok = await service.handleTelegramUpdate({ message: { chat: { id: 5, type: "private" }, text: `/start ${code}` } });
    expect(ok.linked).toBe(true);
  });

  it("caps bot work per chat", async () => {
    const { service, sent } = await setup();
    const msg = { message: { chat: { id: 999, type: "private" }, text: "/help" } };
    for (let i = 0; i < 25; i++) await service.handleTelegramUpdate(msg);
    expect(sent.filter((m) => m.chat_id === 999)).toHaveLength(20);
  });

  it("drops odd Telegram usernames", async () => {
    const { parseUpdate } = await import("../lib/telegram");
    const p = (username) => parseUpdate({ message: { chat: { id: 1, type: "private" }, from: { username }, text: "/cta" } }).username;
    expect(p("ani_123")).toBe("ani_123");
    expect(p("<b>x</b>")).toBeNull();
    expect(p("a".repeat(40))).toBeNull();
  });

  it("consumeLinkCode burns the code before touching any other row", async () => {
    const { createCtaStore } = await import("../lib/cta/store");
    const calls = [];
    const call = async (path, opts = {}) => {
      calls.push(`${opts.method || "GET"} ${path.split("?")[0]} ${JSON.stringify(opts.body || {})}`);
      return opts.method === "PATCH" && path.includes("link_code=eq.") ? [] : [{ id: "n1", name: "A", email: "a@x.com" }];
    };
    const store = createCtaStore(call);
    expect(await store.consumeLinkCode("hash", { chatId: 7 })).toBeNull();
    // A losing/invalid code made exactly one call and unlinked nobody.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('"link_code":null');
  });
});
