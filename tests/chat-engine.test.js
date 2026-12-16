import { describe, it, expect } from "vitest";
import {
  stripAllEmojis,
  extractWidgetTag,
  resolveWidgetIntent,
  buildWidgetPayload,
  getFallbackResponse,
  chunkForReplay,
} from "../lib/chat-engine";
import { BRAND_COLORS } from "../lib/brand-data";

describe("stripAllEmojis", () => {
  it("removes emojis and keeps text", () => {
    expect(stripAllEmojis("Halo bestie 🎉🔥 yuk mulai")).toBe("Halo bestie yuk mulai");
  });

  it("passes non-strings through", () => {
    expect(stripAllEmojis(null)).toBe(null);
  });
});

describe("extractWidgetTag", () => {
  it("extracts the tag and removes it from the text", () => {
    const r = extractWidgetTag("Ini warnanya [[WIDGET: COLOR_SWATCH_WIDGET]]");
    expect(r.tag).toBe("COLOR_SWATCH_WIDGET");
    expect(r.cleanText).not.toContain("[[WIDGET");
  });

  it("returns a null tag when there is none", () => {
    expect(extractWidgetTag("tanpa tag").tag).toBeNull();
  });
});

describe("resolveWidgetIntent", () => {
  it.each([
    ["Apa kode hex warna AIESEC?", "COLOR_SWATCH_WIDGET"],
    ["Gimana aturan clearspace logo?", "LOGO_CLEARSPACE_WIDGET"],
    ["Cara tulis nama produk GV", "PRODUCT_GLOSSARY_WIDGET"],
    ["Alur approval konten feeds", "APPROVAL_PIC_WIDGET"],
  ])("maps %j to %s", (message, widget) => {
    expect(resolveWidgetIntent(message, "")).toBe(widget);
  });

  it("returns null for off-topic questions even if the reply mentions brand terms", () => {
    expect(resolveWidgetIntent("resep nasi goreng", "warna logo")).toBeNull();
  });

  it("returns null when nothing matches", () => {
    expect(resolveWidgetIntent("halo")).toBeNull();
  });

  it("uses word boundaries so substrings like topic or saluran do not false-trigger", () => {
    expect(resolveWidgetIntent("apa saja topic yang bisa ditanyakan?")).toBeNull();
    expect(resolveWidgetIntent("saluran komunikasi marketing")).toBeNull();
    expect(resolveWidgetIntent("aturan event AIESEC West Java")).toBeNull();
  });
});

describe("buildWidgetPayload", () => {
  it("returns null for no or unknown widget types", () => {
    expect(buildWidgetPayload(null)).toBeNull();
    expect(buildWidgetPayload("NOPE")).toBeNull();
  });

  it("builds the color widget from brand data", () => {
    const w = buildWidgetPayload("COLOR_SWATCH_WIDGET");
    expect(w.type).toBe("COLOR_SWATCH_WIDGET");
    expect(w.data.colors).toBe(BRAND_COLORS);
  });
});

describe("getFallbackResponse", () => {
  it.each(["resep rendang", "bantu coding python", "siapa presiden", "tips crypto"])(
    "refuses off-topic question %j via the guardrail",
    (q) => {
      const r = getFallbackResponse(q);
      expect(r.isGuardrail).toBe(true);
      expect(r.source).toMatch(/Guardrails/);
    }
  );

  it("lists every official hex code in the color answer", () => {
    const r = getFallbackResponse("warna resmi apa saja?");
    for (const c of BRAND_COLORS) {
      expect(r.text).toContain(c.hex);
    }
  });

  it("writes product abbreviations with the official casing", () => {
    const r = getFallbackResponse("cara tulis produk");
    expect(r.text).toContain("GTa");
    expect(r.text).toContain("GTe");
  });

  it("answers logo, approval, and tone questions", () => {
    expect(getFallbackResponse("aturan logo").text).toMatch(/Clearspace/);
    expect(getFallbackResponse("alur approval").text).toMatch(/LCVP/);
    expect(getFallbackResponse("tone of voice").text).toMatch(/Empowering/);
  });

  it("does not trigger off-topic guardrails for West Java", () => {
    const r = getFallbackResponse("aturan logo untuk event AIESEC West Java");
    expect(r.isGuardrail).toBeUndefined();
    expect(r.text).toMatch(/Clearspace/);
  });

  it("gives a generic onboarding answer otherwise", () => {
    const r = getFallbackResponse("halo");
    expect(r.isGuardrail).toBeUndefined();
    expect(r.text).toContain("#037EF3");
  });
});

describe("chunkForReplay", () => {
  it("rebuilds the original text exactly", () => {
    const text = "Halo bestie!\n\n## Judul\n- satu\n- dua   tiga";
    expect(chunkForReplay(text, 10).join("")).toBe(text);
  });

  it("returns nothing for empty text", () => {
    expect(chunkForReplay("")).toEqual([]);
  });
});
