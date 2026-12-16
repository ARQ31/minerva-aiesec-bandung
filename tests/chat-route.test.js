import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let ipCounter = 0;
const nextIp = () => `10.0.0.${++ipCounter}`;

function makeRequest(body, { ip = nextIp(), headers = {} } = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const agentOk = (text = "Jawaban dari Agent") => {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(enc.encode(sse({ choices: [{ delta: { content: text } }] })));
        c.enqueue(enc.encode("data: [DONE]\n\n"));
        c.close();
      },
    }),
    { status: 200 }
  );
};

const abortError = () => Object.assign(new Error("aborted"), { name: "AbortError" });

// Loads a fresh route module so env vars (read at import time) take effect.
async function loadRoute(env = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../app/api/chat/route.js");
}

const AGENT_ENV = {
  AGENT_LLM_BASE_URL: "http://llm.test/v1",
  AGENT_LLM_API_KEY: "test-api-key",
};

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/chat - validation", () => {
  it("rejects an empty message with 400", async () => {
    const { POST } = await loadRoute();
    const res = await POST(makeRequest({ message: "   " }));
    expect(res.status).toBe(400);
  });

  it("rejects malformed JSON with 400", async () => {
    const { POST } = await loadRoute();
    const res = await POST(makeRequest("not json"));
    expect(res.status).toBe(400);
  });

  it("accepts exactly 1000 characters", async () => {
    const { POST } = await loadRoute();
    const res = await POST(makeRequest({ message: "a".repeat(1000) }));
    expect(res.status).toBe(200);
  });

  it("rejects more than 1000 characters with 413", async () => {
    const { POST } = await loadRoute();
    const res = await POST(makeRequest({ message: "a".repeat(1001) }));
    expect(res.status).toBe(413);
  });

  it("rejects a large content-length with 413", async () => {
    const { POST } = await loadRoute();
    const res = await POST(makeRequest({ message: "halo" }, { headers: { "content-length": "2000000" } }));
    expect(res.status).toBe(413);
  });
});

describe("POST /api/chat - rate limiting", () => {
  it("returns 429 with Retry-After after 20 requests from one IP", async () => {
    const { POST } = await loadRoute();
    const ip = nextIp();
    const statuses = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await POST(makeRequest({ message: "halo" }, { ip }))).status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);

    const blocked = await POST(makeRequest({ message: "halo" }, { ip }));
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("does not limit a different IP", async () => {
    const { POST } = await loadRoute();
    const ip = nextIp();
    for (let i = 0; i < 20; i++) await POST(makeRequest({ message: "halo" }, { ip }));
    const res = await POST(makeRequest({ message: "halo" }));
    expect(res.status).toBe(200);
  });
});

describe("POST /api/chat - fallback engine", () => {
  it("falls back with reason not_configured when agent env is missing", async () => {
    const { POST } = await loadRoute();
    const data = await (await POST(makeRequest({ message: "apa warna resmi?" }))).json();
    expect(data.isFallback).toBe(true);
    expect(data.isLive).toBe(false);
    expect(data.fallbackReason).toBe("not_configured");
    expect(data.widget.type).toBe("COLOR_SWATCH_WIDGET");
  });

  it("refuses off-topic questions without a widget", async () => {
    const { POST } = await loadRoute();
    const data = await (await POST(makeRequest({ message: "resep nasi goreng" }))).json();
    expect(data.source).toMatch(/Guardrails/);
    expect(data.widget).toBeNull();
  });
});

describe("POST /api/chat - answer cache", () => {
  it("serves a repeated question from cache without calling the LLM again", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => agentOk("Jawaban pertama"));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    const first = await (await POST(makeRequest({ message: "Apa warna resmi?" }))).json();
    const second = await (await POST(makeRequest({ message: "  apa WARNA resmi? " }))).json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.reply).toBe("Jawaban pertama");
    expect(second.isLive).toBe(true);
    expect(second.isFallback).toBe(false);
  });

  it("does not cache fallback answers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(agentOk("Sudah pulih"));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    const first = await (await POST(makeRequest({ message: "halo" }))).json();
    const second = await (await POST(makeRequest({ message: "halo" }))).json();

    expect(first.isFallback).toBe(true);
    expect(second.reply).toBe("Sudah pulih");
    expect(second.cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("can be disabled with AGENT_CACHE_TTL_MS=0", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => agentOk());
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute({ ...AGENT_ENV, AGENT_CACHE_TTL_MS: "0" });

    await POST(makeRequest({ message: "halo" }));
    await POST(makeRequest({ message: "halo" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still applies rate limiting to cached answers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => agentOk()));
    const { POST } = await loadRoute(AGENT_ENV);
    const ip = nextIp();
    for (let i = 0; i < 20; i++) await POST(makeRequest({ message: "halo" }, { ip }));
    const res = await POST(makeRequest({ message: "halo" }, { ip }));
    expect(res.status).toBe(429);
  });
});

describe("POST /api/chat - live agent", () => {
  it("returns the live answer with no fallback flag", async () => {
    const fetchMock = vi.fn().mockResolvedValue(agentOk());
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute(AGENT_ENV);

    const data = await (await POST(makeRequest({ message: "halo" }))).json();
    expect(data.isLive).toBe(true);
    expect(data.isFallback).toBe(false);
    expect(data.fallbackReason).toBeNull();
    expect(data.reply).toBe("Jawaban dari Agent");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://llm.test/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer test-api-key");
  });

  it("never leaks the API key in the response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(agentOk()));
    const { POST } = await loadRoute(AGENT_ENV);
    const body = await (await POST(makeRequest({ message: "halo" }))).text();
    expect(body).not.toContain("test-api-key");
  });

  it("falls back with agent_http_<status> on upstream HTTP errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("no", { status: 401 })));
    const { POST } = await loadRoute(AGENT_ENV);

    const data = await (await POST(makeRequest({ message: "halo" }))).json();
    expect(data.isFallback).toBe(true);
    expect(data.fallbackReason).toBe("agent_http_401");
  });

  it("reports agent_unreachable on network errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    const { POST } = await loadRoute(AGENT_ENV);

    const data = await (await POST(makeRequest({ message: "halo" }))).json();
    expect(data.fallbackReason).toBe("agent_unreachable");
  });

  it("reports agent_empty_response when LLM returns empty text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(agentOk("")));
    const { POST } = await loadRoute(AGENT_ENV);

    const data = await (await POST(makeRequest({ message: "halo" }))).json();
    expect(data.fallbackReason).toBe("agent_empty_response");
  });

  it("strips any accidental [[WIDGET:...]] tag from JSON agent reply", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(agentOk("Ini aturan logo [[WIDGET:LOGO_CLEARSPACE]]")));
    const { POST } = await loadRoute(AGENT_ENV);

    const data = await (await POST(makeRequest({ message: "aturan" }))).json();
    expect(data.reply).toBe("Ini aturan logo");
    expect(data.widget.type).toBe("LOGO_CLEARSPACE_WIDGET");
  });

  it("times out cleanly when LLM hangs", async () => {
    const fetchMock = vi.fn().mockImplementation(
      (_url, { signal }) =>
        new Promise((_, reject) => signal.addEventListener("abort", () => reject(abortError())))
    );
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute({ ...AGENT_ENV, AGENT_TIMEOUT_MS: "50" });

    const data = await (await POST(makeRequest({ message: "halo" }))).json();
    expect(data.fallbackReason).toBe("agent_timeout");
  });
});
