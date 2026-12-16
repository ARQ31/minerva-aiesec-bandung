import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let ipCounter = 0;
const nextIp = () => `10.9.0.${++ipCounter}`;

const makeRequest = (message, stream = true) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": nextIp() },
    body: JSON.stringify({ message, stream }),
  });

const AGENT_ENV = { AGENT_LLM_BASE_URL: "http://llm.test/v1", AGENT_LLM_API_KEY: "k", AGENT_PRESEARCH: "0" };

async function loadRoute(env = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../app/api/chat/route.js");
}

const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const textTurn = (text) => [sse({ choices: [{ delta: { content: text } }] }), "data: [DONE]\n\n"];
const toolTurn = (id, name, args) => [
  sse({ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] }),
  "data: [DONE]\n\n",
];

function streamResponse(parts, status = 200) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const p of parts) c.enqueue(enc.encode(p));
        c.close();
      },
    }),
    { status }
  );
}

function parseSse(text) {
  return text
    .split("\n\n")
    .filter((b) => b.trim())
    .map((b) => ({
      event: b.match(/^event: (.*)$/m)?.[1],
      data: JSON.parse(b.match(/^data: (.*)$/m)[1]),
    }));
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/chat with the agent", () => {
  it("streams step, meta, token, widget and done events", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(streamResponse(toolTurn("c1", "show_widget", { type: "PRODUCT_GLOSSARY" })))
        .mockResolvedValueOnce(streamResponse(textTurn("Pakai **GTa** ya bestie.")))
    );
    const { POST } = await loadRoute(AGENT_ENV);
    const events = parseSse(await (await POST(makeRequest("singkatan global talent?"))).text());
    const kinds = events.map((e) => e.event);

    expect(kinds.filter((k) => k === "step").length).toBe(2); // running + done
    expect(kinds.indexOf("step")).toBeLessThan(kinds.indexOf("meta"));
    const meta = events.find((e) => e.event === "meta").data;
    expect(meta).toMatchObject({ source: "Minerva Agent (Live)", isLive: true, isFallback: false });
    expect(events.find((e) => e.event === "widget").data.type).toBe("PRODUCT_GLOSSARY_WIDGET");
    const done = events.find((e) => e.event === "done").data;
    expect(done.reply).toBe("Pakai **GTa** ya bestie.");
    expect(done.widgets).toHaveLength(1);
    expect(done.widgets[0].type).toBe("PRODUCT_GLOSSARY_WIDGET");
    expect(done.steps[0]).toMatchObject({ tool: "show_widget", status: "done" });
  });

  it("serves a repeated question from cache without calling the LLM again", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(streamResponse(textTurn("Jawaban pertama.")));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);
    await (await POST(makeRequest("pertanyaan sama"))).text();
    const events = parseSse(await (await POST(makeRequest("pertanyaan sama"))).text());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events.find((e) => e.event === "meta").data).toMatchObject({
      cached: true,
      source: "Minerva Agent (Live)",
    });
  });

  it("falls back to the local engine when the LLM fails before answering", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad key", { status: 401 })));
    const { POST } = await loadRoute(AGENT_ENV);
    const events = parseSse(await (await POST(makeRequest("warna hex resmi?"))).text());
    const meta = events.find((e) => e.event === "meta").data;
    expect(meta).toMatchObject({ isFallback: true, fallbackReason: "agent_http_401" });
    expect(events.find((e) => e.event === "done").data.reply).toBeTruthy();
  });

  it("returns JSON with steps when stream is false", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(streamResponse(toolTurn("c1", "check_contrast", { foreground: "white", background: "#FFC845" })))
        .mockResolvedValueOnce(streamResponse(textTurn("Jangan pakai teks putih di kuning.")))
    );
    const { POST } = await loadRoute(AGENT_ENV);
    const data = await (await POST(makeRequest("putih di atas kuning aman?", false))).json();
    expect(data).toMatchObject({ isLive: true, isFallback: false, source: "Minerva Agent (Live)" });
    expect(data.steps[0]).toMatchObject({ tool: "check_contrast", status: "done" });
  });

  it("uses the built-in fallback engine when the agent is not configured", async () => {
    const { POST } = await loadRoute({});
    const events = parseSse(await (await POST(makeRequest("warna hex resmi?"))).text());
    expect(events.find((e) => e.event === "meta").data).toMatchObject({
      isFallback: true,
      isLive: false,
      fallbackReason: "not_configured",
    });
    expect(events.some((e) => e.event === "step")).toBe(false);
    expect(events.find((e) => e.event === "widget").data.type).toBe("COLOR_SWATCH_WIDGET");
    expect(events.find((e) => e.event === "done").data.reply).toContain("#037EF3");
  });

  it("shares cache between the streaming and JSON paths", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(streamResponse(textTurn("Dari stream.")));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    await (await POST(makeRequest("pertanyaan bersama"))).text();
    const json = await (await POST(makeRequest("pertanyaan bersama", false))).json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(json).toMatchObject({ cached: true, reply: "Dari stream.", isLive: true, isFallback: false });
  });

  it("strips any accidental [[WIDGET:...]] tag from agent replies and maps it as fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(streamResponse(textTurn("Ini warnanya [[WIDGET:COLOR_SWATCH]]")))
    );
    const { POST } = await loadRoute(AGENT_ENV);
    const events = parseSse(await (await POST(makeRequest("palet warna"))).text());
    expect(events.find((e) => e.event === "widget").data.type).toBe("COLOR_SWATCH_WIDGET");
    expect(events.find((e) => e.event === "done").data.reply).toBe("Ini warnanya");
  });

  it("keeps the partial answer and sends an error event on mid-stream failure without caching", async () => {
    const enc = new TextEncoder();
    const fetchMock = vi.fn().mockImplementation(async () => {
      let sent = false;
      return new Response(
        new ReadableStream({
          pull(c) {
            if (!sent) {
              sent = true;
              c.enqueue(enc.encode(textTurn("Setengah jawaban")[0]));
            } else {
              c.error(new Error("socket closed"));
            }
          },
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    const events = parseSse(await (await POST(makeRequest("halo stream"))).text());
    expect(events.find((e) => e.event === "meta").data.isFallback).toBe(false);
    expect(events.filter((e) => e.event === "token").map((e) => e.data.chunk).join("")).toBe("Setengah jawaban");
    expect(events.find((e) => e.event === "error")).toBeDefined();
    expect(events.find((e) => e.event === "done")).toBeUndefined();

    await (await POST(makeRequest("halo stream"))).text();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts the upstream LLM request when the client disconnects", async () => {
    let signal;
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      signal = init.signal;
      return new Response(new ReadableStream({ start() {} }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    const res = await POST(makeRequest("halo"));
    await vi.waitFor(() => expect(signal).toBeDefined());
    await res.body.cancel();
    expect(signal.aborted).toBe(true);
  });

  it("rate limits streaming requests with a JSON 429 and rejects empty messages with 400", async () => {
    const { POST } = await loadRoute({});
    expect((await POST(makeRequest("   "))).status).toBe(400);

    const ip = nextIp();
    const mk = () =>
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ message: "halo", stream: true }),
      });
    let last;
    for (let i = 0; i < 21; i++) last = await POST(mk());
    expect(last.status).toBe(429);
    expect(last.headers.get("Content-Type")).toContain("application/json");
  });

  it("preserves tool-produced widgets in both SSE and JSON modes even when the final LLM text is empty", async () => {
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => {
        call++;
        if (call % 2 === 1) return streamResponse(toolTurn("c1", "start_quiz", { module: "colors" }));
        return streamResponse(textTurn(""));
      })
    );
    const { POST } = await loadRoute(AGENT_ENV);

    const events = parseSse(await (await POST(makeRequest("mulai quiz warna", true))).text());
    expect(events.find((e) => e.event === "meta").data.isFallback).toBe(false);
    expect(events.find((e) => e.event === "widget")?.data?.type).toBe("QUIZ_WIDGET");
    expect(events.find((e) => e.event === "done")?.data?.reply).toContain("Here is the interactive card");

    const jsonRes = await (await POST(makeRequest("mulai quiz warna", false))).json();
    expect(jsonRes.isFallback).toBe(false);
    expect(jsonRes.widget?.type).toBe("QUIZ_WIDGET");
    expect(jsonRes.reply).toContain("Here is the interactive card");
  });
});
