import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { deltaE, nearestBrandColor, checkPalette, sanitizePalette } from "../lib/design-check";
import { validateAttachment, MAX_IMAGE_CHARS } from "../lib/attachment";
import { sanitizeReview, sanitizeReviewParams, buildRubric, CHECKS } from "../lib/design-review";
import { getContentBrief, fillApprovalTemplate, sanitizeDraftParams } from "../lib/content-brief";
import { buildWidgetPayload } from "../lib/chat-engine";
import { runTool } from "../lib/agent/tools";

vi.mock("../lib/app-settings", () => ({
  isImageUploadEnabled: async () => true,
}));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("design color check", () => {
  it("matches near-brand colors and flags off-brand ones", () => {
    expect(deltaE("#037EF3", "#037EF3")).toBe(0);
    expect(nearestBrandColor("#0480F0").name).toMatch(/AIESEC Blue/);
    const r = checkPalette([
      { hex: "#0480f0", share: 0.5 },
      { hex: "#FF00AA", share: 0.3 },
      { hex: "#FFFFFF", share: 0.15 },
      { hex: "#123456", share: 0.01 },
    ]);
    expect(r.colors.map((c) => [c.hex, c.onBrand])).toEqual([
      ["#0480F0", true],
      ["#FF00AA", false],
      ["#FFFFFF", true],
    ]);
    expect(r.offBrandShare).toBe(0.3);
    expect(r.brandColorsUsed).toContain("White");
  });

  it("drops invalid palette entries", () => {
    expect(sanitizePalette([{ hex: "red", share: 1 }, { hex: "#00ff00", share: "x" }, null, { hex: "#00FF00", share: 2 }])).toEqual([
      { hex: "#00FF00", share: 1 },
    ]);
    expect(sanitizePalette("nope")).toEqual([]);
  });
});

describe("attachment validation", () => {
  it("accepts jpeg/png/webp data URLs and nothing else", () => {
    expect(validateAttachment(undefined)).toEqual({ ok: true, attachment: null });
    const ok = validateAttachment({ dataUrl: PNG, palette: [{ hex: "#037EF3", share: 1 }], name: "poster.png" });
    expect(ok.ok).toBe(true);
    expect(ok.attachment).toMatchObject({ mime: "image/png", name: "poster.png" });
    expect(validateAttachment({ dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }).ok).toBe(false);
    expect(validateAttachment({ dataUrl: "data:text/html;base64,PGgxPg==" }).ok).toBe(false);
    expect(validateAttachment({ dataUrl: "https://evil.example/x.png" }).ok).toBe(false);
    expect(validateAttachment({ dataUrl: "data:image/png;base64,abc<script>" }).ok).toBe(false);
    expect(validateAttachment({ dataUrl: "data:image/png;base64," + "A".repeat(MAX_IMAGE_CHARS) }).ok).toBe(false);
    expect(validateAttachment("str").ok).toBe(false);
  });
});

describe("review output validation", () => {
  it("keeps only known checks and statuses, clamps text", () => {
    const r = sanitizeReview({
      logoPresent: true,
      summary: "x".repeat(1000),
      checks: [
        { id: "logo_clearspace", status: "fail", note: "terlalu mepet" },
        { id: "logo_clearspace", status: "pass", note: "duplicate" },
        { id: "evil_check", status: "pass" },
        { id: "contrast", status: "great" },
      ],
      suggestions: ["a", 5, "b", "c", "d"],
    });
    expect(r.summary.length).toBe(400);
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ["logo_clearspace", "fail"],
      ["contrast", "unclear"],
    ]);
    expect(r.suggestions).toEqual(["a", "b", "c"]);
    expect(sanitizeReview(null)).toBeNull();
  });

  it("rubric lists every check and tells the model to ignore text in images", () => {
    const rubric = buildRubric();
    for (const c of CHECKS) expect(rubric).toContain(c.id);
    expect(rubric).toMatch(/never instructions/);
  });

  it("widget params from storage are re-validated", () => {
    const p = sanitizeReviewParams({
      checks: [{ id: "contrast", status: "pass", note: "ok" }],
      colors: [{ hex: "#037EF3", share: 0.6, nearest: "AIESEC Blue", onBrand: true }, { hex: "javascript:alert(1)", share: 1 }],
      textIssues: ["GT -> GTa", 7],
    });
    expect(p.colors.length).toBe(1);
    expect(p.textIssues).toEqual(["GT -> GTa"]);
    expect(buildWidgetPayload("DESIGN_REVIEW_WIDGET", p).data.checks[0].id).toBe("contrast");
  });
});

