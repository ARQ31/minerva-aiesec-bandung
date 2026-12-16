import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { inflateRawSync } from "node:zlib";
import {
  getGdocsConfig,
  validateRawMaterial,
  renderRawMaterialDocx,
  createRawMaterialDoc,
  extractGoogleDocId,
  extractDocsPlainText,
  readGoogleDoc,
} from "../lib/gdocs";
import { clearGmailTokenCache } from "../lib/gmail";

const GMAIL_ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "cid",
  GOOGLE_OAUTH_CLIENT_SECRET: "csec",
  GMAIL_REFRESH_TOKEN: "rtok",
  GMAIL_SENDER_EMAIL: "minerva@aiesec.or.id",
};
const EMOJI = /\p{Extended_Pictographic}/u;

function readZipEntryUtf8(zipBuf, targetName) {
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  const count = zipBuf.readUInt16LE(eocd + 10);
  let ptr = zipBuf.readUInt32LE(eocd + 16);
  const foundNames = [];
  let targetData = null;
  for (let i = 0; i < count; i++) {
    const method = zipBuf.readUInt16LE(ptr + 10);
    const compSize = zipBuf.readUInt32LE(ptr + 20);
    const fnLen = zipBuf.readUInt16LE(ptr + 28);
    const exLen = zipBuf.readUInt16LE(ptr + 30);
    const cmtLen = zipBuf.readUInt16LE(ptr + 32);
    const localOff = zipBuf.readUInt32LE(ptr + 42);
    const name = zipBuf.subarray(ptr + 46, ptr + 46 + fnLen).toString("utf8");
    foundNames.push(name);
    ptr += 46 + fnLen + exLen + cmtLen;
    if (name === targetName) {
      const lFnLen = zipBuf.readUInt16LE(localOff + 26);
      const lExLen = zipBuf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lFnLen + lExLen;
      const slice = zipBuf.subarray(start, start + compSize);
      targetData = (method === 8 ? inflateRawSync(slice) : slice).toString("utf8");
    }
  }
  return { foundNames, targetData };
}

beforeEach(() => {
  clearGmailTokenCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getGdocsConfig", () => {
  it("stays disabled unless GDOCS_ENABLED and Gmail OAuth credentials are configured", () => {
    expect(getGdocsConfig({ ...GMAIL_ENV })).toBeNull();
    expect(getGdocsConfig({ GDOCS_ENABLED: "1" })).toBeNull();
    expect(getGdocsConfig({ ...GMAIL_ENV, GDOCS_ENABLED: "1" })).toMatchObject({
      folderId: null,
      anyoneRole: "commenter",
    });
    expect(
      getGdocsConfig({ ...GMAIL_ENV, GDOCS_ENABLED: "true", GDOCS_FOLDER_ID: "fld-1", GDOCS_ANYONE_ROLE: "none" })
    ).toMatchObject({ folderId: "fld-1", anyoneRole: "none" });
  });
});

describe("validateRawMaterial", () => {
  it("normalizes dropdown values, strips emoji, and runs brand lintCopy", () => {
    const ok = validateRawMaterial(
      {
        title: "Open Recruitment GV 🔥",
        type: "Carousel",
        channel: "Physical",
        orientation: "Portrait",
        campaign: "just real.",
        slides: [
          { copywriting: "Global Volunteer (GV) bersama AIESEC in Bandung.", notes: "Rata kiri 🙌" },
          { copywriting: "Daftar sekarang!" },
        ],
        caption: "Yuk ikutan Global Volunteer (GV)!\n#AIESECinBandung 🎉",
      },
      { fallbackName: "Ariq", fallbackEmail: "ariq@aiesec.net" }
    );
    expect(ok.error).toBeUndefined();
    expect(ok.value).toMatchObject({
      title: "Open Recruitment GV",
      responsibleName: "Ariq",
      email: "ariq@aiesec.net",
      type: "Feeds",
      channel: "Physical ",
      ratio: "4:5",
      orientation: "Potrait",
      campaign: "just real.",
      captionMode: "Included Below",
    });
    expect(ok.value.slides[0].notes).toBe("Rata kiri");
    expect(ok.value.caption).not.toMatch(EMOJI);
    expect(ok.lint.issues.filter((i) => i.severity === "error")).toHaveLength(0);

    const badBrand = validateRawMaterial({
      title: "Promo",
      slides: [{ copywriting: "Ikut AIESEC Volunteer dan GT yuk!" }],
    });
    expect(badBrand.lint.issues.filter((i) => i.severity === "error").length).toBeGreaterThan(0);

    const badLinkInNotes = validateRawMaterial({
      title: "Promo GTa",
      slides: [{ copywriting: "Global Talent (GTa) resmi.", notes: "Pastikan link bit.ly/gta aktif." }],
    });
    expect(badLinkInNotes.lint.issues.some((i) => i.severity === "error" && /aiesec\.or\.id/i.test(i.message))).toBe(true);
  });
});

