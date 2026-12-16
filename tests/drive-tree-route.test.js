import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync } from "node:crypto";

const ROOT = "rootFolder0001";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const KEY = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "cid",
  GOOGLE_OAUTH_CLIENT_SECRET: "csec",
  ADMIN_SESSION_SECRET: "s".repeat(40),
  ADMIN_EMAILS: "admin@x.com",
  MENTOR_EMAILS: "mentor@x.com",
  APP_URL: "https://minerva.test",
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "sa@p.iam.gserviceaccount.com",
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: KEY,
  CTA_DRIVE_ROOT_ID: ROOT,
};
const SAVED = { ...process.env };

// Drive: root -> "03. Braman" -> "01. LFYI"; "outside00001" is not under root.
const META = {
  [ROOT]: { name: "Integrated", mimeType: FOLDER_MIME, parents: ["myDrive00001"] },
  braman000001: { name: "03. Braman", mimeType: FOLDER_MIME, parents: [ROOT] },
  lfyi00000001: { name: "01. LFYI", mimeType: FOLDER_MIME, parents: ["braman000001"] },
  outside00001: { name: "Private", mimeType: FOLDER_MIME, parents: ["elsewhere001"] },
  elsewhere001: { name: "Other", mimeType: FOLDER_MIME, parents: [] },
};
const CHILDREN = {
  [ROOT]: [{ id: "braman000001", name: "03. Braman", mimeType: FOLDER_MIME }],
  braman000001: [{ id: "lfyi00000001", name: "01. LFYI", mimeType: FOLDER_MIME }],
  outside00001: [{ id: "secret000001", name: "Secret", mimeType: FOLDER_MIME }],
};

async function load() {
  vi.resetModules();
  for (const k of Object.keys(process.env)) if (/^(GOOGLE_|ADMIN_|MENTOR_|CTA_|SUPABASE_|APP_URL)/.test(k)) delete process.env[k];
  Object.assign(process.env, ENV);
  const { GET } = await import("../app/api/mentor/drive-tree/route.js");
  const { getAuthConfig, createSession } = await import("../lib/admin-auth");
  const cfg = getAuthConfig(process.env);
  const cookie = (email) => `minerva_admin=${createSession(cfg, email)}`;
  const req = (qs = "", { email = "mentor@x.com", origin = "https://minerva.test", site = "same-origin" } = {}) =>
    new Request(`https://minerva.test/api/mentor/drive-tree${qs}`, {
      headers: {
        ...(email ? { cookie: cookie(email) } : {}),
        ...(origin ? { origin } : {}),
        ...(site ? { "sec-fetch-site": site } : {}),
      },
    });
  return { GET, req };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const u = new URL(String(url));
      if (u.hostname === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
      const q = u.searchParams.get("q");
      if (q) return new Response(JSON.stringify({ files: CHILDREN[q.match(/'([^']+)' in parents/)[1]] || [] }));
      const id = u.pathname.split("/").pop();
      return META[id] ? new Response(JSON.stringify({ id, ...META[id] })) : new Response("{}", { status: 404 });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env = { ...SAVED };
});

describe("GET /api/mentor/drive-tree", () => {
  it("lists the root and folders inside it for mentors", async () => {
    const { GET, req } = await load();
    const root = await (await GET(req())).json();
    expect(root).toEqual({ parent: null, path: [], folders: [{ id: "braman000001", name: "03. Braman" }] });
    const sub = await (await GET(req("?parent=braman000001"))).json();
    expect(sub).toMatchObject({ path: ["03. Braman"], folders: [{ id: "lfyi00000001", name: "01. LFYI" }] });
  });

  it("refuses folders outside the Integrated root", async () => {
    const { GET, req } = await load();
    const res = await GET(req("?parent=outside00001"));
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain("Secret");
    expect((await GET(req("?parent=bad'id"))).status).toBe(400);
  });

  it("says clearly when the root folder isn't shared with the service account", async () => {
    const { GET, req } = await load();
    delete META[ROOT];
    try {
      const res = await GET(req());
      expect(res.status).toBe(502);
      expect((await res.json()).error).toContain("shared with the service account email");
    } finally {
      META[ROOT] = { name: "Integrated", mimeType: FOLDER_MIME, parents: ["myDrive00001"] };
    }
  });

  it("refuses non-mentors, signed-out users and cross-site requests", async () => {
    const { GET, req } = await load();
    expect((await GET(req("", { email: "probie@x.com" }))).status).toBe(403);
    expect((await GET(req("", { email: null }))).status).toBe(403);
    expect((await GET(req("", { origin: "https://evil.test", site: "cross-site" }))).status).toBe(403);
  });
});
