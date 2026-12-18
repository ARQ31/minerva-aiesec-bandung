// Regression tests for the low-severity review findings.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { publicReason } from "../lib/fallback-reason";
import { BRAND_COLORS } from "../lib/brand-data";
import { contrastRatio, resolveColor } from "../lib/agent/tools/contrast";
import { lintCopy } from "../lib/agent/tools/lint-copy";
import { loadState, STORAGE_KEY, EXPIRY_MS } from "../lib/conversation-store";
import { hasDailyTokens, addDailyTokens } from "../lib/rate-limit";
import { streamChat } from "../lib/agent/llm";
import nextConfig from "../next.config.mjs";

const sse = (o) => "data: " + JSON.stringify(o) + "\n\n";
const streamResponse = (parts, status = 200) => {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        parts.forEach((p) => c.enqueue(enc.encode(p)));
        c.close();
      },
    }),
    { status }
  );
};
const textTurn = (t, usage) => [
  sse({ choices: [{ delta: { content: t } }] }),
  ...(usage ? [sse({ choices: [{ index: 0, delta: {} }], usage })] : []),
  "data: [DONE]\n\n",
];
const parseSse = (text) =>
  text
    .split("\n\n")
    .filter((b) => b.trim())
    .map((b) => ({ event: b.match(/^event: (.*)$/m)?.[1], data: JSON.parse(b.match(/^data: (.*)$/m)[1]) }));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("security headers", () => {
  it("sets CSP and the standard hardening headers on every path", async () => {
    const [rule] = await nextConfig.headers();
    expect(rule.source).toBe("/:path*");
    const h = Object.fromEntries(rule.headers.map((x) => [x.key, x.value]));
    expect(h["Content-Security-Policy"]).toMatch(/default-src 'self'/);
    expect(h["Content-Security-Policy"]).toMatch(/frame-ancestors 'none'/);
    expect(h["Content-Security-Policy"]).toMatch(/object-src 'none'/);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBeTruthy();
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("error details", () => {
  it("collapses upstream HTTP codes in production only", () => {
    const prod = { NODE_ENV: "production" };
    expect(publicReason("agent_http_401", prod)).toBe("agent_http_error");
    expect(publicReason("http_503", prod)).toBe("http_error");
    expect(publicReason("agent_timeout", prod)).toBe("agent_timeout");
    expect(publicReason("agent_http_401", { NODE_ENV: "development" })).toBe("agent_http_401");
    expect(publicReason(null, prod)).toBeNull();
  });
});

describe("route config", () => {
  it("declares maxDuration and keeps the agent timeout under it", async () => {
    const route = await import("../app/api/chat/route.js");
    expect(route.maxDuration).toBe(60);
    const { getAgentConfig } = await import("../lib/agent/llm");
    const cfg = getAgentConfig({ AGENT_LLM_BASE_URL: "http://x", AGENT_LLM_API_KEY: "k" });
    expect(cfg.timeoutMs).toBeLessThan(route.maxDuration * 1000);
  });
});

describe("brand contrast data", () => {
  it("stored ratios match the WCAG calculation", () => {
    for (const c of BRAND_COLORS) {
      for (const [key, against] of [["white", "#FFFFFF"], ["black", "#000000"]]) {
        const stored = Number(c.contrastRating[key].match(/^([\d.]+):1/)[1]);
        expect(stored, `${c.name} vs ${key}`).toBeCloseTo(contrastRatio(c.hex, against), 1);
      }
    }
  });
});

describe("small tool gaps", () => {
  it("lint fixes Aiesecer but leaves AIESECer alone", () => {
    const r = lintCopy({ text: "Halo para Aiesecer! Kita AIESECer sejati." });
    expect(r.issues.filter((i) => i.rule === "aiesec-spelling").map((i) => [i.found, i.suggestion])).toEqual([
      ["Aiesecer", "AIESECer"],
    ]);
    expect(r.fixedText).toBe("Halo para AIESECer! Kita AIESECer sejati.");
  });

  it("resolves Indonesian dark grey phrases as AIESEC Dark Grey", () => {
    expect(resolveColor("abu tua").hex).toBe("#52565E");
    expect(resolveColor("abu gelap").hex).toBe("#52565E");
  });
});

describe("history expiry", () => {
  it("drops chats untouched for more than 30 days on load", () => {
    const now = Date.now();
    const data = new Map([
      [
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          activeId: "old",
          conversations: [
            { id: "old", updatedAt: now - EXPIRY_MS - 1000, messages: [{ role: "user", content: "lama" }] },
            { id: "new", updatedAt: now - 1000, messages: [{ role: "user", content: "baru" }] },
          ],
        }),
      ],
    ]);
    const st = loadState({ getItem: (k) => data.get(k) ?? null }, now);
    expect(st.conversations.map((c) => c.id)).toEqual(["new"]);
    expect(st.activeId).toBeNull();
  });
});

describe("daily token budget", () => {
  it("tracks tokens per day", async () => {
    const d = new Date("2040-01-01T00:00:00Z");
    expect(await hasDailyTokens(100, d)).toBe(true);
    await addDailyTokens(150, d);
    expect(await hasDailyTokens(100, d)).toBe(false);
    expect(await hasDailyTokens(0, d)).toBe(true);
    expect(await hasDailyTokens(100, new Date("2040-01-02T00:00:00Z"))).toBe(true);
  });

  it("reads token usage from the stream", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(textTurn("hi", { total_tokens: 42, prompt_tokens: 30, completion_tokens: 12 }))));
    const res = await streamChat({ config: { baseUrl: "http://l", apiKey: "k", model: "m" }, messages: [] });
    expect(res.usage.total_tokens).toBe(42);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.stream_options).toEqual({ include_usage: true });
  });
});

