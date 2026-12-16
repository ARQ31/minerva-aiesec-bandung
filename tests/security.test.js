// Regression tests for the post-Phase-1 security review fixes.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { runAgent } from "../lib/agent/run-agent";
import { agentCacheKey } from "../lib/agent/cache-key";

const AGENT_ENV = { AGENT_LLM_BASE_URL: "http://llm.test/v1", AGENT_LLM_API_KEY: "k" };
const CONFIG = { baseUrl: "http://l", apiKey: "k", model: "m", timeoutMs: 5000, maxSteps: 5, maxToolCallsPerTurn: 4, maxSearches: 3 };

async function loadRoute(env = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER|TRUSTED_PROXY)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../app/api/chat/route.js");
}

let ipN = 0;
const post = (body, { ip = `10.7.0.${++ipN}`, headers = {} } = {}) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const sse = (o) => `data: ${JSON.stringify(o)}\n\n`;
const textTurn = (t) => [sse({ choices: [{ delta: { content: t } }] }), "data: [DONE]\n\n"];
const toolTurn = (calls) => [
  sse({
    choices: [{ delta: { tool_calls: calls.map((c, index) => ({ index, id: c.id, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }],
  }),
  "data: [DONE]\n\n",
];
function streamResponse(parts) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } }));
}
const parseSse = (text) =>
  text.split("\n\n").filter((b) => b.trim()).map((b) => ({
    event: b.match(/^event: (.*)$/m)?.[1],
    data: JSON.parse(b.match(/^data: (.*)$/m)[1]),
  }));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("rate limiting can't be bypassed with a fake X-Forwarded-For", () => {
  it("blocks after 20 requests even when the client rotates the first XFF entry", async () => {
    const { POST } = await loadRoute({});
    const statuses = [];
    for (let i = 0; i < 25; i++) {
      // Client-chosen fake IP first, real IP appended by the proxy last.
      const res = await POST(post({ message: "halo" }, { ip: `6.6.6.${i}, 5.5.5.5` }));
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 200).length).toBe(20);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("body size limit counts real bytes", () => {
  it("rejects a 5MB chunked body sent without Content-Length", async () => {
    const { POST } = await loadRoute({});
    const big = JSON.stringify({ message: "halo", pad: "x".repeat(5_000_000) });
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.7.1.1" },
      body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } }),
      duplex: "half",
    });
    expect((await POST(req)).status).toBe(413);
  });

  it("still rejects invalid JSON and non-object bodies", async () => {
    const { POST } = await loadRoute({});
    expect((await POST(post("{nope"))).status).toBe(400);
    expect((await POST(post("null"))).status).toBe(400);
  });
});

describe("agent cost guards", () => {
  it("runs at most 4 tool calls per turn and answers every tool_call_id", async () => {
    const calls = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, name: "check_contrast", args: { foreground: "white", background: "navy" } }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(streamResponse(toolTurn(calls)))
      .mockResolvedValueOnce(streamResponse(textTurn("ok")));
    vi.stubGlobal("fetch", fetchMock);

    const r = await runAgent({ message: "x", config: CONFIG });
    expect(r.steps.length).toBe(4);
    const toolMsgs = JSON.parse(fetchMock.mock.calls[1][1].body).messages.filter((m) => m.role === "tool");
    expect(toolMsgs.length).toBe(40);
    expect(JSON.parse(toolMsgs[39].content).error).toMatch(/max 4/);
  });

  it("allows at most 3 searches per answer", async () => {
    const calls = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, name: "search_guidelines", args: { query: `warna ${i}` } }));
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(streamResponse(toolTurn(calls)))
      .mockResolvedValueOnce(streamResponse(textTurn("ok"))));
    const r = await runAgent({ message: "x", config: CONFIG });
    expect(r.steps.map((s) => s.status)).toEqual(["done", "done", "done", "error"]);
    expect(r.cacheable).toBe(false);
  });

  it("sends max_tokens to the provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse(textTurn("ok")));
    vi.stubGlobal("fetch", fetchMock);
    await runAgent({ message: "x", config: { ...CONFIG, maxOutputTokens: 777 } });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_tokens).toBe(777);
  });

  it("falls back to the local engine once the daily limit is used up", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => streamResponse(textTurn("live"))));
    const { POST } = await loadRoute({ ...AGENT_ENV, AGENT_DAILY_REQUEST_LIMIT: "1", LANGFLOW_CACHE_TTL_MS: "0" });
    const first = parseSse(await (await POST(post({ message: "warna?", stream: true }))).text());
    const second = parseSse(await (await POST(post({ message: "logo?", stream: true }))).text());
    expect(first.find((e) => e.event === "meta").data.isLive).toBe(true);
    expect(second.find((e) => e.event === "meta").data.fallbackReason).toBe("agent_budget");
  });
});

describe("answer cache safety", () => {
  it("keys agent answers by model and prompt version", () => {
    const a = agentCacheKey("Warna?", { model: "m1" });
    expect(a).toBe(agentCacheKey("  warna? ", { model: "m1" }));
    expect(a).not.toBe(agentCacheKey("Warna?", { model: "m2" }));
    expect(a).toMatch(/^agent:m1:[0-9a-f]{12}\|/);
  });

  it("does not cache answers whose tools failed", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(streamResponse(toolTurn([{ id: "x", name: "check_contrast", args: { foreground: "magenta", background: "white" } }])))
      .mockResolvedValueOnce(streamResponse(textTurn("hmm")))
      .mockResolvedValueOnce(streamResponse(textTurn("fresh")));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);
    await (await POST(post({ message: "magenta?", stream: true }))).text();
    const again = parseSse(await (await POST(post({ message: "magenta?", stream: true }))).text());
    expect(again.find((e) => e.event === "meta").data.cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never reads or writes the cache when the request has history", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => streamResponse(textTurn("jawab")));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);
    const history = [{ role: "user", content: "warna?" }, { role: "assistant", content: "biru" }];
    await (await POST(post({ message: "yang sekunder?", stream: true, history }))).text();
    await (await POST(post({ message: "yang sekunder?", stream: true }))).text();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