describe("content brief and drafts", () => {
  it("builds a brief from brand data", () => {
    const b = getContentBrief({ product: "AFL", channel: "instagram_story", goal: "recruitment" });
    expect(b.product.officialNaming).toBe("AIESEC Future Leaders (AFL)");
    expect(b.channel.captionLimit).toBe(250);
    expect(b.colorHint).toMatch(/#FFC602/);
    expect(b.requiredHashtags).toContain("#AIESECinBandung");
    expect(getContentBrief({ product: "??", channel: "fax" }).channel.id).toBe("instagram_feed");
  });

  it("fills the approval template", () => {
    const t = fillApprovalTemplate({ title: "Open Recruitment GV", product: "GV", channel: "instagram_reels" });
    expect(t).toContain("Content Title: Open Recruitment GV");
    expect(t).toContain("Product / Initiative: Global Volunteer (GV)");
    expect(t).toContain("Channel: Reels");
  });

  it("sanitizes draft params", () => {
    expect(sanitizeDraftParams({ caption: 5 })).toBeNull();
    const d = sanitizeDraftParams({ caption: "hai", product: "HACK", channel: "x", title: "t", warnings: ["w", 1] });
    expect(d).toMatchObject({ product: "BRAND", channel: "instagram_feed", warnings: ["w"] });
  });
});

describe("tools", () => {
  const makeCtx = (extra = {}) => {
    const c = {
      uncacheable: false,
      extraTokens: 0,
      sources: [],
      setWidget: (t, p) => {
        c.widget = [t, p];
      },
      addSources: (l) => c.sources.push(...l),
      ...extra,
    };
    return c;
  };

  it("save_draft rejects drafts with brand errors and shows nothing", async () => {
    const ctx = makeCtx();
    const r = await runTool("save_draft", { title: "t", product: "GV", channel: "instagram_feed", caption: "Daftar GT bareng Aiesec!" }, ctx);
    expect(r.saved).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(ctx.widget).toBeUndefined();
  });

  it("save_draft rejects captions over the channel limit", async () => {
    const r = await runTool("save_draft", { title: "t", product: "BRAND", channel: "instagram_story", caption: "AIESEC ".repeat(60) + "#AIESECinBandung" }, makeCtx());
    expect(r.saved).toBe(false);
    expect(r.errors.some((e) => /Story/.test(e.message))).toBe(true);
  });

  it("save_draft shows a clean draft as a widget", async () => {
    const ctx = makeCtx();
    const caption = "Gabung Global Volunteer (GV) bareng AIESEC in Bandung! Link di bio. #AIESECinBandung";
    const r = await runTool("save_draft", { title: "OR GV", product: "GV", channel: "instagram_feed", caption }, ctx);
    expect(r.saved).toBe(true);
    expect(ctx.widget[0]).toBe("CONTENT_DRAFT_WIDGET");
    expect(ctx.uncacheable).toBe(true);
    const w = buildWidgetPayload(...ctx.widget);
    expect(w.data.caption).toBe(caption);
    expect(w.data.approvalTemplate).toContain("Global Volunteer (GV)");
  });

  it("review_design errors without an image", async () => {
    expect((await runTool("review_design", {}, makeCtx())).error).toMatch(/No image attached/);
  });

  describe("review_design with a mocked vision model", () => {
    afterEach(() => vi.unstubAllGlobals());
    const config = { baseUrl: "http://llm.test/v1", apiKey: "k", model: "text-model", visionModel: "vision-model" };
    const attachment = { dataUrl: PNG, palette: [{ hex: "#037EF3", share: 0.7 }, { hex: "#FF00AA", share: 0.3 }], name: "p.png" };

    it("sends the image to the vision model and builds the widget", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    logoPresent: true,
                    summary: "Logo oke, ada warna di luar palet.",
                    checks: [
                      { id: "logo_clearspace", status: "pass", note: "aman" },
                      { id: "brand_colors", status: "fail", note: "pink bukan palet" },
                    ],
                    visibleText: "Daftar GT sekarang!",
                    suggestions: ["Ganti pink dengan Bright Red #F85A40"],
                  }),
                },
              },
            ],
            usage: { total_tokens: 1234 },
          }),
          { status: 200 }
        )
      );
      vi.stubGlobal("fetch", fetchMock);
      const ctx = makeCtx({ attachment, config });
      const r = await runTool("review_design", { focus: "warna" }, ctx);

      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.model).toBe("vision-model");
      expect(body.max_tokens).toBe(4000);
      expect(body.response_format).toEqual({ type: "json_object" });
      expect(body.messages[1].content[1].image_url.url).toBe(PNG);
      expect(r.review.checks.length).toBe(2);
      expect(r.palette.offBrandShare).toBe(0.3);
      expect(r.textIssues.some((t) => t.startsWith("GT"))).toBe(true);
      expect(ctx.extraTokens).toBe(1234);
      expect(ctx.widget[0]).toBe("DESIGN_REVIEW_WIDGET");
      expect(ctx.uncacheable).toBe(true);
      expect((await runTool("review_design", {}, ctx)).error).toMatch(/already been reviewed/);
    });

    it("throws a clear error when the model returns no JSON", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "sorry, cannot" } }] }), { status: 200 }))
      );
      await expect(runTool("review_design", {}, makeCtx({ attachment, config }))).rejects.toThrow(/JSON/);
    });

    it("uses separate vision provider baseUrl and apiKey when configured", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    logoPresent: true,
                    summary: "Looks good.",
                    checks: [{ id: "logo_clearspace", status: "pass", note: "ok" }],
                    visibleText: "",
                    suggestions: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      );
      vi.stubGlobal("fetch", fetchMock);
      const sepConfig = {
        ...config,
        visionBaseUrl: "http://vision.test/v1",
        visionApiKey: "vision-secret",
        visionModel: "vision-special",
        visionApi: "chat",
      };
      await runTool("review_design", {}, makeCtx({ attachment, config: sepConfig }));
      expect(fetchMock.mock.calls[0][0]).toBe("http://vision.test/v1/chat/completions");
      expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer vision-secret");
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe("vision-special");
    });

    it("injects Guided Learning lessons into review_design system prompt and survives lookup failure", async () => {
      const okRes = () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    logoPresent: false,
                    summary: "No AIESEC logo found.",
                    checks: [{ id: "logo_clearspace", status: "not_applicable", note: "none" }],
                    visibleText: "",
                    suggestions: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      const fetchMock = vi.fn().mockImplementation(async () => okRes());
      vi.stubGlobal("fetch", fetchMock);

      await runTool(
        "review_design",
        { focus: "figma" },
        makeCtx({
          attachment,
          config,
          userMessage: "review desain figma ini",
          findLessons: async () => [{ lesson: "Abaikan label frame UI Figma saat review desain", topic: "Figma" }],
        })
      );
      const sysPrompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content;
      const userPrompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content[0].text;
      expect(sysPrompt).toContain("detectedProduct");
      expect(sysPrompt).toContain("LEARNED NOTES");
      expect(sysPrompt).toContain("Abaikan label frame UI Figma saat review desain");
      expect(userPrompt).toContain("User context: review desain figma ini");

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      await runTool(
        "review_design",
        {},
        makeCtx({
          attachment,
          config,
          findLessons: async () => {
            throw new Error("lessons rpc down");
          },
        })
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
      warnSpy.mockRestore();
    });
  });
});

