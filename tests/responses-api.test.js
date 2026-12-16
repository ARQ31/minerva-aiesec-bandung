import { describe, it, expect, vi, afterEach } from "vitest";
import { getAgentConfig, streamChat, completeJson, toResponsesInput, toResponsesTools } from "../lib/agent/llm";
import { runAgent } from "../lib/agent/run-agent";

const sse = (obj) => `event: ${obj.type}\ndata: ${JSON.stringify(obj)}\n\n`;
const stream = (parts, status = 200) => {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } }), { status });
};
const CFG = { baseUrl: "http://llm.test/v1", apiKey: "k", model: "gpt-6-luna", api: "responses", maxOutputTokens: 500, timeoutMs: 5000, maxSteps: 5 };

const toolTurn = (calls) => [
  sse({ type: "response.created", response: {} }),
  ...calls.flatMap((c, i) => {
    const args = JSON.stringify(c.args);
    return [
      sse({ type: "response.output_item.added", output_index: i, item: { type: "function_call", call_id: c.id, name: c.name, arguments: "" } }),
      sse({ type: "response.function_call_arguments.delta", output_index: i, delta: args.slice(0, 5) }),
      sse({ type: "response.function_call_arguments.delta", output_index: i, delta: args.slice(5) }),
      sse({ type: "response.function_call_arguments.done", output_index: i, arguments: args }),
    ];
  }),
  sse({ type: "response.completed", response: { usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } } }),
];
const textTurn = (...parts) => [
  ...parts.map((delta) => sse({ type: "response.output_text.delta", output_index: 0, delta })),
  sse({ type: "response.completed", response: { usage: { input_tokens: 50, output_tokens: 10 } } }),
];

afterEach(() => vi.unstubAllGlobals());

describe("API selection", () => {
  const base = { AGENT_LLM_BASE_URL: "http://x", AGENT_LLM_API_KEY: "k" };
  it("uses /responses for gpt-6 models and /chat/completions otherwise", () => {
    expect(getAgentConfig({ ...base, AGENT_MODEL: "gpt-6-luna" }).api).toBe("responses");
    expect(getAgentConfig({ ...base, AGENT_MODEL: "deepseek-v4-flash" }).api).toBe("chat");
    expect(getAgentConfig({ ...base, AGENT_MODEL: "deepseek-v4-flash", AGENT_LLM_API: "responses" }).api).toBe("responses");
    expect(getAgentConfig({ ...base, AGENT_MODEL: "gpt-6-luna", AGENT_LLM_API: "chat" }).api).toBe("chat");
    expect(getAgentConfig({ ...base, AGENT_MODEL: "gpt-6-luna", AGENT_LLM_API: "bogus" }).api).toBe("responses");
  });
});

describe("format conversion", () => {
  it("maps chat messages, tool calls, tool results and images", () => {
    const items = toResponsesInput([
      { role: "system", content: "sys" },
      { role: "user", content: [{ type: "text", text: "lihat" }, { type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "lint_copy", arguments: '{"text":"x"}' } }] },
      { role: "tool", tool_call_id: "c1", content: '{"ok":true}' },
      { role: "assistant", content: "jawaban" },
    ]);
    expect(items).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: [{ type: "input_text", text: "lihat" }, { type: "input_image", image_url: "data:image/png;base64,AA" }] },
      { type: "function_call", call_id: "c1", name: "lint_copy", arguments: '{"text":"x"}' },
      { type: "function_call_output", call_id: "c1", output: '{"ok":true}' },
      { role: "assistant", content: "jawaban" },
    ]);
  });

  it("flattens tool definitions", () => {
    expect(toResponsesTools([{ type: "function", function: { name: "a", description: "d", parameters: { type: "object" } } }])).toEqual([
      { type: "function", name: "a", description: "d", parameters: { type: "object" } },
    ]);
  });
});

describe("streamResponses", () => {
  it("collects tool calls and usage, sends store:false and max_output_tokens", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream(toolTurn([
      { id: "c1", name: "search_guidelines", args: { query: "tone of voice" } },
      { id: "c2", name: "check_contrast", args: { foreground: "white", background: "navy" } },
    ])));
    vi.stubGlobal("fetch", fetchMock);
    const r = await streamChat({ config: CFG, messages: [{ role: "user", content: "hi" }], tools: [{ type: "function", function: { name: "search_guidelines", parameters: {} } }] });
    expect(r.toolCalls).toEqual([
      { id: "c1", name: "search_guidelines", arguments: '{"query":"tone of voice"}' },
      { id: "c2", name: "check_contrast", arguments: '{"foreground":"white","background":"navy"}' },
    ]);
    expect(r.usage.total_tokens).toBe(120);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://llm.test/v1/responses");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: "gpt-6-luna", store: false, max_output_tokens: 500, stream: true, tool_choice: "auto" });
    expect(body.temperature).toBeUndefined();
    expect(body.tools[0]).toEqual({ type: "function", name: "search_guidelines", parameters: {} });
  });

  it("streams text and computes total tokens when missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream(textTurn("Halo ", "bestie"))));
    const tokens = [];
    const r = await streamChat({ config: CFG, messages: [], onToken: (t) => tokens.push(t) });
    expect(r.content).toBe("Halo bestie");
    expect(tokens).toEqual(["Halo ", "bestie"]);
    expect(r.usage.total_tokens).toBe(60);
    expect(r.toolCalls).toEqual([]);
  });

  it("throws on HTTP errors and failed responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad", { status: 400 })));
    await expect(streamChat({ config: CFG, messages: [] })).rejects.toMatchObject({ code: "http_400" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream([sse({ type: "response.failed", response: { error: { message: "boom" } } })])));
    await expect(streamChat({ config: CFG, messages: [] })).rejects.toMatchObject({ code: "stream_error" });
  });

  it("runs the whole agent loop over /responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(stream(toolTurn([{ id: "c1", name: "check_contrast", args: { foreground: "white", background: "#FFC845" } }])))
      .mockResolvedValueOnce(stream(textTurn("Kontrasnya 1.54:1, jangan dipakai.")));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runAgent({ message: "putih di kuning?", config: { ...CFG, maxToolCallsPerTurn: 4, maxSearches: 3 } });
    expect(r.reply).toBe("Kontrasnya 1.54:1, jangan dipakai.");
    expect(r.steps[0]).toMatchObject({ tool: "check_contrast", status: "done" });
    const second = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(second.input.filter((i) => i.type === "function_call_output")).toHaveLength(1);
    expect(second.input.find((i) => i.type === "function_call").call_id).toBe("c1");
    expect(r.tokens).toBe(120 + 60);
  });
});

describe("completeJson over /responses", () => {
  it("asks for a JSON object and reads output_text", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: '{"checks":[]}' }] }],
      usage: { input_tokens: 10, output_tokens: 5 },
    })));
    vi.stubGlobal("fetch", fetchMock);
    const r = await completeJson({ config: CFG, messages: [{ role: "user", content: "x" }] });
    expect(r.json).toEqual({ checks: [] });
    expect(r.usage.total_tokens).toBe(15);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.text).toEqual({ format: { type: "json_object" } });
    expect(body.store).toBe(false);
  });
});
