import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  verifyToken,
  startLogin,
  finishLogin,
  getAuthConfig,
  createSession,
  signToken,
} from "../lib/admin-auth";
import { buildRawEmail, sendGmailMessage, clearGmailTokenCache } from "../lib/gmail";
import { buildCtaEmailSubject, buildCtaEmailHtml } from "../lib/cta/logic";
import { errorIndex, errorText } from "../lib/cta/messages";
import { createCtaStore } from "../lib/cta/store";
import { MentorWorkspace } from "../components/mentor-workspace.jsx";

const AUTH_ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "cid",
  GOOGLE_OAUTH_CLIENT_SECRET: "csecret",
  ADMIN_EMAILS: "admin@example.com",
  MENTOR_EMAILS: "mentor@example.com",
  ADMIN_SESSION_SECRET: "s".repeat(40),
  APP_URL: "https://minerva.test",
};

const UUIDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
];

const SAVED_ENV = { ...process.env };

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.doUnmock("../lib/store");
  vi.doUnmock("../lib/cta/store");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of Object.keys(process.env)) {
    if (!(k in SAVED_ENV)) delete process.env[k];
  }
  Object.assign(process.env, SAVED_ENV);
});

describe("1. CSS mobile cascade fix (app/globals.css)", () => {
  it("places Mentor Multi-Channel Nudge base rules strictly before @media (max-width: 520px) and aligns 36px touch targets", () => {
    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    const baseMarker = "/* ---------- Mentor Multi-Channel Nudge & Drawer Selector ---------- */";
    const mqMarker = "@media (max-width: 520px)";
    const baseIdx = css.indexOf(baseMarker);
    const mqIdx = css.indexOf(mqMarker);
    expect(baseIdx).toBeGreaterThan(-1);
    expect(mqIdx).toBeGreaterThan(-1);
    expect(baseIdx).toBeLessThan(mqIdx);

    // Extract the 520px media query block (balanced braces)
    const startBrace = css.indexOf("{", mqIdx);
    let depth = 0;
    let endIdx = -1;
    for (let i = startBrace; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    expect(endIdx).toBeGreaterThan(startBrace);
    const mq520 = css.slice(mqIdx, endIdx + 1);
    expect(mq520).toMatch(/\.mentor-nudge-form\s*\{[^}]*height:\s*36px/);
    expect(mq520).toMatch(/\.mentor-fraction\s*\{[^}]*height:\s*36px/);
    expect(mq520).toMatch(/\.mentor-cta-meta\s+\.portal-icon-btn\s*\{[^}]*height:\s*36px/);
    expect(mq520).toMatch(/\.mentor-cta-meta\s+\.portal-icon-link\s*\{[^}]*height:\s*36px/);
  });
});

describe("2. Strict token parsing (lib/admin-auth.js)", () => {
  it("rejects tokens containing more than two dot-separated segments", () => {
    const secret = "s".repeat(40);
    const valid = signToken({ email: "admin@example.com", exp: 2000 }, secret);
    expect(verifyToken(valid, secret, 1000)).toMatchObject({ email: "admin@example.com" });
    expect(verifyToken(`${valid}.extra`, secret, 1000)).toBeNull();
  });
});

describe("3. OAuth upstream timeout (lib/admin-auth.js)", () => {
  it("aborts and rejects when Google OAuth token endpoint hangs past timeoutMs", async () => {
    const cfg = getAuthConfig(AUTH_ENV);
    const { url, oauthCookie } = startLogin(cfg);
    const state = new URL(url).searchParams.get("state");

    vi.stubGlobal(
      "fetch",
      vi.fn((_, init) => {
        if (!init?.signal) return Promise.reject(new Error("missing abort signal"));
        return new Promise((_, reject) =>
          init.signal.addEventListener("abort", () => reject(new Error("aborted")))
        );
      })
    );

    await expect(
      finishLogin(cfg, { code: "auth-code", state, oauthCookie, timeoutMs: 15 })
    ).rejects.toThrow("aborted");
  });
});

describe("4. Gmail upstream timeout & header sanitization (lib/gmail.js)", () => {
  it("aborts and rejects when Gmail OAuth/send hangs past timeoutMs", async () => {
    clearGmailTokenCache();
    vi.stubGlobal(
      "fetch",
      vi.fn((_, init) => {
        if (!init?.signal) return Promise.reject(new Error("missing abort signal"));
        return new Promise((_, reject) =>
          init.signal.addEventListener("abort", () => reject(new Error("aborted")))
        );
      })
    );

    const cfg = {
      clientId: "cid",
      clientSecret: "csec",
      refreshToken: "rtok",
      senderEmail: "minerva@aiesec.or.id",
    };
    await expect(
      sendGmailMessage(cfg, { to: "a@b.com", subject: "Hi", html: "<p>x</p>", timeoutMs: 15 })
    ).rejects.toThrow("aborted");
  });

  it("strips CR/LF and email header delimiter characters from From and To", () => {
    const raw = buildRawEmail({
      fromEmail: "minerva@aiesec.or.id\r\nBcc: evil@x.com",
      to: "a@b.com,\r\nCc: bad@x.com",
      subject: "Hi",
      html: "<b>ok</b>",
    });
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const headerBlock = decoded.split("\r\n\r\n")[0];
    const headerLines = headerBlock.split("\r\n");
    const fromLine = headerLines.find((l) => l.startsWith("From:"));
    const toLine = headerLines.find((l) => l.startsWith("To:"));

    expect(headerLines.some((l) => /^(Bcc|Cc):/i.test(l))).toBe(false);
    expect(fromLine).not.toMatch(/[,;]/);
    expect(toLine).not.toMatch(/[,;<>"]/);
  });
});

describe("5. Email subject & HTML escaping (lib/cta/logic.js)", () => {
  it("collapses CR/LF in buildCtaEmailSubject and escapes user HTML in buildCtaEmailHtml", () => {
    const subj = buildCtaEmailSubject("created", { title: "Judul\r\nBcc: evil@x.com" });
    expect(subj).not.toMatch(/[\r\n]/);
    expect(subj).toBe("[Minerva New CTA] Judul Bcc: evil@x.com");

    const html = buildCtaEmailHtml(
      "created",
      {
        title: "<script>x</script>",
        description: "<b>d</b>",
        link: 'https://a.com/?q="x"',
        due_at: "2030-01-12T12:00:00.000Z",
      },
      { name: "<img src=x>", appUrl: "https://m.app" }
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x>");
    expect(html).not.toContain("<b>d</b>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).toContain("&lt;b&gt;d&lt;/b&gt;");
    expect(html).toContain('href="https://a.com/?q=&quot;x&quot;"');
  });
});

describe("6. Logout CSRF protection (app/api/auth/logout/route.js)", () => {
  it("rejects cross-origin POSTs with 403 without clearing cookies and allows same-origin POSTs", async () => {
    vi.resetModules();
    Object.assign(process.env, AUTH_ENV);
    const { POST } = await import("../app/api/auth/logout/route.js");

    const evilOriginRes = await POST(
      new Request("https://minerva.test/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://evil.test" },
      })
    );
    expect(evilOriginRes.status).toBe(403);
    expect(evilOriginRes.headers.getSetCookie()).toHaveLength(0);

    const crossSiteRes = await POST(
      new Request("https://minerva.test/api/auth/logout", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      })
    );
    expect(crossSiteRes.status).toBe(403);
    expect(crossSiteRes.headers.getSetCookie()).toHaveLength(0);

    const okRes = await POST(
      new Request("https://minerva.test/api/auth/logout?next=/cta", {
        method: "POST",
        headers: { origin: "https://minerva.test", "sec-fetch-site": "same-origin" },
      })
    );
    expect(okRes.status).toBe(303);
    expect(okRes.headers.get("location")).toBe("https://minerva.test/cta");
    expect(
      okRes.headers.getSetCookie().some((c) => c.startsWith("minerva_admin=") && c.includes("Max-Age=0"))
    ).toBe(true);
  });
});

describe("7. Streaming body caps without Content-Length (/api/feedback & /api/telegram/webhook)", () => {
  function chunkedStream(chunkSize, chunkCount) {
    let pulled = 0;
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      pull(controller) {
        if (pulled >= chunkCount) {
          controller.close();
          return;
        }
        pulled++;
        controller.enqueue(enc.encode("x".repeat(chunkSize)));
      },
    });
    return { stream, getPulled: () => pulled };
  }

  it("aborts streaming /api/feedback request past 2000 bytes with 413 before draining all chunks", async () => {
    vi.resetModules();
    const { POST } = await import("../app/api/feedback/route.js");
    const { stream, getPulled } = chunkedStream(1024, 10);

    const res = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.91.0.1" },
        body: stream,
        duplex: "half",
      })
    );
    expect(res.status).toBe(413);
    expect(getPulled()).toBeLessThan(10);
  });

  it("aborts streaming /api/telegram/webhook request past 20000 bytes cleanly with 200 ok:true before draining", async () => {
    vi.resetModules();
    process.env.TELEGRAM_BOT_TOKEN = "123:tok";
    process.env.TELEGRAM_BOT_USERNAME = "MinervaBot";
    process.env.TELEGRAM_WEBHOOK_SECRET = "webhook-secret-123456";
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { POST } = await import("../app/api/telegram/webhook/route.js");
    const { stream, getPulled } = chunkedStream(5000, 10);

    const res = await POST(
      new Request("http://localhost/api/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-bot-api-secret-token": "webhook-secret-123456",
        },
        body: stream,
        duplex: "half",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getPulled()).toBeLessThan(10);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("8. Rate limiting on /api/auth/me and /api/admin/export", () => {
  it("rate limits /api/auth/me after 60 requests/min per IP with Retry-After", async () => {
    vi.resetModules();
    Object.assign(process.env, AUTH_ENV);
    const { GET } = await import("../app/api/auth/me/route.js");
    const ip = "10.92.0.5";

    for (let i = 0; i < 60; i++) {
      const res = await GET(new Request("http://localhost/api/auth/me", { headers: { "x-forwarded-for": ip } }));
      expect(res.status).toBe(200);
    }
    const blocked = await GET(new Request("http://localhost/api/auth/me", { headers: { "x-forwarded-for": ip } }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("rate limits /api/admin/export after 10 requests/min per admin session while still returning 401 when unauthenticated", async () => {
    vi.resetModules();
    Object.assign(process.env, AUTH_ENV);
    vi.doMock("../lib/store", () => ({
      getStore: () => ({ name: "memory", listLogs: async () => [] }),
    }));
    const { GET } = await import("../app/api/admin/export/route.js");

    expect((await GET(new Request("http://localhost/api/admin/export"))).status).toBe(401);

    const cfg = getAuthConfig(AUTH_ENV);
    const cookie = `minerva_admin=${createSession(cfg, "admin@example.com")}`;

    for (let i = 0; i < 10; i++) {
      const res = await GET(new Request("http://localhost/api/admin/export", { headers: { cookie } }));
      expect(res.status).toBe(200);
    }
    const blocked = await GET(new Request("http://localhost/api/admin/export", { headers: { cookie } }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });
});

describe("9. Production HSTS & dev allowedDevOrigins (next.config.mjs)", () => {
  it("sets Strict-Transport-Security in production and omits it in dev with allowedDevOrigins from APP_URL", async () => {
    vi.resetModules();
    process.env.NODE_ENV = "production";
    process.env.APP_URL = "https://minerva.aiesec.or.id";
    const prodConfig = (await import("../next.config.mjs")).default;
    const [prodRule] = await prodConfig.headers();
    const prodHeaders = Object.fromEntries(prodRule.headers.map((h) => [h.key, h.value]));
    expect(prodHeaders["Strict-Transport-Security"]).toContain("max-age=63072000");

    vi.resetModules();
    process.env.NODE_ENV = "development";
    process.env.APP_URL = "https://demo.ngrok-free.dev";
    const devConfig = (await import("../next.config.mjs")).default;
    const [devRule] = await devConfig.headers();
    const devHeaders = Object.fromEntries(devRule.headers.map((h) => [h.key, h.value]));
    expect(devHeaders["Strict-Transport-Security"]).toBeUndefined();
    expect(devConfig.allowedDevOrigins).toContain("demo.ngrok-free.dev");
  });
});

describe("10. CTA deadline change resets scheduled reminders (lib/cta/store.js)", () => {
  it("clears H-3/H-1/D-0 reminder timestamps on open assignments when dueAt changes, and skips reset when unchanged", async () => {
    const calls = [];
    const call = async (urlPath, opts = {}) => {
      calls.push({ path: urlPath, opts });
      if (urlPath.startsWith("ctas?id=eq.") && (!opts.method || opts.method === "GET")) {
        return [{ id: UUIDS[0], due_at: "2030-01-12T12:00:00.000Z" }];
      }
      if (urlPath.startsWith("ctas?id=eq.") && opts.method === "PATCH") {
        return [{ id: UUIDS[0], title: opts.body.title }];
      }
      if (urlPath.startsWith("cta_assignments?select=") && (!opts.method || opts.method === "GET")) {
        return [{ id: "a1", newie: { id: UUIDS[1] } }];
      }
      return null;
    };

    const store = createCtaStore(call);

    // Changed deadline -> resets reminder flags on open assignments
    await store.updateCta(
      UUIDS[0],
      { title: "T", description: null, link: null, dueAt: "2030-01-20T12:00:00.000Z" },
      [UUIDS[1]]
    );
    const resetCall = calls.find(
      (c) => c.path === `cta_assignments?cta_id=eq.${UUIDS[0]}&status=eq.open` && c.opts.method === "PATCH"
    );
    expect(resetCall).toBeTruthy();
    expect(resetCall.opts.body).toEqual({
      reminded_h3_at: null,
      reminded_h1_at: null,
      reminded_d0_at: null,
    });
    expect(resetCall.opts.body).not.toHaveProperty("notified_created_at");

    // Unchanged deadline -> does NOT reset
    calls.length = 0;
    await store.updateCta(
      UUIDS[0],
      { title: "T2", description: null, link: null, dueAt: "2030-01-12T12:00:00.000Z" },
      [UUIDS[1]]
    );
    const unexpectedReset = calls.find(
      (c) => c.path.startsWith(`cta_assignments?cta_id=eq.${UUIDS[0]}`) && c.opts.method === "PATCH"
    );
    expect(unexpectedReset).toBeUndefined();
  });
});

describe("11. nudgeCta error message for zero open assignments (lib/cta/service.js)", () => {
  it("returns accurate error message registered in ERROR_TEXTS when 0 assignments are open", async () => {
    vi.resetModules();
    Object.assign(process.env, {
      ...AUTH_ENV,
      TELEGRAM_BOT_TOKEN: "123:tok",
      TELEGRAM_BOT_USERNAME: "MinervaBot",
      GMAIL_REFRESH_TOKEN: "rtok",
      GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
    });

    vi.doMock("../lib/cta/store", async (importOriginal) => {
      const actual = await importOriginal();
      return {
        ...actual,
        getCtaStore: () => ({
          listOpenAssignmentsForCta: async () => [],
        }),
      };
    });

    const { nudgeCta } = await import("../lib/cta/service.js");
    const res = await nudgeCta({ isMentor: true, email: "mentor@example.com" }, UUIDS[0], "both");
    expect(res).toEqual({ ok: false, error: "No open members need a reminder." });
    expect(errorText(errorIndex(res.error))).toBe(res.error);
  });
});

describe("12. External link rel hygiene (components/mentor-workspace.jsx)", () => {
  it("renders rel='noopener noreferrer' on CTA external links", () => {
    const html = renderToStaticMarkup(
      React.createElement(MentorWorkspace, {
        nowMs: new Date("2030-01-10T10:00:00+07:00").getTime(),
        newies: [{ id: UUIDS[1], name: "Ani", email: "ani@x.com" }],
        ctas: [
          {
            id: UUIDS[0],
            title: "Task",
            link: "https://example.com",
            due_at: "2030-01-12T12:00:00.000Z",
            assignments: [{ id: "a1", status: "open", newie: { id: UUIDS[1], name: "Ani" } }],
          },
        ],
      })
    );
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('rel="noreferrer"');
  });
});

describe("13. Medium security & bug fixes (CSRF, Telegram connect POST, rollback, WIB time, cron)", () => {
  it("enforces same-origin (Origin, Referer, Sec-Fetch-Site, and prod header presence) on /api/chat and /api/feedback", async () => {
    const { isSameOriginRequest } = await import("../lib/http.js");
    const { POST: chatPost } = await import("../app/api/chat/route.js");
    const { POST: fbPost } = await import("../app/api/feedback/route.js");

    expect(
      (
        await chatPost(
          new Request("https://minerva.test/api/chat", {
            method: "POST",
            headers: { origin: "https://evil.test" },
            body: JSON.stringify({ message: "hi" }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await fbPost(
          new Request("https://minerva.test/api/feedback", {
            method: "POST",
            headers: { referer: "https://evil.test/page" },
            body: JSON.stringify({ logId: UUIDS[0], rating: 1 }),
          })
        )
      ).status
    ).toBe(403);

    process.env.NODE_ENV = "production";
    expect(
      isSameOriginRequest(new Request("https://minerva.test/api/chat", { method: "POST" }), "https://minerva.test", {
        requireHeaderInProd: true,
      })
    ).toBe(false);
    expect(
      isSameOriginRequest(
        new Request("https://minerva.test/api/chat", { method: "POST", headers: { referer: "https://minerva.test/" } }),
        "https://minerva.test",
        { requireHeaderInProd: true }
      )
    ).toBe(true);
  });

  it("supports POST /api/telegram/connect (303), has no GET, and blocks cross-site POST (403)", async () => {
    vi.resetModules();
    Object.assign(process.env, AUTH_ENV, {
      TELEGRAM_BOT_TOKEN: "123:abc",
      TELEGRAM_BOT_USERNAME: "MinervaBot",
      TELEGRAM_WEBHOOK_SECRET: "webhook-secret-123456",
    });
    vi.doMock("../lib/cta/store", () => ({
      getCtaStore: () => ({
        findNewieByEmail: async () => ({ id: UUIDS[0], email: "n@x.com", name: "N" }),
        setLinkCode: async () => {},
      }),
    }));
    const { POST, GET } = await import("../app/api/telegram/connect/route.js");
    const cookie = `minerva_admin=${createSession(getAuthConfig(process.env), "n@x.com")}`;

    expect(GET).toBeUndefined();
    const crossPost = await POST(
      new Request("https://minerva.test/api/telegram/connect", {
        method: "POST",
        headers: { cookie, "sec-fetch-site": "cross-site", origin: "https://evil.test" },
      })
    );
    expect(crossPost.status).toBe(403);

    const okPost = await POST(
      new Request("https://minerva.test/api/telegram/connect", {
        method: "POST",
        headers: { cookie, origin: "https://minerva.test" },
      })
    );
    expect(okPost.status).toBe(303);
    expect(okPost.headers.get("location")).toMatch(/^https:\/\/t\.me\/MinervaBot\?start=/);
  });

  it("rolls back orphan CTA row when cta_assignments insert throws and rejects invalid WIB hours/minutes", async () => {
    const { parseWibDateTime } = await import("../lib/cta/logic.js");
    expect(parseWibDateTime("2026-12-01T10:99")).toBeNull();
    expect(parseWibDateTime("2026-12-01T24:00")).toBeNull();
    expect(parseWibDateTime("2026-12-01T17:00")).toBe("2026-12-01T10:00:00.000Z");

    const deleted = [];
    const store = createCtaStore(async (p, opts = {}) => {
      if (p.startsWith("ctas?select=") && opts.method === "POST") return [{ id: UUIDS[0], title: "T" }];
      if (p.startsWith("cta_assignments?") && opts.method === "POST") throw new Error("fk violation");
      if (p.startsWith(`ctas?id=eq.${UUIDS[0]}`) && opts.method === "DELETE") deleted.push(UUIDS[0]);
      return [];
    });
    await expect(
      store.createCta({ title: "T", dueAt: "2026-12-01T10:00:00.000Z", createdBy: "m@x.com" }, [UUIDS[1]])
    ).rejects.toThrow("fk violation");
    expect(deleted).toEqual([UUIDS[0]]);
  });
});
