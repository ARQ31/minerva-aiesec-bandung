import { describe, it, expect } from "vitest";
import {
  classifyFile,
  parseRawmatOwner,
  attributeFiles,
  decideAssignment,
  analyzeCtaFolder,
  normName,
} from "../lib/cta/drive-tracking";
import { docxPlainText, renderRawMaterialDocx, validateRawMaterial } from "../lib/gdocs";

const GDOC = "application/vnd.google-apps.document";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("classifyFile", () => {
  const c = (name, mimeType) => classifyFile({ name, mimeType });
  it("detects rawmats", () => {
    expect(c("Raw Material - Feeds LFYI", GDOC)).toBe("rawmat");
    expect(c("anything.docx", DOCX)).toBe("rawmat");
    expect(c("Rawmat LnP.pdf", "application/pdf")).toBe("rawmat");
    expect(c("brief.txt", "text/plain")).toBe("rawmat");
  });
  it("detects outputs", () => {
    expect(c("slide1.png", "image/png")).toBe("output");
    expect(c("reels.mp4", "video/mp4")).toBe("output");
    expect(c("carousel final.pdf", "application/pdf")).toBe("output");
    expect(c("deck", "application/vnd.google-apps.presentation")).toBe("output");
    expect(c("Feeds Final.zip", "application/zip")).toBe("output");
  });
  it("detects design links and ignores the rest", () => {
    expect(c("Figma link", "application/vnd.google-apps.shortcut")).toBe("design_link");
    expect(c("Canva - feeds", GDOC)).toBe("design_link");
    expect(c("budget", "application/vnd.google-apps.spreadsheet")).toBe("ignore");
    expect(c("notes.zip", "application/zip")).toBe("ignore");
    expect(c("sub", "application/vnd.google-apps.folder")).toBe("ignore");
  });
});

describe("parseRawmatOwner", () => {
  it("reads only name, email and type from the official template", () => {
    const v = validateRawMaterial({
      title: "Feeds LFYI",
      responsibleName: "Raka Pratama",
      email: "Raka@AIESEC.or.id",
      type: "Reels",
      slides: [{ copywriting: "EMAIL ignore@me.com and RESPONSIBLE NAME Someone Else" }],
    }).value;
    const text = docxPlainText(renderRawMaterialDocx(v));
    expect(parseRawmatOwner(text)).toEqual({ name: "Raka Pratama", email: "raka@aiesec.or.id", type: "Reels" });
  });
  it("handles line-based exports, inline values and empty template placeholders", () => {
    expect(parseRawmatOwner("TITLE\nX\nRESPONSIBLE NAME\nAni\nEMAIL\nani@x.com\nTYPE\nStory")).toEqual({
      name: "Ani",
      email: "ani@x.com",
      type: "Story",
    });
    expect(parseRawmatOwner("Responsible Name: Budi\nEmail: not-an-email")).toEqual({ name: "Budi", email: null, type: null });
    expect(parseRawmatOwner("RESPONSIBLE NAME | {{RESPONSIBLE_NAME}} | EMAIL | - | TYPE | CHANNEL")).toEqual({
      name: null,
      email: null,
      type: null,
    });
    expect(parseRawmatOwner("Typeface: Inter")).toEqual({ name: null, email: null, type: null });
  });
});

