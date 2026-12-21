import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { runAgent, countRepeatedUserTurns } from "../lib/agent/run-agent";
import { buildSystemPrompt } from "../lib/agent/system-prompt";
import { getAgentConfig } from "../lib/agent/llm";

const CONFIG = { baseUrl: "http://llm.test/v1", apiKey: "k", model: "m", timeoutMs: 5000, maxSteps: 5 };

// OpenAI-style streaming chunks.
const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const textChunks = (...parts) => [
  ...parts.map((content) => sse({ choices: [{ delta: { content } }] })),
  sse({ choices: [{ delta: {}, finish_reason: "stop" }] }),
  "data: [DONE]\n\n",
];
const toolChunks = (calls) => [
  // Arguments split across chunks, like real providers do.
  ...calls.flatMap((c, index) => {
    const args = JSON.stringify(c.args);
    const mid = Math.floor(args.length / 2);
    return [
      sse({ choices: [{ delta: { tool_calls: [{ index, id: c.id, function: { name: c.name, arguments: args.slice(0, mid) } }] } }] }),
      sse({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(mid) } }] } }] }),
    ];
  }),
  sse({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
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

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getAgentConfig", () => {
  it("is null unless base URL and key are set", () => {
    expect(getAgentConfig({})).toBeNull();
    expect(getAgentConfig({ AGENT_LLM_BASE_URL: "http://x/v1/" , AGENT_LLM_API_KEY: "k" })).toMatchObject({
      baseUrl: "http://x/v1",
      model: "gpt-4.1-mini",
      maxSteps: 5,
    });
  });
});