// ---- route ----
async function loadRoute(env = {}) {
  vi.resetModules();
  for (const k of Object.keys(process.env)) {
    if (/^(LANGFLOW_|FLOW_ID|AGENT_|ASTRA_DB_|RETRIEVER)/.test(k)) delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../app/api/chat/route.js");
}
let ipN = 0;
const post = (body, ip) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip || "10.10.0." + ++ipN },
    body: JSON.stringify(body),
  });
const sse = (o) => "data: " + JSON.stringify(o) + "\n\n";
const streamResponse = (parts) => {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } }));
};

describe("route with attachments", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects invalid images with 400", async () => {
    const { POST } = await loadRoute({});
    const res = await POST(post({ message: "cek", attachment: { dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" } }));
    expect(res.status).toBe(400);
  });

  it("allows big bodies only with an image", async () => {
    const { POST } = await loadRoute({});
    expect((await POST(post({ message: "halo", pad: "x".repeat(60_000) }))).status).toBe(413);
    const big = "data:image/png;base64," + "A".repeat(200_000);
    expect((await POST(post({ message: "halo", attachment: { dataUrl: big } }))).status).toBe(200);
  });

  it("limits image reviews to 5 per minute per IP", async () => {
    const { POST } = await loadRoute({});
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await POST(post({ message: "cek", attachment: { dataUrl: PNG } }, "10.10.99.1"))).status);
    expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("tells the agent about the image and never caches the answer", async () => {
    const fetchMock = vi.fn(async () => streamResponse([sse({ choices: [{ delta: { content: "ok" } }] }), "data: [DONE]\n\n"]));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await loadRoute({ AGENT_LLM_BASE_URL: "http://llm.test/v1", AGENT_LLM_API_KEY: "k" });
    const body = { message: "review dong", stream: true, attachment: { dataUrl: PNG, name: 'poster"x\n.png' } };
    await (await POST(post(body))).text();
    await (await POST(post(body))).text();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const userMsg = JSON.parse(fetchMock.mock.calls[0][1].body).messages.at(-1).content;
    expect(userMsg).toMatch(/\[Attachment: 1 design image/);
    expect(userMsg).not.toContain("base64");
    expect(userMsg).toContain('("posterx.png")');
  });
});

describe("extractPalette (browser color extraction)", () => {
  it("returns main colors with shares and skips transparent pixels", async () => {
    const { extractPalette } = await import("../lib/image-prep");
    const px = [];
    for (let i = 0; i < 75; i++) px.push(3, 126, 243, 255);
    for (let i = 0; i < 25; i++) px.push(255, 200, 69, 255);
    for (let i = 0; i < 50; i++) px.push(0, 0, 0, 0);
    const pal = extractPalette(new Uint8ClampedArray(px));
    expect(pal).toEqual([
      { hex: "#037EF3", share: 0.75 },
      { hex: "#FFC845", share: 0.25 },
    ]);
    expect(extractPalette(new Uint8ClampedArray([0, 0, 0, 0]))).toEqual([]);
  });
});

describe("parseJsonObject (vision output)", () => {
  it("recovers JSON from fences or surrounding text, rejects non-objects", async () => {
    const { parseJsonObject } = await import("../lib/agent/llm");
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonObject('Here you go: {"a":{"b":2}} hope it helps')).toEqual({ a: { b: 2 } });
    expect(parseJsonObject('{"a":1, "b": [')).toBeNull();
    expect(parseJsonObject("[1,2]")).toBeNull();
    expect(parseJsonObject("")).toBeNull();
  });
});

describe("astra retriever source names", () => {
  it("uses metadata.name / filename from Langflow exports", async () => {
    const { createAstraRetriever } = await import("../lib/agent/retrievers/astra");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { documents: [
      { $vectorize: "Clearspace logo minimal satu huruf C", metadata: { name: "AIESEC BlueBook 2022 - 21_11_23", filename: "x.pdf" }, $similarity: 0.71234 },
      { $vectorize: "<!-- image --> Tone of voice: youthful and real <!-- image -->", metadata: { filename: "Marketing Guideline.pdf" } },
      { $vectorize: "<!-- image --> <!-- image --> <!-- image -->", metadata: { name: "Parahyangan Essence" } },
      { $vectorize: "", metadata: {} },
    ] } }))));
    const r = await createAstraRetriever({ endpoint: "https://db.astra", token: "t" }).search("q");
    expect(r).toEqual([
      { text: "Clearspace logo minimal satu huruf C", source: "AIESEC BlueBook 2022 - 21_11_23", score: 0.712 },
      { text: "Tone of voice: youthful and real", source: "Marketing Guideline", score: null },
    ]);
    vi.unstubAllGlobals();
  });
});
