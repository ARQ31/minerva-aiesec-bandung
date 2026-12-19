import { describe, it, expect, vi, afterEach } from "vitest";
import { runAgent, preSearchQuery, isTrivialGreeting, resolvePreAttachWidget } from "../lib/agent/run-agent";
import { getAgentConfig } from "../lib/agent/llm";

const sse = (o) => "data: " + JSON.stringify(o) + "\n\n";
const stream = (parts) => {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } }));
};
const textTurn = (t) => [sse({ choices: [{ delta: { content: t } }] }), "data: [DONE]\n\n"];
const toolTurn = (calls) => [
  sse({ choices: [{ delta: { tool_calls: calls.map((c, index) => ({ index, id: c.id, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }] }),
  "data: [DONE]\n\n",
];
const CFG = { baseUrl: "http://l", apiKey: "k", model: "m", timeoutMs: 5000, maxSteps: 5, maxSearches: 3, maxToolCallsPerTurn: 4, preSearch: true };

afterEach(() => vi.unstubAllGlobals());

describe("pre-search", () => {
  it("is on by default and can be turned off", () => {
    const base = { AGENT_LLM_BASE_URL: "http://x", AGENT_LLM_API_KEY: "k" };
    expect(getAgentConfig(base).preSearch).toBe(true);
    expect(getAgentConfig({ ...base, AGENT_PRESEARCH: "0" }).preSearch).toBe(false);
  });

  it("adds the previous question to short follow-ups", () => {
    expect(preSearchQuery("Apa warna resmi AIESEC in Bandung untuk feeds?")).toBe("Apa warna resmi AIESEC in Bandung untuk feeds?");
    expect(preSearchQuery("kalau yang sekunder?", [{ role: "user", content: "Apa warna utama AIESEC?" }, { role: "assistant", content: "Biru" }])).toBe(
      "Apa warna utama AIESEC? kalau yang sekunder?"
    );
  });

  it("searches before the first LLM call, so one LLM call can answer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream(textTurn("Warna utama AIESEC Blue #037EF3.")));
    vi.stubGlobal("fetch", fetchMock);
    const stepEvents = [];
    const r = await runAgent({ message: "apa kode hex warna resmi aiesec", config: CFG, onStep: (s) => stepEvents.push(s) });

    expect(fetchMock).toHaveBeenCalledTimes(1); // one LLM call in total
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body).messages;
    // Results and pre-attached widget context go in right before the question, never as past tool calls.
    expect(sent.map((m) => m.role)).toEqual(["system", "system", "system", "user"]);
    expect(sent[1].content).toMatch(/^KNOWLEDGE BASE RESULTS/);
    expect(sent[1].content).toContain("#037EF3");
    expect(sent[2].content).toMatch(/^PRE-ATTACHED WIDGET \(COLOR_SWATCH_WIDGET\)/);
    expect(JSON.stringify(sent)).not.toContain('"tool_calls"');
    expect(r.steps[0]).toMatchObject({ id: "presearch", tool: "search_guidelines", status: "done" });
    expect(stepEvents.map((s) => s.status)).toEqual(["running", "done"]);
    expect(r.sources.length).toBeGreaterThan(0);
  });

  it("does not offer the search tool when the pre-search found results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream(textTurn("jawaban")));
    vi.stubGlobal("fetch", fetchMock);
    await runAgent({ message: "apa kode hex warna resmi aiesec", config: CFG });
    const tools = JSON.parse(fetchMock.mock.calls[0][1].body).tools.map((t) => t.function.name);
    expect(tools).not.toContain("search_guidelines");
    expect(tools).toContain("check_contrast");
  });

  it("offers one search round when the pre-search found nothing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(stream(toolTurn([{ id: "s1", name: "search_guidelines", args: { query: "a" } }, { id: "s2", name: "search_guidelines", args: { query: "b" } }])))
      .mockResolvedValueOnce(stream(textTurn("jawaban")));
    vi.stubGlobal("fetch", fetchMock);
    // Only stopwords: the built-in retriever finds nothing for this.
    const r = await runAgent({ message: "yang dan di ke dari", config: CFG });
    expect(r.reply).toBe("jawaban");
    const firstTools = JSON.parse(fetchMock.mock.calls[0][1].body).tools.map((t) => t.function.name);
    const secondTools = JSON.parse(fetchMock.mock.calls[1][1].body).tools.map((t) => t.function.name);
    expect(firstTools).toContain("search_guidelines");
    expect(secondTools).not.toContain("search_guidelines");
    expect(secondTools).toContain("show_widget");
    expect(r.steps.filter((s) => s.tool === "search_guidelines")).toHaveLength(3);
  });

  it("is skipped for image reviews", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream(textTurn("ok")));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runAgent({ message: "review dong", attachment: { dataUrl: "data:image/png;base64,AA", palette: [] }, config: CFG });
    expect(r.steps).toEqual([]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages.map((m) => m.role)).toEqual(["system", "user"]);
  });

  it("a failed pre-search does not break the answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream(textTurn("tetap jawab"))));
    const tools = await import("../lib/agent/tools");
    const spy = vi.spyOn(tools.TOOLS.search_guidelines, "run").mockRejectedValueOnce(new Error("astra down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await runAgent({ message: "apa itu just real campaign aiesec", config: CFG });
    expect(r.reply).toBe("tetap jawab");
    expect(r.steps[0].status).toBe("error");
    spy.mockRestore();
  });

  it("skips pre-search for trivial greetings and keeps search_guidelines available", async () => {
    expect(isTrivialGreeting("halo!")).toBe(true);
    expect(isTrivialGreeting("makasih ya")).toBe(true);
    expect(isTrivialGreeting("pagi kak")).toBe(true);
    expect(isTrivialGreeting("oke min")).toBe(true);
    expect(isTrivialGreeting("halo apa warna biru aiesec?")).toBe(false);

    const fetchMock = vi.fn().mockResolvedValue(stream(textTurn("Hai juga!")));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runAgent({ message: "halo!", config: CFG });
    expect(r.reply).toBe("Hai juga!");
    expect(r.steps).toEqual([]);
    const tools = JSON.parse(fetchMock.mock.calls[0][1].body).tools.map((t) => t.function.name);
    expect(tools).toContain("search_guidelines");
    expect(tools).toContain("show_widget");
  });

  it("pre-attaches standard widget in 1 turn and omits show_widget from turn-1 tools", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream(textTurn("AIESEC Blue #037EF3.")));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runAgent({ message: "apa kode hex warna resmi aiesec", config: CFG });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r.widgets[0]?.type).toBe("COLOR_SWATCH_WIDGET");
    const tools = JSON.parse(fetchMock.mock.calls[0][1].body).tools.map((t) => t.function.name);
    expect(tools).not.toContain("show_widget");
    expect(tools).toContain("check_contrast");
  });

  it("matches pure brand intents and excludes other-tool or ambiguous prompts", () => {
    expect(resolvePreAttachWidget("apa kode hex warna resmi aiesec")).toBe("COLOR_SWATCH");
    expect(resolvePreAttachWidget("aturan clearspace logo aiesec")).toBe("LOGO_CLEARSPACE");
    expect(resolvePreAttachWidget("singkatan resmi GV GTa GTe")).toBe("PRODUCT_GLOSSARY");
    expect(resolvePreAttachWidget("siapa PIC approval konten?")).toBe("APPROVAL_PIC");

    expect(resolvePreAttachWidget("tolong cek penulisan caption ini: gabung GT sekarang")).toBeNull();
    expect(resolvePreAttachWidget("apakah teks putih di atas warna kuning aman?")).toBeNull();
    expect(resolvePreAttachWidget("apa itu Parahyangan Essence?")).toBeNull();
    expect(resolvePreAttachWidget("tolong linter teks produk ini")).toBeNull();
    expect(resolvePreAttachWidget("cek folder drive logo terbaru")).toBeNull();
    expect(resolvePreAttachWidget("resep nasi goreng warna merah")).toBeNull();
  });

  it("clears a pre-attached widget when the model declines as off-topic", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(stream(textTurn("Fokus dulu yuk! Aku khusus bantu soal branding dan desain AIESEC in Bandung.")));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runAgent({ message: "desain warna baju lebaran", config: CFG });

    expect(r.widgets).toEqual([]);
    expect(r.widgetType).toBeNull();
  });
});
