// Supabase Storage + PostgREST store for admin KB PDF uploads (no SDK).
import { createPostgrest, supabaseEnv } from "../store/postgrest";
import { toPgVector } from "./embed.js";
import { MAX_PDF_BYTES } from "./ingest.js";
import { isUuid } from "../cta/logic";

const enc = encodeURIComponent;
const encodeStoragePath = (p) => String(p || "").split("/").map(enc).join("/");
const BUCKET = "kb-uploads";
const VERSION_TTL_MS = 5 * 60 * 1000;

const JOB_SUMMARY_SELECT =
  "id,created_at,updated_at,status,doc_name,filename,storage_path,size_bytes,sha256,page_count,ocr_queue,ocr_pages,ocr_failed,chunk_count,embedded_count,replaces_document_id,error";
const JOB_FULL_SELECT = `${JOB_SUMMARY_SELECT},page_texts`;
const DOC_SELECT = "id,name,filename,pages,chunks,ocr_pages,updated_at";

function storageAuthHeaders(serviceKey) {
  const key = serviceKey.trim();
  return {
    apikey: key,
    ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
  };
}

export function createKbUploadStore({ url, serviceKey, timeoutMs = 15000 }) {
  const projectUrl = url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const storageBase = `${projectUrl}/storage/v1`;
  const call = createPostgrest({ url, serviceKey, timeoutMs });
  const authHeaders = storageAuthHeaders(serviceKey);

  let versionCache = { value: null, expiresAt: 0 };
  const invalidateVersion = () => {
    versionCache = { value: null, expiresAt: 0 };
  };

  async function createSignedUpload(storagePath) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${storageBase}/object/upload/sign/${BUCKET}/${encodeStoragePath(storagePath)}`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
        cache: "no-store",
      });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`Storage sign ${res.status}: ${text.slice(0, 160)}`);
        err.status = res.status;
        throw err;
      }
      const data = text ? JSON.parse(text) : {};
      const rawUrl = String(data.url || data.signedURL || "");
      const uploadUrl = rawUrl.startsWith("http")
        ? rawUrl
        : `${storageBase}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
      return { uploadUrl, token: data.token || null };
    } finally {
      clearTimeout(timer);
    }
  }

  async function downloadObject(storagePath, { maxBytes = MAX_PDF_BYTES, downloadTimeoutMs = 25000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), downloadTimeoutMs);
    try {
      const res = await fetch(`${storageBase}/object/${BUCKET}/${encodeStoragePath(storagePath)}`, {
        method: "GET",
        headers: authHeaders,
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        const err = new Error(`Storage download ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const cl = Number(res.headers.get("content-length"));
      if (Number.isFinite(cl) && cl > maxBytes) {
        const err = new Error("PDF exceeds 50 MB");
        err.code = "TOO_LARGE";
        throw err;
      }
      if (!res.body || typeof res.body.getReader !== "function") {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > maxBytes) {
          const err = new Error("PDF exceeds 50 MB");
          err.code = "TOO_LARGE";
          throw err;
        }
        return Buffer.from(ab);
      }
      const reader = res.body.getReader();
      const parts = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          const err = new Error("PDF exceeds 50 MB");
          err.code = "TOO_LARGE";
          throw err;
        }
        parts.push(Buffer.from(value));
      }
      return Buffer.concat(parts, total);
    } finally {
      clearTimeout(timer);
    }
  }

  async function removeObject(storagePath) {
    if (!storagePath) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${storageBase}/object/${BUCKET}/${encodeStoragePath(storagePath)}`, {
        method: "DELETE",
        headers: authHeaders,
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok && res.status !== 404) {
        console.warn(`[KB Storage] delete failed (${res.status}) for ${storagePath}`);
      }
    } catch (err) {
      console.warn(`[KB Storage] delete error: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    createSignedUpload,
    downloadObject,
    removeObject,

    async createJob({ id, docName, filename, storagePath, replacesDocumentId = null }) {
      const rows = await call(`kb_ingest_jobs?select=${JOB_SUMMARY_SELECT}`, {
        method: "POST",
        body: {
          ...(id ? { id } : {}),
          status: "awaiting_upload",
          doc_name: docName,
          filename: String(filename || "").slice(0, 200),
          storage_path: storagePath,
          replaces_document_id: replacesDocumentId || null,
        },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },

    async getJob(id) {
      if (!isUuid(id)) return null;
      const rows = await call(`kb_ingest_jobs?select=${JOB_FULL_SELECT}&id=eq.${enc(id)}&limit=1`);
      return rows?.[0] || null;
    },

    async listJobs(limit = 20) {
      const cap = Math.max(1, Math.min(Number(limit) || 20, 50));
      return (await call(`kb_ingest_jobs?select=${JOB_SUMMARY_SELECT}&order=created_at.desc&limit=${cap}`)) || [];
    },

    async updateJob(id, patch, { expectedStatus, expectedUpdatedAt } = {}) {
      if (!isUuid(id)) return null;
      const filters = [`id=eq.${enc(id)}`];
      if (expectedStatus) filters.push(`status=eq.${enc(expectedStatus)}`);
      if (expectedUpdatedAt) filters.push(`updated_at=eq.${enc(expectedUpdatedAt)}`);
      const rows = await call(`kb_ingest_jobs?${filters.join("&")}&select=${JOB_FULL_SELECT}`, {
        method: "PATCH",
        body: { ...patch, updated_at: new Date().toISOString() },
        prefer: "return=representation",
      });
      return rows?.[0] || null;
    },

    async insertStagingChunks(jobId, rows) {
      if (!isUuid(jobId) || !Array.isArray(rows) || rows.length === 0) return;
      for (let i = 0; i < rows.length; i += 50) {
        const batch = rows.slice(i, i + 50).map((r) => ({
          job_id: jobId,
          chunk_index: r.index ?? r.chunk_index,
          page: r.page ?? null,
          content: r.content,
        }));
        await call("kb_staging_chunks?on_conflict=job_id,chunk_index", {
          method: "POST",
          body: batch,
          prefer: "resolution=merge-duplicates,return=minimal",
        });
      }
    },

    async listUnembeddedChunks(jobId, limit = 64) {
      if (!isUuid(jobId)) return [];
      const cap = Math.max(1, Math.min(Number(limit) || 64, 100));
      return (
        (await call(
          `kb_staging_chunks?select=chunk_index,page,content&job_id=eq.${enc(jobId)}&embedding=is.null&order=chunk_index.asc&limit=${cap}`
        )) || []
      );
    },

    async setChunkEmbeddings(jobId, items) {
      if (!isUuid(jobId) || !Array.isArray(items) || items.length === 0) return;
      for (let i = 0; i < items.length; i += 32) {
        const batch = items.slice(i, i + 32).map((item) => ({
          job_id: jobId,
          chunk_index: item.chunkIndex ?? item.chunk_index,
          page: item.page ?? null,
          content: item.content,
          embedding: toPgVector(item.embedding),
        }));
        await call("kb_staging_chunks?on_conflict=job_id,chunk_index", {
          method: "POST",
          body: batch,
          prefer: "resolution=merge-duplicates,return=minimal",
        });
      }
    },

    async stagingSample(jobId, n = 5) {
      if (!isUuid(jobId)) return [];
      const cap = Math.max(1, Math.min(Number(n) || 5, 20));
      return (
        (await call(
          `kb_staging_chunks?select=chunk_index,page,content&job_id=eq.${enc(jobId)}&order=chunk_index.asc&limit=${cap}`
        )) || []
      );
    },

    async stagingStats(jobId, sampleLimit = 5) {
      if (!isUuid(jobId)) return { avgChunkLength: 0, samples: [] };
      const rows =
        (await call(
          `kb_staging_chunks?select=chunk_index,page,content&job_id=eq.${enc(jobId)}&order=chunk_index.asc&limit=1000`
        )) || [];
      const totalChars = rows.reduce((acc, r) => acc + String(r.content || "").length, 0);
      const avgChunkLength = rows.length > 0 ? Math.round(totalChars / rows.length) : 0;
      const samples = rows.slice(0, sampleLimit).map((r) => ({
        chunkIndex: r.chunk_index,
        page: r.page,
        excerpt: String(r.content || "").slice(0, 400),
      }));
      return { avgChunkLength, samples };
    },

    async publishJob(id) {
      if (!isUuid(id)) throw new Error("Invalid job id");
      const newDocId = await call("rpc/publish_kb_job", {
        method: "POST",
        body: { p_job_id: id },
      });
      invalidateVersion();
      return newDocId;
    },

    async cancelJob(id) {
      if (!isUuid(id)) return null;
      const job = await this.getJob(id);
      if (!job) return null;
      await call(`kb_staging_chunks?job_id=eq.${enc(id)}`, {
        method: "DELETE",
        prefer: "return=minimal",
      }).catch(() => {});
      await removeObject(job.storage_path);
      return this.updateJob(id, { status: "cancelled", page_texts: [], ocr_queue: [] });
    },

    async listDocuments() {
      return (await call(`kb_documents?select=${DOC_SELECT}&order=updated_at.desc&limit=200`)) || [];
    },

    async getDocument(id) {
      if (!isUuid(id)) return null;
      const rows = await call(`kb_documents?select=${DOC_SELECT}&id=eq.${enc(id)}&limit=1`);
      return rows?.[0] || null;
    },

    async deleteDocument(id) {
      if (!isUuid(id)) return false;
      await call(`kb_documents?id=eq.${enc(id)}`, {
        method: "DELETE",
        prefer: "return=minimal",
      });
      invalidateVersion();
      return true;
    },

    async findDocumentByName(name) {
      const rows = await call(`kb_documents?select=id,name,updated_at&name=eq.${enc(name)}&limit=1`);
      return rows?.[0] || null;
    },

    async findDocumentBySha(sha) {
      const rows = await call(`kb_documents?select=id,name,updated_at&sha256=eq.${enc(sha)}&limit=1`);
      return rows?.[0] || null;
    },

    async kbVersion(now = Date.now()) {
      if (versionCache.value !== null && now < versionCache.expiresAt) {
        return versionCache.value;
      }
      try {
        const rows = (await call("kb_documents?select=updated_at&order=updated_at.desc&limit=500")) || [];
        const latest = rows[0]?.updated_at ? String(rows[0].updated_at) : "0";
        const val = `${rows.length}:${latest}`;
        versionCache = { value: val, expiresAt: now + VERSION_TTL_MS };
        return val;
      } catch (err) {
        console.warn("[KB] kbVersion failed:", err.message);
        return "";
      }
    },

    _invalidateVersion: invalidateVersion,
  };
}

let cachedKey = null;
let cachedStore = null;

export function getKbUploadStore(env = process.env) {
  const cfg = supabaseEnv(env);
  if (!cfg) return null;
  const key = `${cfg.url}\0${cfg.serviceKey}`;
  if (cachedStore && cachedKey === key) return cachedStore;
  cachedKey = key;
  cachedStore = createKbUploadStore(cfg);
  return cachedStore;
}