describe("runAgent", () => {
  it("runs tools in parallel, feeds results back, and streams the answer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        streamResponse(
          toolChunks([
            { id: "c1", name: "search_guidelines", args: { query: "warna hex resmi" } },
            { id: "c2", name: "show_widget", args: { type: "COLOR_SWATCH" } },
          ])
        )
      )
      .mockResolvedValueOnce(streamResponse(textChunks("Warna utama ", "**AIESEC Blue**.")));
    vi.stubGlobal("fetch", fetchMock);

    const tokens = [];
    const stepEvents = [];
    const result = await runAgent({
      message: "apa warna resmi?",
      config: CONFIG,
      onToken: (t) => tokens.push(t),
      onStep: (s) => stepEvents.push(s),
    });

    expect(result.reply).toBe("Warna utama **AIESEC Blue**.");
    expect(tokens.join("")).toBe("Warna utama **AIESEC Blue**.");
    expect(result.widgetType).toBe("COLOR_SWATCH_WIDGET");
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.steps.map((s) => [s.tool, s.status])).toEqual([
      ["search_guidelines", "done"],
      ["show_widget", "done"],
    ]);
    // Each step is reported as running, then done.
    expect(stepEvents.filter((s) => s.id === "c1").map((s) => s.status)).toEqual(["running", "done"]);

    // Second request carries the assistant tool_calls and both tool results.
    const second = JSON.parse(fetchMock.mock.calls[1][1].body);
    const toolMsgs = second.messages.filter((m) => m.role === "tool");
    expect(toolMsgs.map((m) => m.tool_call_id)).toEqual(["c1", "c2"]);
    expect(JSON.parse(toolMsgs[0].content).results.length).toBeGreaterThan(0);
    expect(second.messages[0].role).toBe("system");
    expect(fetchMock.mock.calls[0][0]).toBe("http://llm.test/v1/chat/completions");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer k");
  });

  it("answers directly when no tool is needed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(textChunks("Eits bestie, fokus dulu yuk!"))));
    const result = await runAgent({ message: "resep nasi goreng", config: CONFIG });
    expect(result.reply).toBe("Eits bestie, fokus dulu yuk!");
    expect(result.steps).toEqual([]);
    expect(result.widgetType).toBeNull();
  });

  it("reports bad tool arguments as a tool error instead of crashing", async () => {
    const badArgs = [
      sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: "b1", function: { name: "lint_copy", arguments: "{not json" } }] } }] }),
      "data: [DONE]\n\n",
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(streamResponse(badArgs))
      .mockResolvedValueOnce(streamResponse(textChunks("ok")));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runAgent({ message: "cek caption", config: CONFIG });
    expect(result.steps[0].status).toBe("error");
    const toolMsg = JSON.parse(fetchMock.mock.calls[1][1].body).messages.find((m) => m.role === "tool");
    expect(JSON.parse(toolMsg.content).error).toMatch(/JSON/);
  });

  it("stops offering tools on the last step so the loop always ends", async () => {
    const loop = () =>
      streamResponse(toolChunks([{ id: `x${Math.random()}`, name: "check_contrast", args: { foreground: "white", background: "navy" } }]));
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => loop())
      .mockImplementationOnce(async () => streamResponse(textChunks("final")));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runAgent({ message: "kontras?", config: { ...CONFIG, maxSteps: 2 } });
    expect(result.reply).toBe("final");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).tools).toBeDefined();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).tools).toBeUndefined();
  });

  it("throws on LLM HTTP errors with an http_<status> code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 401 })));
    await expect(runAgent({ message: "halo", config: CONFIG })).rejects.toMatchObject({ code: "http_401" });
  });

  it("hints to shorten payload when tool JSON truncates on length and suppresses leaked DSML markup on the final turn", async () => {
    const truncated = [
      sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: "t1", function: { name: "propose_create_raw_material", arguments: '{"title":"Long' } }] } }] }),
      sse({ choices: [{ delta: {}, finish_reason: "length" }] }),
      "data: [DONE]\n\n",
    ];
    const leakedDsml = textChunks(
      "< | DSML | calls>\n",
      '< | DSML | invoke name="propose_create_raw_material">\n< | DSML | parameter name="title">Test</ | DSML | parameter>'
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(streamResponse(truncated))
      .mockResolvedValueOnce(streamResponse(leakedDsml));
    vi.stubGlobal("fetch", fetchMock);

    const emitted = [];
    let resets = 0;
    const result = await runAgent({
      message: "buatkan raw material",
      config: { ...CONFIG, maxSteps: 2 },
      onToken: (t) => emitted.push(t),
      onReset: () => resets++,
    });

    const secondReq = JSON.parse(fetchMock.mock.calls[1][1].body);
    const toolMsg = secondReq.messages.find((m) => m.role === "tool");
    expect(JSON.parse(toolMsg.content).error).toContain("truncated");
    expect(secondReq.messages.at(-1)).toMatchObject({ role: "system" });
    expect(secondReq.messages.at(-1).content).toContain("XML/DSML");

    expect(resets).toBeGreaterThan(0);
    expect(result.reply).not.toContain("DSML");
    expect(result.reply).toContain("terlalu panjang");
    expect(result.cacheable).toBe(false);
    expect(emitted.join("")).not.toContain("DSML");
  });
});

