import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSession, SESSION_COOKIE } from "../lib/admin-auth";

const APP_URL = "http://localhost:3000";
const SUPABASE_URL = "https://proj.supabase.co";
const SECRET = "s".repeat(40);
const ADMIN_EMAIL = "admin@aiesec.or.id";
const DOC_UUID = "11111111-1111-4111-8111-111111111111";
const JOB_UUID = "22222222-2222-4222-8222-222222222222";
const NEW_DOC_UUID = "33333333-3333-4333-8333-333333333333";

function makeAdminCookie(email = ADMIN_EMAIL) {
  const token = createSession({ sessionSecret: SECRET }, email);
  return `${SESSION_COOKIE}=${token}`;
}

function makeRequest(url, { method = "POST", body, cookie = makeAdminCookie(), origin = APP_URL } = {}) {
  const headers = { "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return new Request(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeEnv(extra = {}) {
  return {
    GOOGLE_OAUTH_CLIENT_ID: "cid",
    GOOGLE_OAUTH_CLIENT_SECRET: "csec",
    ADMIN_EMAILS: ADMIN_EMAIL,
    ADMIN_SESSION_SECRET: SECRET,
    APP_URL,
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test_key",
    AGENT_LLM_BASE_URL: "https://llm.test/v1",
    AGENT_LLM_API_KEY: "llm_key",
    AGENT_MODEL: "test-model",
    KB_EMBED_MODEL: "gemini/gemini-embedding-001",
    ...extra,
  };
}

// In-memory Supabase PostgREST + Storage simulator for offline KB upload tests.
function createFakeSupabase() {
  const storage = new Map();
  const documents = new Map();
  const jobs = new Map();
  const staging = new Map(); // jobId -> Map(chunkIndex -> row)
  const calls = [];
  let transient5xxLeft = 0;

  const setTransient5xx = (n) => {
    transient5xxLeft = n;
  };

  const fetchMock = vi.fn(async (url, init = {}) => {
    const u = new URL(String(url));
    const method = (init.method || "GET").toUpperCase();
    calls.push({ url: String(url), method, body: init.body });

    // Embeddings endpoint
    if (u.pathname.endsWith("/embeddings")) {
      if (transient5xxLeft > 0) {
        transient5xxLeft -= 1;
        return new Response(JSON.stringify({ error: { message: "upstream 503" } }), { status: 503 });
      }
      const parsed = JSON.parse(init.body);
      const data = parsed.input.map((_, index) => ({
        index,
        embedding: Array.from({ length: 768 }, (__, j) => (j === 0 ? 1 : 0)),
      }));
      return new Response(JSON.stringify({ data }), { status: 200 });
    }

    // Vision OCR endpoint
    if (u.pathname.endsWith("/chat/completions")) {
      if (transient5xxLeft > 0) {
        transient5xxLeft -= 1;
        return new Response(JSON.stringify({ error: { message: "ocr 502" } }), { status: 502 });
      }
      const parsed = JSON.parse(init.body);
      const promptText = parsed.messages?.[1]?.content?.[0]?.text || "page";
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `OCR content for ${promptText}. Brand rule: always use AIESEC Blue #037EF3.` } }],
        }),
        { status: 200 }
      );
    }

    // Supabase Storage: create signed upload URL
    if (u.pathname.startsWith("/storage/v1/object/upload/sign/kb-uploads/")) {
      const objPath = decodeURIComponent(u.pathname.replace("/storage/v1/object/upload/sign/kb-uploads/", ""));
      return new Response(
        JSON.stringify({
          url: `/object/upload/sign/kb-uploads/${objPath}?token=signed-tok`,
          token: "signed-tok",
        }),
        { status: 200 }
      );
    }

    // Supabase Storage: download or delete object
    if (u.pathname.startsWith("/storage/v1/object/kb-uploads/")) {
      const objPath = decodeURIComponent(u.pathname.replace("/storage/v1/object/kb-uploads/", ""));
      if (method === "DELETE") {
        storage.delete(objPath);
        return new Response(JSON.stringify({ message: "Deleted" }), { status: 200 });
      }
      if (method === "GET") {
        const buf = storage.get(objPath);
        if (!buf) return new Response("Not found", { status: 404 });
        return new Response(buf, {
          status: 200,
          headers: { "content-type": "application/pdf", "content-length": String(buf.byteLength) },
        });
      }
    }

    // Supabase PostgREST: RPC publish_kb_job
    if (u.pathname === "/rest/v1/rpc/publish_kb_job") {
      const { p_job_id: jobId } = JSON.parse(init.body);
      const j = jobs.get(jobId);
      if (!j || j.status !== "ready") {
        return new Response(JSON.stringify({ message: "job not ready" }), { status: 400 });
      }
      const rows = Array.from((staging.get(jobId) || new Map()).values());
      if (rows.some((r) => !r.embedding)) {
        return new Response(JSON.stringify({ message: "job has unembedded chunks" }), { status: 400 });
      }
      for (const [docId, doc] of documents.entries()) {
        if (doc.name === j.doc_name) documents.delete(docId);
      }
      const newDoc = {
        id: NEW_DOC_UUID,
        name: j.doc_name,
        filename: j.filename,
        sha256: j.sha256,
        pages: j.page_count,
        chunks: j.chunk_count,
        ocr_pages: j.ocr_pages,
        updated_at: new Date().toISOString(),
      };
      documents.set(newDoc.id, newDoc);
      staging.delete(jobId);
      j.status = "published";
      j.page_texts = [];
      j.updated_at = new Date().toISOString();
      return new Response(JSON.stringify(newDoc.id), { status: 200 });
    }

    // Supabase PostgREST: kb_documents
    if (u.pathname === "/rest/v1/kb_documents") {
      const idEq = u.searchParams.get("id")?.replace(/^eq\./, "");
      const nameEq = u.searchParams.get("name")?.replace(/^eq\./, "");
      const shaEq = u.searchParams.get("sha256")?.replace(/^eq\./, "");
      if (method === "DELETE") {
        if (idEq) documents.delete(idEq);
        return new Response(null, { status: 204 });
      }
      let list = Array.from(documents.values());
      if (idEq) list = list.filter((d) => d.id === idEq);
      if (nameEq) list = list.filter((d) => d.name === nameEq);
      if (shaEq) list = list.filter((d) => d.sha256 === shaEq);
      list.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      return new Response(JSON.stringify(list), { status: 200 });
    }

    // Supabase PostgREST: kb_ingest_jobs
    if (u.pathname === "/rest/v1/kb_ingest_jobs") {
      const idEq = u.searchParams.get("id")?.replace(/^eq\./, "");
      const statusEq = u.searchParams.get("status")?.replace(/^eq\./, "");
      const updatedEq = u.searchParams.get("updated_at")?.replace(/^eq\./, "");
      if (method === "POST") {
        const body = JSON.parse(init.body);
        const nowIso = new Date().toISOString();
        const row = {
          id: body.id || JOB_UUID,
          created_at: nowIso,
          updated_at: nowIso,
          status: "awaiting_upload",
          page_count: null,
          page_texts: [],
          ocr_queue: [],
          ocr_pages: 0,
          ocr_failed: [],
          chunk_count: 0,
          embedded_count: 0,
          size_bytes: null,
          sha256: null,
          replaces_document_id: null,
          error: null,
          ...body,
        };
        jobs.set(row.id, row);
        return new Response(JSON.stringify([row]), { status: 201 });
      }
      if (method === "PATCH") {
        const row = jobs.get(idEq);
        if (!row) return new Response(JSON.stringify([]), { status: 200 });
        if (statusEq && row.status !== statusEq) return new Response(JSON.stringify([]), { status: 200 });
        if (updatedEq && row.updated_at !== updatedEq) return new Response(JSON.stringify([]), { status: 200 });
        const patch = JSON.parse(init.body);
        Object.assign(row, patch);
        return new Response(JSON.stringify([row]), { status: 200 });
      }
      if (method === "GET") {
        let list = Array.from(jobs.values());
        if (idEq) list = list.filter((j) => j.id === idEq);
        list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        return new Response(JSON.stringify(list), { status: 200 });
      }
    }

    // Supabase PostgREST: kb_staging_chunks
    if (u.pathname === "/rest/v1/kb_staging_chunks") {
      const jobEq = u.searchParams.get("job_id")?.replace(/^eq\./, "");
      const embFilter = u.searchParams.get("embedding");
      const limit = Number(u.searchParams.get("limit")) || 1000;
      if (method === "POST") {
        const rows = JSON.parse(init.body);
        const arr = Array.isArray(rows) ? rows : [rows];
        for (const r of arr) {
          if (!staging.has(r.job_id)) staging.set(r.job_id, new Map());
          const prev = staging.get(r.job_id).get(r.chunk_index) || {};
          staging.get(r.job_id).set(r.chunk_index, { ...prev, ...r });
        }
        return new Response("", { status: 201 });
      }
      if (method === "DELETE") {
        if (jobEq) staging.delete(jobEq);
        return new Response(null, { status: 204 });
      }
      if (method === "GET") {
        let list = Array.from((staging.get(jobEq) || new Map()).values());
        if (embFilter === "is.null") list = list.filter((r) => !r.embedding);
        list.sort((a, b) => a.chunk_index - b.chunk_index);
        return new Response(JSON.stringify(list.slice(0, limit)), { status: 200 });
      }
    }

    return new Response("Unhandled mock URL: " + u.pathname, { status: 404 });
  });

  return { storage, documents, jobs, staging, calls, fetchMock, setTransient5xx };
}

