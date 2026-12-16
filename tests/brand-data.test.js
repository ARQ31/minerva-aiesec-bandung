import { describe, it, expect } from "vitest";
import {
  BRAND_COLORS,
  PRODUCT_TERMS,
  APPROVAL_WORKFLOW_STEPS,
  ESCALATION_CONTACTS,
  STARTER_QUESTIONS,
} from "../lib/brand-data";

describe("BRAND_COLORS", () => {
  it("contains all ten official BlueBook hex codes", () => {
    expect(BRAND_COLORS.map((c) => c.hex).sort()).toEqual(
      [
        "#037EF3",
        "#F85A40",
        "#0CB9C1",
        "#F48924",
        "#FFC845",
        "#00C16E",
        "#7552CC",
        "#52565E",
        "#CACCD1",
        "#F3F4F7",
      ].sort()
    );
  });

  it("uses valid #RRGGBB hex values", () => {
    for (const c of BRAND_COLORS) {
      expect(c.hex).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("keeps rgb in sync with hex", () => {
    for (const c of BRAND_COLORS) {
      const n = parseInt(c.hex.slice(1), 16);
      const expected = [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(", ");
      expect(c.rgb, c.name).toBe(expected);
    }
  });
});

describe("PRODUCT_TERMS", () => {
  it("uses the official product codes with exact casing", () => {
    expect(PRODUCT_TERMS.map((p) => p.code)).toEqual(["GV", "GTa", "GTe", "Member", "AFL", "LV"]);
  });

  it("has an official name for every product", () => {
    for (const p of PRODUCT_TERMS) {
      expect(p.name, p.code).toBeTruthy();
    }
  });
});

describe("APPROVAL_WORKFLOW_STEPS", () => {
  it("numbers steps sequentially from 1", () => {
    expect(APPROVAL_WORKFLOW_STEPS.map((s) => s.step)).toEqual(
      APPROVAL_WORKFLOW_STEPS.map((_, i) => i + 1)
    );
  });
});

describe("contacts and starter questions", () => {
  it("has escalation contacts with a role", () => {
    expect(ESCALATION_CONTACTS.length).toBeGreaterThan(0);
    for (const c of ESCALATION_CONTACTS) {
      expect(c.role).toBeTruthy();
    }
  });

  it("has starter questions with a title and prompt", () => {
    for (const q of STARTER_QUESTIONS) {
      expect(q.title).toBeTruthy();
      expect(q.prompt).toBeTruthy();
    }
  });
});
