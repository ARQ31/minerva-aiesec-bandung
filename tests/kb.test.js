import { describe, it, expect, vi, afterEach } from "vitest";
import { chunkPages, cleanText, needsOcr, CHUNK_TARGET } from "../lib/kb/chunk.js";
import { shorten, toPgVector, embedTexts, getEmbedConfig, EMBED_DIMS } from "../lib/kb/embed.js";
import { createSupabaseRetriever } from "../lib/agent/retrievers/supabase";
import { createLocalRetriever } from "../lib/agent/retrievers/local";
import { getRetriever } from "../lib/agent/retrievers";

afterEach(() => vi.unstubAllGlobals());

describe("chunking", () => {
  it("cleans extractor noise", () => {
    expect(cleanText("<!-- image --> brand-\nguideline   text\n\n\n\nnext")).toBe("brandguideline text\n\nnext");
  });

  it("detects image-only pages", () => {
    expect(needsOcr("<!-- image --> <!-- image -->")).toBe(true);
    expect(needsOcr("12")).toBe(true);
    expect(needsOcr("The AIESEC logo must always keep its clearspace around it.")).toBe(false);
  });

  it("builds ~1200-char chunks with overlap and keeps the start page", () => {
    const para = (n) => `Paragraph ${n}. ` + "Brand rules matter for every piece of content we publish. ".repeat(6);
    const pages = [
      { page: 1, text: [1, 2, 3].map(para).join("\n\n") },
      { page: 2, text: [4, 5, 6, 7].map(para).join("\n\n") },
      { page: 3, text: "" },
    ];
    const chunks = chunkPages(pages);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.content.length <= CHUNK_TARGET + 250)).toBe(true);
    expect(chunks[0].page).toBe(1);
    expect(chunks.at(-1).page).toBe(2);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
    // overlap: the start of chunk 2 repeats the end of chunk 1
    const tail = chunks[0].content.slice(-60).split(" ").slice(2, 6).join(" ");
    expect(chunks[1].content).toContain(tail);
  });

  it("splits a single giant paragraph", () => {
    const chunks = chunkPages([{ page: 1, text: "word ".repeat(1000) }]);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
  });

  it("drops chunks without real text", () => {
    expect(chunkPages([{ page: 1, text: "<!-- image --> 1 2 3" }])).toEqual([]);
  });
});

describe("embeddings", () => {
  it("shortens to 768 dims with unit length", () => {
    const v = shorten(Array.from({ length: 3072 }, (_, i) => (i % 7) - 3));
    expect(v).toHaveLength(EMBED_DIMS);
    expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    expect(toPgVector([0.12345678, -1])).toBe("[0.1234568,-1]");
  });

  it("uses the agent gateway by default and keeps input order", async () => {
    const cfg = getEmbedConfig({ AGENT_LLM_BASE_URL: "http://gw/v1/", AGENT_LLM_API_KEY: "k" });
    expect(cfg).toEqual({ baseUrl: "http://gw/v1", apiKey: "k", model: "gemini/gemini-embedding-001" });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ index: 1, embedding: Array(3072).fill(2) }, { index: 0, embedding: Array(3072).fill(1) }] }))
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await embedTexts(cfg, ["a", "b"]);
    expect(out).toHaveLength(2);
    expect(out[0][0]).toBeCloseTo(1 / Math.sqrt(768));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ model: "gemini/gemini-embedding-001", input: ["a", "b"] });
    expect(fetchMock.mock.calls[0][0]).toBe("http://gw/v1/embeddings");
  });

  it("throws a clear error on HTTP failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "nope" } }), { status: 403 })));
    await expect(embedTexts({ baseUrl: "http://x", apiKey: "k", model: "m" }, ["a"])).rejects.toThrow(/403.*nope/);
  });
});