describe("lib/kb/ingest core helpers", () => {
  it("validates PDF magic bytes, sanitizes filenames, enforces limits, and resolves OCR config", async () => {
    const ingest = await import("../lib/kb/ingest.js");
    expect(ingest.MAX_PDF_BYTES).toBe(52_428_800);
    expect(ingest.MAX_PDF_PAGES).toBe(300);
    expect(ingest.isPdf(Buffer.from("%PDF-1.7\nhello"))).toBe(true);
    expect(ingest.isPdf(Buffer.from("<html>not pdf</html>"))).toBe(false);
    expect(ingest.isPdf(Buffer.alloc(0))).toBe(false);

    expect(ingest.docNameFromFilename("folder/sub/Brand   Policy.PDF")).toBe("Brand Policy");
    expect(ingest.docNameFromFilename("C:\\docs\\BlueBook.pdf")).toBe("BlueBook");
    expect(ingest.docNameFromFilename(".pdf")).toBeNull();
    expect(ingest.docNameFromFilename("bad\u0000name.pdf")).toBeNull();
    expect(ingest.docNameFromFilename("bad\nname.pdf")).toBeNull();
    expect(ingest.docNameFromFilename(`${"a".repeat(150)}.pdf`).length).toBe(120);

    const ocrCfg = ingest.getOcrConfig({
      AGENT_LLM_BASE_URL: "https://flaz.test/v1",
      AGENT_LLM_API_KEY: "flaz-k",
      KB_OCR_BASE_URL: "https://openrouter.ai/api/v1/",
      KB_OCR_API_KEY: "or-k",
      KB_OCR_MODEL: "nvidia/nemotron-3.5-super-vl:free",
    });
    expect(ocrCfg).toEqual({
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "or-k",
      model: "nvidia/nemotron-3.5-super-vl:free",
    });
  });

  it("scripts/ingest-knowledge.mjs passes node --check and lib/kb/ingest.js loads in plain Node", () => {
    execFileSync(process.execPath, ["--check", path.resolve("scripts/ingest-knowledge.mjs")], {
      stdio: "pipe",
    });
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import * as m from "./lib/kb/ingest.js"; console.log(typeof m.extractPageTexts, typeof m.ocrPageImage, typeof m.embedChunks, typeof m.isPdf);',
      ],
      { cwd: process.cwd(), encoding: "utf8" }
    );
    expect(out.trim()).toBe("function function function function");
  });
});