describe("persona language mirroring & repeat escalation", () => {
  it("buildSystemPrompt enables ID/EN mirroring, zero-emoji guardrail, and no hardcoded profanity or roast scripts", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain("LANGUAGE MIRRORING");
    expect(prompt).toContain("Every new conversation starts fresh");
    expect(prompt).toContain("STRICT ZERO-EMOJI RULE");
    expect(prompt.toLowerCase()).not.toContain("goblok");
    expect(prompt.toLowerCase()).not.toContain("tolol");
    expect(prompt.toLowerCase()).not.toContain("bangsat");
    expect(prompt.toLowerCase()).not.toContain("anjing");
  });

  it("countRepeatedUserTurns starts at 0 per conversation, ignores unanswered retries, and ignores distinct follow-ups", () => {
    const history = [
      { role: "user", content: "Apa warna utama AIESEC?" },
      { role: "assistant", content: "AIESEC Blue #037EF3." },
    ];
    expect(countRepeatedUserTurns("Apa warna utama AIESEC?", [])).toBe(0);
    expect(countRepeatedUserTurns("Apa warna utama AIESEC?", history)).toBe(1);
    expect(countRepeatedUserTurns("warna utama aiesec apa sih min?", history)).toBe(1);
    expect(countRepeatedUserTurns("Apa warna sekunder AIESEC?", history)).toBe(0);
    expect(countRepeatedUserTurns("lanjut?", history)).toBe(0);
    expect(
      countRepeatedUserTurns("Apa warna utama AIESEC?", [
        { role: "user", content: "Apa warna utama AIESEC?" },
      ])
    ).toBe(0);

    const twoRepeats = [
      ...history,
      { role: "user", content: "warna utama aiesec apa ya?" },
      { role: "assistant", content: "Baru dijawab barusan." },
    ];
    expect(countRepeatedUserTurns("min warna utama aiesec apa dong?", twoRepeats)).toBe(2);
  });

  it("runAgent stays normal on 1st-2nd ask and corrections, then escalates playfully across Level 2, 3, and 4 without profanity", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(streamResponse(textChunks("AIESEC Blue #037EF3 ya!")))
      .mockResolvedValueOnce(streamResponse(textChunks("Makasih infonya, aku cek guideline resmi dulu.")))
      .mockResolvedValueOnce(streamResponse(textChunks("Eh ini baru kita bahas di atas, #037EF3.")))
      .mockResolvedValueOnce(streamResponse(textChunks("Masih penasaran? #037EF3.")))
      .mockResolvedValueOnce(streamResponse(textChunks("Catat di notes yuk, #037EF3.")));
    vi.stubGlobal("fetch", fetchMock);

    const oneRepeat = [
      { role: "user", content: "Apa warna utama AIESEC?" },
      { role: "assistant", content: "AIESEC Blue #037EF3." },
    ];
    await runAgent({ message: "warna utama aiesec apa sih?", history: oneRepeat, config: CONFIG });
    const sent2 = JSON.parse(fetchMock.mock.calls[0][1].body).messages;
    expect(sent2[0].content).not.toContain("[REPEAT CONTEXT:");

    const repeatedCorrection = [
      { role: "user", content: "oiya sekarang sudah tidak menggunakan raleway ya di LnP, pakai lato" },
      { role: "assistant", content: "Di dokumen resmi masih Raleway." },
      { role: "user", content: "oiya sekarang sudah tidak menggunakan raleway ya di LnP, pakai lato" },
      { role: "assistant", content: "Di dokumen resmi masih Raleway." },
    ];
    await runAgent({
      message: "oiya sekarang sudah tidak menggunakan raleway ya di LnP, pakai lato",
      history: repeatedCorrection,
      config: CONFIG,
    });
    const sentCorr = JSON.parse(fetchMock.mock.calls[1][1].body).messages;
    expect(sentCorr[0].content).not.toContain("[REPEAT CONTEXT:");

    const twoRepeats = [
      ...oneRepeat,
      { role: "user", content: "warna utama aiesec apa sih?" },
      { role: "assistant", content: "AIESEC Blue #037EF3 ya!" },
    ];
    await runAgent({ message: "Apa warna utama AIESEC dong?", history: twoRepeats, config: CONFIG });
    const sent3 = JSON.parse(fetchMock.mock.calls[2][1].body).messages;
    expect(sent3.map((m) => m.role)).toEqual(["system", "user", "assistant", "user", "assistant", "user"]);
    expect(sent3[0].content).toContain("Trigger Level 2 GENTLE TEASE");
    expect(sent3[0].content.toLowerCase()).not.toContain("goblok");

    const threeRepeats = [
      ...twoRepeats,
      { role: "user", content: "Apa warna utama AIESEC dong?" },
      { role: "assistant", content: "Eh ini baru kita bahas di atas, #037EF3." },
    ];
    await runAgent({ message: "min warna utama aiesec apa?", history: threeRepeats, config: CONFIG });
    const sent4 = JSON.parse(fetchMock.mock.calls[3][1].body).messages;
    expect(sent4[0].content).toContain("Trigger Level 3 PLAYFUL SARCASM");

    const fourRepeats = [
      ...threeRepeats,
      { role: "user", content: "min warna utama aiesec apa?" },
      { role: "assistant", content: "Masih penasaran? #037EF3." },
    ];
    await runAgent({ message: "warna utama aiesec apaan sih?", history: fourRepeats, config: CONFIG });
    const sent5 = JSON.parse(fetchMock.mock.calls[4][1].body).messages;
    expect(sent5[0].content).toContain("Trigger Level 4 LIGHT DEADPAN");
  });
});