describe("attributeFiles", () => {
  const raka = { id: "n1", name: "Raka Pratama", email: "raka@gmail.com", alt_emails: ["raka@aiesec.or.id"] };
  const sinta = { id: "n2", name: "Sinta Dewi", email: "sinta@gmail.com", alt_emails: [] };
  const file = (id, name, mimeType, uploader) => ({
    id,
    name,
    mimeType,
    ...(uploader ? { lastModifyingUser: { emailAddress: uploader } } : {}),
  });

  it("one probie: every relevant file is theirs", () => {
    const out = attributeFiles([file("f1", "x.png", "image/png", "someone@else.com"), file("f2", "a.zip", "application/zip")], [raka]);
    expect(out[0]).toMatchObject({ newieId: "n1", confidence: "pasti", reason: "single" });
    expect(out[1]).toMatchObject({ kind: "ignore", newieId: null });
  });

  it("uses login and extra emails, then rawmat fields, then file names", () => {
    const files = [
      file("f1", "slide.png", "image/png", "RAKA@aiesec.or.id"),
      file("f2", "Raw Material - Sinta", GDOC, "unknown@club.com"),
      file("f3", "out.mp4", "video/mp4", "unknown@club.com"),
      file("f4", "Sinta feeds.png", "image/png"),
      file("f5", "mystery.png", "image/png", "nobody@x.com"),
    ];
    const owners = new Map([["f2", { name: null, email: "sinta@gmail.com", type: "Reels" }]]);
    const out = attributeFiles(files, [raka, sinta], owners);
    expect(out[0]).toMatchObject({ newieId: "n1", confidence: "pasti", reason: "uploader" });
    expect(out[1]).toMatchObject({ newieId: "n2", confidence: "pasti", reason: "rawmat_email" });
    expect(out[2]).toMatchObject({ newieId: "n2", confidence: "pasti", reason: "same_uploader" });
    expect(out[3]).toMatchObject({ newieId: "n2", confidence: "perkiraan", reason: "filename" });
    expect(out[4]).toMatchObject({ newieId: null, confidence: null });
  });

  it("a rawmat name match is only a guess, and ambiguous first names match nobody", () => {
    const owners = new Map([["f1", { name: "raka", email: null }]]);
    const out = attributeFiles([file("f1", "rawmat", GDOC)], [raka, sinta], owners);
    expect(out[0]).toMatchObject({ newieId: "n1", confidence: "perkiraan", reason: "rawmat_name" });

    const raka2 = { id: "n3", name: "Raka Putra", email: "rp@x.com" };
    const amb = attributeFiles([file("f9", "raka feeds.png", "image/png")], [raka, raka2]);
    expect(amb[0].newieId).toBeNull();
    expect(attributeFiles([file("f9", "Raka Putra feeds.png", "image/png")], [raka, raka2])[0].newieId).toBe("n3");
  });

  it("an extra email can't take over another probie's login email or be shared", () => {
    const thief = { id: "n9", name: "Tono", email: "tono@x.com", alt_emails: ["sinta@gmail.com", "shared@x.com"] };
    const other = { ...raka, alt_emails: ["shared@x.com"] };
    const out = attributeFiles(
      [file("f1", "a.png", "image/png", "sinta@gmail.com"), file("f2", "b.png", "image/png", "shared@x.com")],
      [thief, sinta, other]
    );
    expect(out[0]).toMatchObject({ newieId: "n2", reason: "uploader" });
    expect(out[1].newieId).toBeNull();
  });

  it("normalizes names", () => {
    expect(normName("  Rénata_Ayu-Putri ")).toBe("renata ayu putri");
  });
});

describe("decideAssignment / analyzeCtaFolder", () => {
  it("statuses, freestyle and reels type mismatch", () => {
    expect(decideAssignment([]).status).toBe("no_files");
    expect(decideAssignment([{ kind: "rawmat" }])).toMatchObject({ status: "rawmat_only", hasRawmat: true, freestyle: false });
    expect(decideAssignment([{ kind: "output", mimeType: "image/png" }])).toMatchObject({ status: "output_found", freestyle: true });
    expect(decideAssignment([{ kind: "rawmat" }, { kind: "output", mimeType: "image/png" }], { rawmatType: "Reels" }).typeMismatch).toBe(true);
    expect(decideAssignment([{ kind: "rawmat" }, { kind: "output", mimeType: "video/mp4" }], { rawmatType: "Reels" }).typeMismatch).toBe(false);
  });

  it("builds a per-probie summary with safe links and the unmatched files", () => {
    const newies = [
      { id: "n1", name: "Raka", email: "raka@x.com" },
      { id: "n2", name: "Sinta", email: "sinta@x.com" },
    ];
    const files = [
      { id: "a", name: "out.png", mimeType: "image/png", owners: [{ emailAddress: "raka@x.com" }], webViewLink: "https://drive.google.com/a", modifiedTime: "2026-11-20T00:00:00Z" },
      { id: "b", name: "who.png", mimeType: "image/png", webViewLink: "javascript:alert(1)" },
    ];
    const { perNewie, unattributed } = analyzeCtaFolder(files, newies);
    expect(perNewie.get("n1")).toMatchObject({ status: "output_found", outputCount: 1, latestOutputAt: "2026-11-20T00:00:00Z" });
    expect(perNewie.get("n1").summary.files[0].link).toBe("https://drive.google.com/a");
    expect(perNewie.get("n2").status).toBe("no_files");
    expect(unattributed).toHaveLength(1);
    expect(unattributed[0].link).toBeNull();
  });
});