// ---- route-level behaviour ----
async function loadRoute(env = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../app/api/chat/route.js");
}
let ipN = 0;
const post = (body) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "10.9.9." + ++ipN },
    body: JSON.stringify(body),
  });
const AGENT_ENV = { AGENT_LLM_BASE_URL: "http://llm.test/v1", AGENT_LLM_API_KEY: "k", AGENT_CACHE_TTL_MS: "0" };

describe("agent failure falls back to the built-in engine", () => {
  it("falls back to the local engine when the LLM rejects the request (stream)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("no", { status: 401 })));
    const { POST } = await loadRoute(AGENT_ENV);
    const ev = parseSse(await (await POST(post({ message: "warna?", stream: true }))).text());
    expect(ev.find((e) => e.event === "meta").data).toMatchObject({
      isFallback: true,
      isLive: false,
      fallbackReason: "agent_http_401",
    });
    expect(ev.find((e) => e.event === "done").data.reply).toContain("#037EF3");
  });

  it("falls back to the local engine in JSON mode too", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("no", { status: 500 })));
    const { POST } = await loadRoute(AGENT_ENV);
    const data = await (await POST(post({ message: "warna hex?" }))).json();
    expect(data).toMatchObject({ isFallback: true, isLive: false, fallbackReason: "agent_http_500" });
    expect(data.reply).toContain("#037EF3");
  });
});

describe("token budget in the route", () => {
  it("falls back once the daily token limit is used up", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => streamResponse(textTurn("live", { total_tokens: 500, prompt_tokens: 400, completion_tokens: 100 })))
    );
    const { POST } = await loadRoute({ ...AGENT_ENV, AGENT_DAILY_TOKEN_LIMIT: "300" });
    const first = parseSse(await (await POST(post({ message: "a?", stream: true }))).text());
    const second = parseSse(await (await POST(post({ message: "b?", stream: true }))).text());
    expect(first.find((e) => e.event === "meta").data.isLive).toBe(true);
    expect(second.find((e) => e.event === "meta").data.fallbackReason).toBe("agent_budget");
  });
});

describe("low-severity hardening (proxy IP, zero-emoji notifications, surfaced sources)", () => {
  it("ignores forwarded headers when TRUSTED_PROXY_HOPS='0' and rejects comma-injected x-real-ip", async () => {
    const { getClientIp } = await import("../lib/rate-limit.js");
    const req = (headers) => ({ headers: new Headers(headers) });
    expect(getClientIp(req({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" }), { TRUSTED_PROXY_HOPS: "0" })).toBe("unknown");
    expect(getClientIp(req({ "x-real-ip": "1.1.1.1, 2.2.2.2" }), {})).toBe("unknown");
    expect(getClientIp(req({ "x-real-ip": "9.9.9.9" }), {})).toBe("9.9.9.9");
  });

  it("emits zero emoji characters in Telegram CTA messages and includes tool sources in /api/chat JSON", async () => {
    const { buildCtaMessage, buildOpenListMessage } = await import("../lib/cta/logic.js");
    const emojiRe = /\p{Extended_Pictographic}/u;
    for (const kind of ["created", "nudge", "h3", "h1", "d0"]) {
      const msg = buildCtaMessage(
        kind,
        { title: "Review", description: "Desc", link: "https://aiesec.org", due_at: "2030-01-12T10:00:00.000Z" },
        { name: "Probie", appUrl: "https://minerva.test" }
      );
      expect(msg).not.toMatch(emojiRe);
    }
    expect(buildOpenListMessage("Probie", [], "https://minerva.test")).not.toMatch(emojiRe);

    let turn = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        turn++;
        if (turn === 1) {
          return streamResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [{ index: 0, id: "c1", function: { name: "check_contrast", arguments: '{"foreground":"white","background":"navy"}' } }],
                  },
                },
              ],
            })}\n\n`,
            "data: [DONE]\n\n",
          ]);
        }
        return streamResponse(textTurn("Kontras aman."));
      })
    );
    const { POST } = await loadRoute({ ...AGENT_ENV, AGENT_PRESEARCH: "0" });
    const json = await (await POST(post({ message: "cek kontras putih navy" }))).json();
    expect(json.sources).toContain("WCAG 2.1 Contrast Check (Minerva)");
  });
});