describe("supabase retriever", () => {
  it("embeds the query and calls the hybrid search RPC", async () => {
    const fetchMock = vi.fn(async (url) =>
      String(url).includes("/embeddings")
        ? new Response(JSON.stringify({ data: [{ index: 0, embedding: Array(3072).fill(0.5) }] }))
        : new Response(JSON.stringify([{ id: 1, content: "Press statements are more formal.", page: 70, document_name: "AIESEC BlueBook 2022 - 21_11_23", similarity: 0.7471, score: 0.03 }]))
    );
    vi.stubGlobal("fetch", fetchMock);
    const r = createSupabaseRetriever({ url: "https://p.supabase.co", serviceKey: "sb_secret_x", embedCfg: { baseUrl: "http://gw", apiKey: "k", model: "m" } });
    const res = await r.search("tone press release?", { limit: 10 });
    expect(res).toEqual([{ text: "[hal. 70] Press statements are more formal.", source: "AIESEC BlueBook 2022 - 21_11_23", score: 0.747 }]);
    const rpc = fetchMock.mock.calls.find(([u]) => String(u).includes("rpc/match_kb_chunks"));
    const body = JSON.parse(rpc[1].body);
    expect(body.match_count).toBe(10);
    expect(body.query_text).toBe("tone press release?");
    expect(body.query_embedding.startsWith("[")).toBe(true);
  });

  it("is selected only with RETRIEVER=supabase and all settings present", () => {
    const env = { SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", AGENT_LLM_BASE_URL: "http://gw", AGENT_LLM_API_KEY: "k" };
    expect(getRetriever({ ...env, RETRIEVER: "supabase" }).name).toBe("supabase");
    expect(getRetriever(env).name).toBe("local");
    expect(getRetriever({ ...env, RETRIEVER: "supabase", AGENT_LLM_API_KEY: "" }).name).toBe("local");
  });

  it("expands LnP aliases in query_text and falls back to Supabase FTS when embeddings return 422", async () => {
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes("/embeddings")) {
        return new Response(JSON.stringify({ error: { message: "ExceededBudget" } }), { status: 422 });
      }
      if (u.includes("/rest/v1/kb_chunks")) {
        return new Response(
          JSON.stringify([
            {
              page: 23,
              content: "OB and L&P Color. Loud & Proud Main HEX #0B5394 Secondary HEX #CC0000.",
              kb_documents: { name: "Parahyangan Essence AIESEC in Bandung [Version 24.1]" },
            },
          ])
        );
      }
      return new Response("[]");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const r = createSupabaseRetriever({
      url: "https://p.supabase.co",
      serviceKey: "sb_secret_x",
      embedCfg: { baseUrl: "http://gw", apiKey: "k", model: "m" },
    });
    const res = await r.search("color palette LnP?", { limit: 6 });
    expect(res.some((x) => x.text.includes("#0B5394") && x.text.includes("#CC0000"))).toBe(true);
    const ftsCall = fetchMock.mock.calls.find(([u]) => String(u).includes("/rest/v1/kb_chunks"));
    expect(ftsCall).toBeDefined();
    expect(decodeURIComponent(String(ftsCall[0]))).toContain("loud");
  });
});

describe("local retriever coverage", () => {
  it("finds Bandung local palettes (LnP / L&P / Loud & Proud) and AIDN initiative gradients", async () => {
    const local = createLocalRetriever();
    const lnpHits = await local.search("color palette LnP", { limit: 5 });
    expect(lnpHits.some((h) => h.text.includes("Loud & Proud") && h.text.includes("#0B5394") && h.text.includes("#CC0000"))).toBe(true);

    const ampHits = await local.search("warna L&P bandung", { limit: 5 });
    expect(ampHits.some((h) => h.text.includes("#0B5394"))).toBe(true);

    const aflHits = await local.search("gradient warna AFL", { limit: 5 });
    expect(aflHits.some((h) => h.text.includes("#FFC602") && h.text.includes("#FFAB40"))).toBe(true);
  });
});
