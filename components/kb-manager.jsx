"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KB_MESSAGES, KB_STATUS_LABELS, MAX_PDF_BYTES } from "../lib/kb/messages";
import { InfoTip } from "./info-tip";

const ACTIVE_STEP_STATUSES = new Set(["awaiting_upload", "extracting", "ocr", "embedding"]);

function formatWibDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  }).format(d);
}

function phaseText(status, progress) {
  if (status === "uploading") return `Uploading PDF (${progress?.pct ?? 0}%)`;
  if (status === "ocr") {
    const done = Number(progress?.done) || 0;
    const total = Number(progress?.total) || 0;
    return total > 0 ? `OCR image pages (${done}/${total})` : "OCR image pages";
  }
  if (status === "embedding") {
    const done = Number(progress?.done) || 0;
    const total = Number(progress?.total) || 0;
    return total > 0 ? `Generating embeddings (${done}/${total})` : "Generating embeddings";
  }
  return KB_STATUS_LABELS[status] || status;
}

function uploadDirectPut(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Upload network error"));
    xhr.onabort = () => reject(new Error("Upload aborted"));
    xhr.send(file);
  });
}

export function KbManager({ initialDocuments = [], initialJobs = [], loadError = null }) {
  const router = useRouter();
  const [documents, setDocuments] = useState(initialDocuments);
  const [jobs, setJobs] = useState(initialJobs);
  const [notice, setNotice] = useState(null); // { ok, err }
  const [pendingReplace, setPendingReplace] = useState(null); // { file, startData }
  const [activeJob, setActiveJob] = useState(() => {
    const found = (initialJobs || []).find((j) => ACTIVE_STEP_STATUSES.has(j.status) && j.status !== "awaiting_upload");
    return found
      ? { jobId: found.id, docName: found.doc_name, status: found.status, progress: { done: 0, total: 0 } }
      : null;
  });
  const [preview, setPreview] = useState(null);
  const [busyPublish, setBusyPublish] = useState(false);
  const [busyCancel, setBusyCancel] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null); // doc object
  const [deleteInput, setDeleteInput] = useState("");
  const [busyDelete, setBusyDelete] = useState(false);

  const fileInputRef = useRef(null);
  const loopRunningRef = useRef(false);
  const stopLoopRef = useRef(false);

  useEffect(() => {
    setDocuments(initialDocuments);
  }, [initialDocuments]);

  useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);

  const loadPreview = useCallback(async (jobId) => {
    try {
      const res = await fetch(`/api/admin/kb/preview?jobId=${encodeURIComponent(jobId)}`, {
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
        return;
      }
      setPreview(data);
      setActiveJob(null);
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.genericError });
    }
  }, []);

  const runStepLoop = useCallback(
    async (jobId, docName) => {
      if (loopRunningRef.current) return;
      loopRunningRef.current = true;
      stopLoopRef.current = false;
      let retryCount = 0;

      try {
        while (!stopLoopRef.current) {
          const res = await fetch("/api/admin/kb/step", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ jobId }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
            setActiveJob(null);
            break;
          }

          setActiveJob({
            jobId,
            docName,
            status: data.status,
            progress: data.progress || { done: 0, total: 0 },
          });

          if (data.status === "ready") {
            await loadPreview(jobId);
            router.refresh();
            break;
          }
          if (data.status === "failed") {
            setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
            setActiveJob(null);
            router.refresh();
            break;
          }
          if (data.status === "cancelled" || data.status === "published") {
            setActiveJob(null);
            router.refresh();
            break;
          }

          if (data.retrying) {
            retryCount += 1;
            if (retryCount > 6) {
              setNotice({ ok: null, err: KB_MESSAGES.genericError });
              setActiveJob(null);
              break;
            }
            await new Promise((r) => setTimeout(r, 1500));
          } else {
            retryCount = 0;
            await new Promise((r) => setTimeout(r, 350));
          }
        }
      } catch {
        setNotice({ ok: null, err: KB_MESSAGES.genericError });
        setActiveJob(null);
      } finally {
        loopRunningRef.current = false;
      }
    },
    [loadPreview, router]
  );

  // Resume an in-progress job or open a ready preview after reload.
  useEffect(() => {
    const readyJob = (initialJobs || []).find((j) => j.status === "ready");
    if (activeJob && ACTIVE_STEP_STATUSES.has(activeJob.status) && activeJob.status !== "awaiting_upload") {
      runStepLoop(activeJob.jobId, activeJob.docName);
    } else if (readyJob && !preview) {
      loadPreview(readyJob.id);
    }
    return () => {
      stopLoopRef.current = true;
    };
    // Run only on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const executeUploadAndProcess = async (file, startData) => {
    setPendingReplace(null);
    setPreview(null);
    setNotice(null);
    setActiveJob({
      jobId: startData.jobId,
      docName: startData.docName,
      status: "uploading",
      progress: { pct: 0, done: 0, total: 100 },
    });

    try {
      await uploadDirectPut(startData.uploadUrl, file, (pct) => {
        setActiveJob((prev) =>
          prev && prev.jobId === startData.jobId
            ? { ...prev, status: "uploading", progress: { pct, done: pct, total: 100 } }
            : prev
        );
      });
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.uploadFailed });
      setActiveJob(null);
      await fetch("/api/admin/kb/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ jobId: startData.jobId }),
      }).catch(() => {});
      return;
    }

    setActiveJob({
      jobId: startData.jobId,
      docName: startData.docName,
      status: "extracting",
      progress: { done: 0, total: 0 },
    });
    await runStepLoop(startData.jobId, startData.docName);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;

    setNotice(null);
    setPendingReplace(null);
    if (!/\.pdf$/i.test(file.name)) {
      setNotice({ ok: null, err: KB_MESSAGES.notPdfExt });
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setNotice({ ok: null, err: KB_MESSAGES.tooLarge });
      return;
    }

    try {
      const res = await fetch("/api/admin/kb/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ filename: file.name, sizeBytes: file.size }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
        return;
      }
      if (data.replaces) {
        setPendingReplace({ file, startData: data });
        return;
      }
      await executeUploadAndProcess(file, data);
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.genericError });
    }
  };

  const handleCancelJob = async (jobId) => {
    if (!jobId) return;
    stopLoopRef.current = true;
    setBusyCancel(true);
    try {
      const res = await fetch("/api/admin/kb/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ jobId }),
      });
      const data = await res.json().catch(() => ({}));
      setActiveJob(null);
      setPreview(null);
      setPendingReplace(null);
      setNotice(
        res.ok
          ? { ok: data.message || KB_MESSAGES.cancelled, err: null }
          : { ok: null, err: data.error || KB_MESSAGES.genericError }
      );
      router.refresh();
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.genericError });
    } finally {
      setBusyCancel(false);
    }
  };

  const handlePublish = async () => {
    if (!preview?.jobId) return;
    setBusyPublish(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/kb/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ jobId: preview.jobId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
        return;
      }
      setPreview(null);
      setNotice({ ok: data.message || KB_MESSAGES.published, err: null });
      router.refresh();
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.genericError });
    } finally {
      setBusyPublish(false);
    }
  };

  const handleConfirmDelete = async (e) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusyDelete(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/kb/delete-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ documentId: deleteTarget.id, confirmName: deleteInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: null, err: data.error || KB_MESSAGES.genericError });
        return;
      }
      setDocuments((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDeleteInput("");
      setNotice({ ok: data.message || KB_MESSAGES.deleted, err: null });
      router.refresh();
    } catch {
      setNotice({ ok: null, err: KB_MESSAGES.genericError });
    } finally {
      setBusyDelete(false);
    }
  };

  const progressPct =
    activeJob?.status === "uploading"
      ? activeJob.progress?.pct ?? 0
      : activeJob?.progress?.total > 0
        ? Math.min(100, Math.round(((activeJob.progress.done || 0) / activeJob.progress.total) * 100))
        : 0;

  return (
    <section className="admin-panel kb-panel" aria-label="Knowledge Base">
      <div className="admin-panel-head">
        <div className="portal-heading-with-tip">
          <h2>Knowledge Base</h2>
          <InfoTip
            label="About Knowledge Base"
            text="Upload guideline PDFs (max 50 MB) to process and review before publishing to Minerva search, or remove outdated documents."
          />
        </div>
        <label className="portal-btn portal-btn-primary portal-btn-sm kb-upload-btn">
          <span>Upload PDF</span>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            className="sr-only"
            disabled={Boolean(activeJob) || busyPublish}
            onChange={handleFileChange}
          />
        </label>
      </div>

      {notice?.ok && (
        <p className="portal-notice portal-ok" role="status">
          {notice.ok}
        </p>
      )}
      {(notice?.err || loadError) && (
        <p className="portal-notice portal-err" role="alert">
          {notice?.err || loadError}
        </p>
      )}

      {pendingReplace && (
        <div className="kb-stage-card" role="region" aria-label="Confirm document replacement">
          <p className="kb-warning-text">
            Will replace document <strong>{pendingReplace.startData.replaces.name}</strong> once published (last updated {formatWibDate(pendingReplace.startData.replaces.updatedAt)}).
          </p>
          <div className="kb-stage-actions">
            <button
              type="button"
              className="portal-btn portal-btn-primary portal-btn-sm"
              onClick={() => executeUploadAndProcess(pendingReplace.file, pendingReplace.startData)}
            >
              Continue upload
            </button>
            <button
              type="button"
              className="portal-btn portal-btn-ghost portal-btn-sm"
              disabled={busyCancel}
              onClick={() => handleCancelJob(pendingReplace.startData.jobId)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {activeJob && (
        <div className="kb-stage-card" role="status" aria-live="polite" data-pending="true">
          <div className="kb-stage-head">
            <div>
              <strong>{activeJob.docName}</strong>
              <p className="portal-muted kb-stage-phase">
                <span className="portal-spinner is-sm" aria-hidden="true" />
                <span>{phaseText(activeJob.status, activeJob.progress)}</span>
              </p>
            </div>
            <button
              type="button"
              className="portal-btn portal-btn-ghost portal-btn-sm"
              disabled={busyCancel}
              onClick={() => handleCancelJob(activeJob.jobId)}
            >
              Cancel
            </button>
          </div>
          <div className="mentor-progress-track" aria-hidden="true">
            <div
              className="mentor-progress-fill"
              style={{ width: `${Math.max(6, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {preview && (
        <div className="kb-stage-card kb-preview-card" role="region" aria-label="Document preview">
          <div className="kb-stage-head">
            <div>
              <h3>Preview: {preview.docName}</h3>
              <p className="portal-muted kb-preview-stats">
                {preview.pageCount} pages · {preview.ocrPages} OCR · {preview.chunkCount} chunks · avg {preview.avgChunkLength} chars
              </p>
            </div>
            <div className="kb-stage-actions">
              <button
                type="button"
                className="portal-btn portal-btn-primary portal-btn-sm"
                disabled={busyPublish || busyCancel}
                data-pending={busyPublish ? "true" : undefined}
                onClick={handlePublish}
              >
                {busyPublish ? (
                  <>
                    <span className="portal-spinner is-sm" aria-hidden="true" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  "Publish"
                )}
              </button>
              <button
                type="button"
                className="portal-btn portal-btn-ghost portal-btn-sm"
                disabled={busyPublish || busyCancel}
                onClick={() => handleCancelJob(preview.jobId)}
              >
                Cancel
              </button>
            </div>
          </div>

          {preview.replaces && (
            <p className="kb-warning-text">
              Will atomically replace document <strong>{preview.replaces.name}</strong> once published.
            </p>
          )}

          {Array.isArray(preview.ocrFailed) && preview.ocrFailed.length > 0 && (
            <p className="learning-conflict" role="note">
              {preview.ocrFailed.length} image page{preview.ocrFailed.length > 1 ? "s" : ""} could not be read (pages: {preview.ocrFailed.slice(0, 12).join(", ")}
              {preview.ocrFailed.length > 12 ? ", ..." : ""}).
            </p>
          )}

          {Array.isArray(preview.samples) && preview.samples.length > 0 && (
            <div className="kb-samples">
              <span className="learning-examples-label">Sample chunks ({preview.samples.length})</span>
              <ul className="kb-sample-list">
                {preview.samples.map((s) => (
                  <li key={s.chunkIndex} className="kb-sample-item">
                    <span className="kb-sample-page">p. {s.page ?? "-"}</span>
                    <p className="kb-sample-text">{s.excerpt}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {documents.length === 0 ? (
        <div className="portal-empty-state">
          <p>No documents in the Supabase knowledge base yet.</p>
        </div>
      ) : (
        <div className="kb-table-wrap">
          <table className="kb-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Pages</th>
                <th>Chunks</th>
                <th>OCR</th>
                <th>Updated (WIB)</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {documents.map((doc) => {
                const isDeleting = deleteTarget?.id === doc.id;
                return (
                  <tr key={doc.id}>
                    <td>
                      <strong className="kb-doc-name">{doc.name}</strong>
                      {isDeleting && (
                        <form className="kb-delete-confirm" onSubmit={handleConfirmDelete}>
                          <label className="portal-field">
                            <span>Type the document name to delete: {doc.name}</span>
                            <input
                              type="text"
                              value={deleteInput}
                              onChange={(e) => setDeleteInput(e.target.value)}
                              placeholder={doc.name}
                              autoFocus
                            />
                          </label>
                          <div className="portal-confirm-inline">
                            <button
                              type="submit"
                              className="portal-btn portal-btn-danger-sm"
                              disabled={busyDelete || deleteInput !== doc.name}
                              data-pending={busyDelete ? "true" : undefined}
                            >
                              {busyDelete ? "Deleting..." : "Delete permanently"}
                            </button>
                            <button
                              type="button"
                              className="portal-btn portal-btn-ghost-sm"
                              disabled={busyDelete}
                              onClick={() => {
                                setDeleteTarget(null);
                                setDeleteInput("");
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </td>
                    <td className="kb-num">{doc.pages ?? 0}</td>
                    <td className="kb-num">{doc.chunks ?? 0}</td>
                    <td className="kb-num">{doc.ocr_pages ?? 0}</td>
                    <td className="kb-date">{formatWibDate(doc.updated_at)}</td>
                    <td className="kb-actions-cell">
                      {!isDeleting && (
                        <button
                          type="button"
                          className="portal-btn portal-btn-ghost portal-btn-sm"
                          onClick={() => {
                            setDeleteTarget(doc);
                            setDeleteInput("");
                            setNotice(null);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {jobs.length > 0 && (
        <details className="mentor-disclosure kb-jobs-disclosure">
          <summary className="mentor-disclosure-summary">
            Upload history ({jobs.length})
          </summary>
          <ul className="kb-jobs-list">
            {jobs.map((j) => (
              <li key={j.id} className="kb-job-row">
                <div className="kb-job-main">
                  <span className="kb-job-name">{j.doc_name}</span>
                  <span className={`kb-status-pill is-${j.status}`}>
                    {KB_STATUS_LABELS[j.status] || j.status}
                  </span>
                  <span className="kb-job-date">{formatWibDate(j.updated_at || j.created_at)}</span>
                </div>
                {j.error && <p className="kb-job-err">{j.error}</p>}
                {j.status === "ready" && preview?.jobId !== j.id && (
                  <button
                    type="button"
                    className="portal-btn portal-btn-secondary portal-btn-sm"
                    onClick={() => loadPreview(j.id)}
                  >
                    Review
                  </button>
                )}
                {ACTIVE_STEP_STATUSES.has(j.status) && j.status !== "awaiting_upload" && !activeJob && (
                  <button
                    type="button"
                    className="portal-btn portal-btn-secondary portal-btn-sm"
                    onClick={() => runStepLoop(j.id, j.doc_name)}
                  >
                    Resume
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