describe("renderRawMaterialDocx", () => {
  it("fills the official template cleanly for 5 dynamic slides, escapes XML, and preserves media/dropdowns", () => {
    const valid = validateRawMaterial({
      title: "Brief <Logo & Brand>",
      responsibleName: "Probie Test",
      email: "probie@aiesec.net",
      type: "Reels",
      channel: "IG AIESEC Bandung (LC)",
      campaign: "Go Real",
      uploadDate: "Nov 30, 2026",
      slides: [1, 2, 3, 4, 5].map((n) => ({
        copywriting: `Baris 1 Slide ${n}\nBaris 2 & "kutipan"`,
        notes: n === 2 ? "Pakai supergraphic Parahyangan" : "",
      })),
      caption: "Caption resmi #AIESECinBandung",
    });

    const outZip = renderRawMaterialDocx(valid.value);
    const { foundNames, targetData: docXml } = readZipEntryUtf8(outZip, "word/document.xml");

    expect(foundNames).toContain("word/media/image1.png");
    expect(foundNames).toContain("word/fonts/font1.odttf");
    expect(docXml).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(docXml).not.toContain("<!--SLIDE_ROW");
    expect(docXml).not.toMatch(EMOJI);
    expect(docXml).toContain("Brief &lt;Logo &amp; Brand&gt;");
    expect(docXml).toContain("Baris 1 Slide 5</w:t><w:br/><w:t xml:space=\"preserve\">Baris 2 &amp; &quot;kutipan&quot;");
    expect(docXml).toContain(">Notes<");
    expect(docXml.match(/<w:sdt>/g)?.length).toBe(7);
  });
});

describe("createRawMaterialDoc & readGoogleDoc", () => {
  it("uploads multipart .docx to Drive v3, shares editor + commenter, and reads existing Google Docs safely", async () => {
    const cfg = getGdocsConfig({ ...GMAIL_ENV, GDOCS_ENABLED: "1", GDOCS_FOLDER_ID: "fld-123" });
    const reqs = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => {
        const u = String(url);
        reqs.push({ method: init?.method || "GET", url: u, body: typeof init?.body === "string" ? init.body : "<binary>" });
        if (u.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }));
        if (u.includes("/upload/drive/v3/files")) return new Response(JSON.stringify({ id: "doc_12345678901234567890" }));
        if (u.includes("/permissions")) return new Response(JSON.stringify({ id: "perm-1" }));
        if (u.includes("docs.googleapis.com/v1/documents/doc_missing123456789012")) return new Response("forbidden", { status: 403 });
        if (u.includes("docs.googleapis.com/v1/documents/")) {
          return new Response(
            JSON.stringify({
              title: "Raw Material Test",
              body: {
                content: [
                  { paragraph: { elements: [{ textRun: { content: "Judul Kampanye\n" } }] } },
                  {
                    table: {
                      tableRows: [
                        {
                          tableCells: [
                            { content: [{ paragraph: { elements: [{ textRun: { content: "1\n" } }] } }] },
                            { content: [{ paragraph: { elements: [{ textRun: { content: "Global Volunteer\n" } }] } }] },
                          ],
                        },
                      ],
                    },
                  },
                ],
              },
            })
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const valid = validateRawMaterial({
      title: "Test Brief",
      slides: [{ copywriting: "Global Volunteer (GV) terbaik." }],
    });
    const created = await createRawMaterialDoc(cfg, valid.value, { ownerEmail: "probie@gmail.com" });
    expect(created).toEqual({
      docId: "doc_12345678901234567890",
      url: "https://docs.google.com/document/d/doc_12345678901234567890/edit",
      ownerShared: true,
      anyoneShared: true,
    });
    expect(reqs.filter((r) => r.url.includes("/permissions")).map((r) => JSON.parse(r.body))).toEqual([
      { type: "user", role: "writer", emailAddress: "probie@gmail.com" },
      { type: "anyone", role: "commenter" },
    ]);

    expect(extractGoogleDocId("https://evil.test/document/d/1234567890123456789012/edit")).toBeNull();
    expect(extractGoogleDocId("https://docs.google.com/document/d/doc_12345678901234567890/edit?usp=sharing")).toBe(
      "doc_12345678901234567890"
    );

    const readOk = await readGoogleDoc(cfg, "https://docs.google.com/document/d/doc_12345678901234567890/edit");
    expect(readOk.title).toBe("Raw Material Test");
    expect(readOk.text).toContain("1 | Global Volunteer");

    const readDenied = await readGoogleDoc(cfg, "doc_missing123456789012");
    expect(readDenied.error).toContain("not accessible");

    expect(extractDocsPlainText({ body: { content: [] } })).toBe("");
  });
});