describe("Admin KB upload API routes, state machine, cache invalidation, and UI", () => {
  let prevEnv;
  let realFetch;
  let sb;

  beforeEach(() => {
    vi.resetModules();
    prevEnv = { ...process.env };
    Object.assign(process.env, makeEnv());
    realFetch = global.fetch;
    sb = createFakeSupabase();
    global.fetch = sb.fetchMock;
  });

  afterEach(() => {
    global.fetch = realFetch;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
    vi.doUnmock("../lib/kb/ingest.js");
  });

  it("/start rejects non-admin (403), cross-site (403), non-PDF and >50MB (400), warns on replace, and hides user filename in storagePath", async () => {
    sb.documents.set(DOC_UUID, {
      id: DOC_UUID,
      name: "Brand Policy",
      filename: "Brand Policy.pdf",
      sha256: "a".repeat(64),
      pages: 10,
      chunks: 12,
      ocr_pages: 0,
      updated_at: "2026-10-01T00:00:00Z",
    });

    const { POST } = await import("../app/api/admin/kb/start/route.js");

    // Non-admin -> 403
    const rUnauth = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        cookie: null,
        body: { filename: "Brand Policy.pdf", sizeBytes: 1024 },
      })
    );
    expect(rUnauth.status).toBe(403);

    // Cross-site -> 403
    const rCross = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        origin: "https://evil.example",
        body: { filename: "Brand Policy.pdf", sizeBytes: 1024 },
      })
    );
    expect(rCross.status).toBe(403);

    // Non-PDF -> 400
    const rNonPdf = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        body: { filename: "notes.txt", sizeBytes: 1024 },
      })
    );
    expect(rNonPdf.status).toBe(400);

    // Over 50 MB -> 400 with compress tip
    const rBig = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        body: { filename: "Huge.pdf", sizeBytes: 52_428_801 },
      })
    );
    expect(rBig.status).toBe(400);
    const bigJson = await rBig.json();
    expect(bigJson.error).toContain("50 MB");
    expect(bigJson.error).toContain("ilovepdf.com/compress_pdf");

    // Valid replace upload
    const rOk = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        body: { filename: "../secret-folder/Brand Policy.pdf", sizeBytes: 2048 },
      })
    );
    expect(rOk.status).toBe(200);
    expect(rOk.headers.get("cache-control")).toBe("no-store");
    const okJson = await rOk.json();
    expect(okJson.docName).toBe("Brand Policy");
    expect(okJson.replaces).toEqual({ name: "Brand Policy", updatedAt: "2026-10-01T00:00:00Z" });
    expect(okJson.uploadUrl).toContain(SUPABASE_URL);
    const job = sb.jobs.get(okJson.jobId);
    expect(job.storage_path).not.toContain("Brand Policy");
    expect(job.storage_path).not.toContain("..");
    expect(job.replaces_document_id).toBe(DOC_UUID);
  });

  it("/step runs extracting -> ocr (max 3/call) -> embedding (max 64/call) -> ready, then /preview, /publish, and cache key bump", async () => {
    const pagesText = [
      { page: 1, text: "A".repeat(1500) + "\n\n" + "B".repeat(1500) },
      { page: 2, text: "" },
      { page: 3, text: "" },
      { page: 4, text: "" },
      { page: 5, text: "" },
    ];
    const realIngest = await import("../lib/kb/ingest.js");
    vi.doMock("../lib/kb/ingest.js", () => ({
      ...realIngest,
      extractPageTexts: vi.fn(async () => ({ pageCount: pagesText.length, pages: pagesText })),
      ocrPageImage: vi.fn(async (_env, _buf, pageNo) => `OCR slide ${pageNo}: ` + "C".repeat(120)),
      buildChunks: vi.fn(() =>
        Array.from({ length: 70 }, (_, i) => ({
          index: i,
          page: (i % 5) + 1,
          content: `Chunk ${i}: AIESEC guideline text content long enough for search index.`,
        }))
      ),
    }));

    const { POST: startPost } = await import("../app/api/admin/kb/start/route.js");
    const { POST: stepPost } = await import("../app/api/admin/kb/step/route.js");
    const { GET: previewGet } = await import("../app/api/admin/kb/preview/route.js");
    const { POST: publishPost } = await import("../app/api/admin/kb/publish/route.js");
    const { getKbUploadStore } = await import("../lib/kb/upload-store.js");
    const { agentCacheKey } = await import("../lib/agent/cache-key.js");

    const store = getKbUploadStore();
    const verBefore = await store.kbVersion();
    const keyBefore = agentCacheKey("warna aiesec?", { model: "m" }, `0|kb:${verBefore}`);

    const startRes = await startPost(
      makeRequest(`${APP_URL}/api/admin/kb/start`, {
        body: { filename: "Slide Deck.pdf", sizeBytes: 4096 },
      })
    );
    const { jobId } = await startRes.json();
    const job = sb.jobs.get(jobId);
    sb.storage.set(job.storage_path, Buffer.from("%PDF-1.7\nfake-pdf-bytes"));

    const step = async () =>
      (await stepPost(makeRequest(`${APP_URL}/api/admin/kb/step`, { body: { jobId } }))).json();

    // Step 1: awaiting_upload -> extracting -> ocr (4 pages queued)
    const s1 = await step();
    expect(s1.status).toBe("ocr");
    expect(sb.jobs.get(jobId).ocr_queue).toEqual([2, 3, 4, 5]);

    // Step 2: ocr first 3 pages (1 left)
    const s2 = await step();
    expect(s2.status).toBe("ocr");
    expect(sb.jobs.get(jobId).ocr_queue).toEqual([5]);
    expect(sb.jobs.get(jobId).ocr_pages).toBe(3);

    // Step 3: ocr last page -> embedding
    const s3 = await step();
    expect(s3.status).toBe("embedding");
    expect(sb.jobs.get(jobId).ocr_pages).toBe(4);

    // Step 4: first embedding call builds 70 staging chunks
    const s4 = await step();
    expect(s4.status).toBe("embedding");
    expect(sb.jobs.get(jobId).chunk_count).toBe(70);

    // Step 5: embeds first 64 chunks
    const s5 = await step();
    expect(s5.status).toBe("embedding");
    expect(sb.jobs.get(jobId).embedded_count).toBe(64);

    // Publish before ready must fail
    const badPub = await publishPost(
      makeRequest(`${APP_URL}/api/admin/kb/publish`, { body: { jobId } })
    );
    expect(badPub.status).toBe(409);

    // Step 6: embeds remaining 6 chunks -> ready
    const s6 = await step();
    expect(s6.status).toBe("ready");
    expect(s6.ready).toBe(true);

    // Preview returns stats + 5 sample chunks
    const prevRes = await previewGet(
      makeRequest(`${APP_URL}/api/admin/kb/preview?jobId=${jobId}`, { method: "GET" })
    );
    expect(prevRes.status).toBe(200);
    const prevJson = await prevRes.json();
    expect(prevJson.pageCount).toBe(5);
    expect(prevJson.ocrPages).toBe(4);
    expect(prevJson.chunkCount).toBe(70);
    expect(prevJson.samples).toHaveLength(5);

    // Publish atomically swaps document, removes stored PDF, and bumps kbVersion
    const pubRes = await publishPost(
      makeRequest(`${APP_URL}/api/admin/kb/publish`, { body: { jobId } })
    );
    expect(pubRes.status).toBe(200);
    expect(sb.storage.has(job.storage_path)).toBe(false);
    expect(sb.jobs.get(jobId).status).toBe("published");
    expect(sb.documents.get(NEW_DOC_UUID)?.name).toBe("Slide Deck");

    const verAfter = await store.kbVersion();
    const keyAfter = agentCacheKey("warna aiesec?", { model: "m" }, `0|kb:${verAfter}`);
    expect(verAfter).not.toBe(verBefore);
    expect(keyAfter).not.toBe(keyBefore);
  });

  it("/step handles invalid PDF, duplicate sha, >300 pages, OCR unavailable, transient 5xx retry, stale >2h, and parallel lock", async () => {
    const realIngest = await import("../lib/kb/ingest.js");
    let extractImpl = async () => ({ pageCount: 2, pages: [{ page: 1, text: "" }, { page: 2, text: "D".repeat(100) }] });
    let ocrImpl = async () => {
      throw new realIngest.OcrUnavailableError("canvas missing");
    };

    vi.doMock("../lib/kb/ingest.js", () => ({
      ...realIngest,
      extractPageTexts: vi.fn((...a) => extractImpl(...a)),
      ocrPageImage: vi.fn((...a) => ocrImpl(...a)),
    }));

    const { POST: startPost } = await import("../app/api/admin/kb/start/route.js");
    const { POST: stepPost } = await import("../app/api/admin/kb/step/route.js");
    const { POST: cancelPost } = await import("../app/api/admin/kb/cancel/route.js");

    const startAndPut = async (filename, buf) => {
      const r = await startPost(
        makeRequest(`${APP_URL}/api/admin/kb/start`, { body: { filename, sizeBytes: buf.byteLength } })
      );
      const j = await r.json();
      sb.storage.set(sb.jobs.get(j.jobId).storage_path, buf);
      return j.jobId;
    };
    const step = async (jobId) =>
      (await stepPost(makeRequest(`${APP_URL}/api/admin/kb/step`, { body: { jobId } }))).json();

    // 1. Not a PDF -> failed + object deleted
    const badId = await startAndPut("fake.pdf", Buffer.from("not a pdf"));
    const badPath = sb.jobs.get(badId).storage_path;
    const rBad = await step(badId);
    expect(rBad.status).toBe("failed");
    expect(rBad.error).toContain("Not a valid PDF file");
    expect(sb.storage.has(badPath)).toBe(false);

    // 2. Duplicate sha -> failed
    const dupBuf = Buffer.from("%PDF-1.7\ndup-content");
    sb.documents.set(DOC_UUID, {
      id: DOC_UUID,
      name: "Existing Doc",
      filename: "Existing Doc.pdf",
      sha256: realIngest.sha256Hex(dupBuf),
      pages: 1,
      chunks: 1,
      ocr_pages: 0,
      updated_at: "2026-10-01T00:00:00Z",
    });
    const dupId = await startAndPut("Another Name.pdf", dupBuf);
    const rDup = await step(dupId);
    expect(rDup.status).toBe("failed");
    expect(rDup.error).toContain("Existing Doc");

    // 3. >300 pages -> failed
    extractImpl = async () => ({ pageCount: 301, pages: [] });
    const hugePagesId = await startAndPut("HugePages.pdf", Buffer.from("%PDF-1.7\nhuge-pages"));
    const rHuge = await step(hugePagesId);
    expect(rHuge.status).toBe("failed");
    expect(rHuge.error).toContain("300");

    // 4. OCR unavailable -> clears queue, marks ocr_failed, continues to embedding -> transient 5xx keeps status for retry -> succeeds next call
    extractImpl = async () => ({ pageCount: 2, pages: [{ page: 1, text: "" }, { page: 2, text: "D".repeat(120) }] });
    const ocrId = await startAndPut("Mixed.pdf", Buffer.from("%PDF-1.7\nmixed-content"));
    expect((await step(ocrId)).status).toBe("ocr");
    const rOcrUnavail = await step(ocrId);
    expect(rOcrUnavail.status).toBe("embedding");
    expect(sb.jobs.get(ocrId).ocr_failed).toEqual([1]);

    // Build chunks
    expect((await step(ocrId)).status).toBe("embedding");
    // Transient 5xx on embedding -> keeps embedding status for retry
    sb.setTransient5xx(1);
    const rRetry = await step(ocrId);
    expect(rRetry.status).toBe("embedding");
    expect(rRetry.retrying).toBe(true);
    // Retry succeeds -> ready
    const rReady = await step(ocrId);
    expect(rReady.status).toBe("ready");

    // Cancel removes object + marks cancelled
    const cancelRes = await cancelPost(
      makeRequest(`${APP_URL}/api/admin/kb/cancel`, { body: { jobId: ocrId } })
    );
    expect(cancelRes.status).toBe(200);
    expect(sb.jobs.get(ocrId).status).toBe("cancelled");

    // 5. Stale >2h job becomes failed + removes PDF
    const staleId = await startAndPut("Stale.pdf", Buffer.from("%PDF-1.7\nstale-content"));
    const staleJob = sb.jobs.get(staleId);
    staleJob.updated_at = new Date(Date.now() - 3 * 3600_000).toISOString();
    const rStale = await step(staleId);
    expect(rStale.status).toBe("failed");
    expect(rStale.error).toContain("Expired");
    expect(sb.storage.has(staleJob.storage_path)).toBe(false);

    // 6. Two parallel /step calls don't double-process (status guard)
    let extractCalls = 0;
    extractImpl = async () => {
      extractCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return { pageCount: 1, pages: [{ page: 1, text: "E".repeat(120) }] };
    };
    const parId = await startAndPut("Parallel.pdf", Buffer.from("%PDF-1.7\nparallel-content"));
    await Promise.all([step(parId), step(parId)]);
    expect(extractCalls).toBe(1);
  });

  it("/delete-document requires exact typed confirmName and bumps kbVersion", async () => {
    sb.documents.set(DOC_UUID, {
      id: DOC_UUID,
      name: "BlueBook",
      filename: "BlueBook.pdf",
      sha256: "b".repeat(64),
      pages: 20,
      chunks: 40,
      ocr_pages: 2,
      updated_at: "2026-10-01T00:00:00Z",
    });

    const { POST } = await import("../app/api/admin/kb/delete-document/route.js");
    const { getKbUploadStore } = await import("../lib/kb/upload-store.js");
    const store = getKbUploadStore();
    const verBefore = await store.kbVersion();

    const rWrong = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/delete-document`, {
        body: { documentId: DOC_UUID, confirmName: "bluebook" },
      })
    );
    expect(rWrong.status).toBe(400);
    expect(sb.documents.has(DOC_UUID)).toBe(true);

    const rOk = await POST(
      makeRequest(`${APP_URL}/api/admin/kb/delete-document`, {
        body: { documentId: DOC_UUID, confirmName: "BlueBook" },
      })
    );
    expect(rOk.status).toBe(200);
    expect(sb.documents.has(DOC_UUID)).toBe(false);
    expect(await store.kbVersion()).not.toBe(verBefore);
  });

  it("KbManager renders Basis Pengetahuan section, documents, upload box, and escapes HTML", async () => {
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
    }));
    const { KbManager } = await import("../components/kb-manager.jsx");
    const html = renderToStaticMarkup(
      React.createElement(KbManager, {
        initialDocuments: [
          {
            id: DOC_UUID,
            name: "Brand <script>alert(1)</script>",
            filename: "Brand.pdf",
            pages: 12,
            chunks: 24,
            ocr_pages: 3,
            updated_at: "2026-10-01T10:00:00Z",
          },
        ],
        initialJobs: [],
      })
    );
    expect(html).toContain("Knowledge Base");
    expect(html).toContain('accept="application/pdf"');
    expect(html).toContain("Delete");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    vi.doUnmock("next/navigation");
  });
});
