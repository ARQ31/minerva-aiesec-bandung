"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { learningOkText, learningErrorText } from "../lib/learning/messages";
import { ActionButton } from "./action-button";
import { InfoTip } from "./info-tip";

function CaptureSwitchButton({ checked }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "Disable correction capture" : "Enable correction capture"}
      disabled={pending}
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
      className={`learning-switch${checked ? " is-on" : ""}`}
    >
      <span className="learning-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function LearningReview({
  pending = [],
  approved = [],
  inactive = [],
  pendingCandidates = 0,
  captureEnabled = true,
  noticeOk = null,
  noticeErr = null,
  loadError = null,
  approveAction,
  rejectAction,
  disableAction,
  enableAction,
  editApproveAction,
  processNowAction,
  toggleCaptureAction,
}) {
  const [tab, setTab] = useState("pending");
  const [editingId, setEditingId] = useState(null);
  const [draftLesson, setDraftLesson] = useState("");
  const [draftTopic, setDraftTopic] = useState("");
  const [actionNotice, setActionNotice] = useState(null);
  const noticeTimerRef = useRef(null);

  useEffect(() => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    if (!actionNotice?.ok || actionNotice?.err) return undefined;
    const id = actionNotice.id;
    noticeTimerRef.current = window.setTimeout(() => {
      setActionNotice((prev) => (prev?.id === id ? null : prev));
    }, 6000);
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, [actionNotice]);

  const wrapAction = (fn, onOk) =>
    fn
      ? async (formData) => {
          let res;
          try {
            res = await fn(formData);
          } catch {
            setActionNotice({ ok: null, err: "Something went wrong. Please try again.", id: Date.now() });
            return;
          }
          if (!res) return;
          if (res.ok) {
            let msg = learningOkText(res.lok);
            if (res.lok === "processed" && msg) {
              msg = `${msg} (${Number(res.lc) || 0} new, ${Number(res.lm) || 0} merged, ${Number(res.ld) || 0} discarded).`;
            }
            setActionNotice({ ok: msg, err: null, id: Date.now() });
            onOk?.(res);
          } else {
            setActionNotice({
              ok: null,
              err: learningErrorText(res.le) || "Something went wrong. Please try again.",
              id: Date.now(),
            });
          }
        }
      : undefined;

  const effectiveOk = actionNotice ? actionNotice.ok : noticeOk;
  const effectiveErr = actionNotice ? actionNotice.err : noticeErr;

  const items = tab === "pending" ? pending : tab === "approved" ? approved : inactive;

  const startEdit = (item) => {
    setEditingId(item.id);
    setDraftLesson(item.lesson || "");
    setDraftTopic(item.topic || "");
  };

  const emptyMessage =
    tab === "pending"
      ? captureEnabled
        ? "All corrections have been reviewed."
        : "Capture is paused. Turn on the switch above to start recording new corrections."
      : tab === "approved"
        ? "No active lessons are currently used by Minerva."
        : "No rejected or disabled lessons yet.";

  return (
    <section className="admin-panel learning-panel" aria-label="Self-Learning Agent">
      <div className="admin-panel-head">
        <div className="portal-heading-with-tip">
          <h2>Self-Learning Agent</h2>
          <InfoTip
            label="About Self-Learning Agent"
            text="Corrections from signed-in users are stored anonymously, distilled into short lessons, and applied to Minerva answers once approved by an admin."
          />
        </div>
      </div>

      <div className="learning-control-shell">
        <div className="learning-control-core">
          <div className="learning-control-capture">
            <div className="learning-control-copy">
              <div className="learning-control-title-row">
                <span
                  className={`learning-status-dot${captureEnabled ? " is-on" : ""}`}
                  aria-hidden="true"
                />
                <span className="learning-control-label">Correction capture</span>
                <span className="learning-control-label">|</span>
                <p className="learning-control-sub">
                  {captureEnabled
                    ? "Active · anonymously logging corrections from signed-in users"
                    : "Paused · thumbs-down and active lessons remain active"}
                </p>
              </div>
            </div>
            {toggleCaptureAction && (
              <form action={wrapAction(toggleCaptureAction)} className="learning-switch-form">
                <input type="hidden" name="enabled" value={captureEnabled ? "0" : "1"} />
                <CaptureSwitchButton checked={captureEnabled} />
              </form>
            )}
          </div>

          <div className="learning-control-queue">
            <span className={`learning-queue-count${pendingCandidates > 0 ? " has-items" : ""}`}>
              <strong>{pendingCandidates}</strong> queued
            </span>
            {processNowAction && (
              <form action={wrapAction(processNowAction)} className="learning-process-form">
                <ActionButton
                  label="Process now"
                  pendingLabel="Processing..."
                  className="portal-btn portal-btn-secondary portal-btn-sm"
                  disabled={pendingCandidates === 0}
                />
              </form>
            )}
          </div>
        </div>
      </div>

      {effectiveOk && (
        <p key={actionNotice?.id || effectiveOk} className="portal-notice portal-ok" role="status">
          {effectiveOk}
        </p>
      )}
      {(effectiveErr || loadError) && (
        <p key={actionNotice?.id || effectiveErr || loadError} className="portal-notice portal-err" role="alert">
          {effectiveErr || loadError}
        </p>
      )}

      <div className="portal-segmented" role="tablist" aria-label="Lesson status">
        {[
          { key: "pending", label: "Pending review", count: pending.length },
          { key: "approved", label: "Active", count: approved.length },
          { key: "inactive", label: "Rejected & disabled", count: inactive.length },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`portal-seg-btn${tab === t.key ? " is-active" : ""}`}
            onClick={() => {
              setTab(t.key);
              setEditingId(null);
            }}
          >
            <span>{t.label}</span>
            <span className="portal-seg-count">{t.count}</span>
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="portal-empty-state">
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <ul className="learning-review-list">
          {items.map((item) => {
            const isEditing = editingId === item.id;
            const examples = Array.isArray(item.examples) ? item.examples.slice(0, 3) : [];
            const count = Number(item.support_count) || 1;
            return (
              <li key={item.id} className="learning-card-item">
                <details
                  className="mentor-disclosure learning-card-disclosure"
                  open={isEditing ? true : undefined}
                >
                  <summary className="mentor-disclosure-summary learning-card-summary">
                    <span className="learning-card-summary-main">
                      <span className="learning-card-preview">{item.lesson}</span>
                      <span className="learning-card-meta">
                        {item.topic && <span className="admin-meta-tag">{item.topic}</span>}
                        <span className="learning-support-tag">{count} chats</span>
                        {item.conflict_note && (
                          <span className="learning-conflict-pill">Conflict</span>
                        )}
                        {item.status === "rejected" && (
                          <span className="admin-meta-tag">Rejected</span>
                        )}
                        {item.status === "disabled" && (
                          <span className="admin-meta-tag">Disabled</span>
                        )}
                      </span>
                    </span>
                  </summary>

                  <div className="learning-card-body">
                    {item.conflict_note && (
                      <p className="learning-conflict" role="note">
                        Potential guideline conflict: {item.conflict_note}
                      </p>
                    )}

                    {isEditing ? (
                      <form
                        action={wrapAction(editApproveAction, () => setEditingId(null))}
                        className="learning-edit-form"
                      >
                        <input type="hidden" name="id" value={item.id} />
                        <label className="portal-field">
                          <span>Topic (optional)</span>
                          <input
                            type="text"
                            name="topic"
                            maxLength={80}
                            value={draftTopic}
                            onChange={(e) => setDraftTopic(e.target.value)}
                          />
                        </label>
                        <label className="portal-field">
                          <span>Lesson text (max 300 characters)</span>
                          <textarea
                            name="lesson"
                            rows={3}
                            maxLength={300}
                            required
                            value={draftLesson}
                            onChange={(e) => setDraftLesson(e.target.value)}
                          />
                        </label>
                        <div className="learning-card-foot">
                          <div className="learning-card-foot-start">
                            <ActionButton
                              label="Save & Approve"
                              pendingLabel="Saving..."
                              className="portal-btn portal-btn-primary portal-btn-sm"
                            />
                            <button
                              type="button"
                              className="portal-btn portal-btn-ghost portal-btn-sm"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="learning-lesson-text">{item.lesson}</p>

                        {examples.length > 0 && (
                          <div className="learning-examples-block">
                            <span className="learning-examples-label">
                              Sample conversations ({examples.length})
                            </span>
                            <ul className="learning-example-list">
                              {examples.map((ex, i) => (
                                <li key={i} className="learning-example-item">
                                  {ex?.question && (
                                    <p>
                                      <strong>Question:</strong> {ex.question}
                                    </p>
                                  )}
                                  {ex?.correction && (
                                    <p>
                                      <strong>Correction:</strong> {ex.correction}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="learning-card-foot">
                          {tab === "pending" && (
                            <>
                              <div className="learning-card-foot-start">
                                {approveAction && (
                                  <form action={wrapAction(approveAction)}>
                                    <input type="hidden" name="id" value={item.id} />
                                    <ActionButton
                                      label="Approve"
                                      pendingLabel="Approving..."
                                      className="portal-btn portal-btn-primary portal-btn-sm"
                                    />
                                  </form>
                                )}
                                {editApproveAction && (
                                  <button
                                    type="button"
                                    className="portal-btn portal-btn-secondary portal-btn-sm"
                                    onClick={() => startEdit(item)}
                                  >
                                    Edit
                                  </button>
                                )}
                              </div>
                              {rejectAction && (
                                <form action={wrapAction(rejectAction)} className="learning-card-foot-end">
                                  <input type="hidden" name="id" value={item.id} />
                                  <ActionButton
                                    label="Reject"
                                    pendingLabel="Rejecting..."
                                    className="portal-btn portal-btn-ghost portal-btn-sm"
                                  />
                                </form>
                              )}
                            </>
                          )}

                          {tab === "approved" && (
                            <>
                              <div className="learning-card-foot-start">
                                {editApproveAction && (
                                  <button
                                    type="button"
                                    className="portal-btn portal-btn-secondary portal-btn-sm"
                                    onClick={() => startEdit(item)}
                                  >
                                    Edit
                                  </button>
                                )}
                              </div>
                              {disableAction && (
                                <form action={wrapAction(disableAction)} className="learning-card-foot-end">
                                  <input type="hidden" name="id" value={item.id} />
                                  <ActionButton
                                    label="Disable"
                                    pendingLabel="Disabling..."
                                    className="portal-btn portal-btn-ghost portal-btn-sm"
                                  />
                                </form>
                              )}
                            </>
                          )}

                          {tab === "inactive" && enableAction && (
                            <div className="learning-card-foot-start">
                              <form action={wrapAction(enableAction)}>
                                <input type="hidden" name="id" value={item.id} />
                                <ActionButton
                                  label="Re-enable"
                                  pendingLabel="Enabling..."
                                  className="portal-btn portal-btn-secondary portal-btn-sm"
                                />
                              </form>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
