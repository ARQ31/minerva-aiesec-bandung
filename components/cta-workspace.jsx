"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle,
  Check,
  Clock,
  ArrowSquareOut,
  Eye,
  MagnifyingGlass,
  ArrowsClockwise,
} from "@phosphor-icons/react";
import { formatDue, getDueStatus, driveStatusText } from "../lib/cta/logic";
import { formatOkNotice, errorText } from "../lib/cta/messages";
import { driveFolderUrl } from "../lib/cta/drive-tracking";
import { ActionButton } from "./action-button";
import { InfoTip } from "./info-tip";
import { PortalNoticeBar } from "./portal-notice-bar";

function PreviewList({ previewCtas = [], nowMs }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return previewCtas.filter((c) => {
      if (!q) return true;
      return (
        (c.title || "").toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
      );
    });
  }, [previewCtas, query]);

  return (
    <div className="cta-workspace">
      <div className="cta-preview-banner">
        <Eye size={16} weight="regular" aria-hidden="true" />
        <span>
          <strong>Team Leader Preview Mode</strong>: Showing active CTAs as seen by members. To manage tasks or edit the member roster, go to{" "}
          <Link href="/mentor">/mentor</Link>.
        </span>
      </div>

      <section className="mentor-panel">
        <div className="mentor-panel-head">
          <div>
            <h2>Active CTAs ({previewCtas.length})</h2>
            <p className="portal-muted">Read-only preview to check instruction clarity and deadlines.</p>
          </div>
          <label className="portal-search">
            <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks..."
              aria-label="Search preview tasks"
            />
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="portal-empty-state">
            <p>No active CTAs to display yet.</p>
          </div>
        ) : (
          <div className="cta-task-list">
            {filtered.map((c) => {
              const due = getDueStatus(c.due_at, "open", nowMs);
              return (
                <article key={c.id} className={`cta-task-card is-${due.tone}`}>
                  <div className="cta-task-main">
                    <div className="cta-task-head">
                      <h3 className="cta-task-title">{c.title}</h3>
                    </div>
                    <p className="cta-task-meta">
                      <Clock size={14} weight="regular" aria-hidden="true" />
                      <span>Deadline: {formatDue(c.due_at)}</span>
                    </p>
                    {c.description && <p className="cta-task-desc">{c.description}</p>}
                    {c.link && (
                      <div className="cta-task-links">
                        <a className="portal-icon-link" href={c.link} target="_blank" rel="noopener noreferrer">
                          <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                          <span>Open document / form</span>
                        </a>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

    </div>
  );
}

export function CtaWorkspace({
  assignments = [],
  newie = null,
  telegramEnabled = false,
  nowMs,
  isPreview = false,
  previewCtas = [],
  markDoneAction,
  reopenAction,
  unlinkTelegramAction,
  updateAltEmailsAction,
}) {
  const router = useRouter();
  const [filter, setFilter] = useState(() =>
    assignments.some((a) => a.status !== "done") ? "open" : "all"
  );
  const [query, setQuery] = useState("");
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [awaitingTelegram, setAwaitingTelegram] = useState(false);
  const [refreshingTg, setRefreshingTg] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);
  const refreshTimerRef = useRef(null);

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
            setActionNotice({ ok: formatOkNotice(res.okKey, res), err: null, id: Date.now() });
            onOk?.(res);
          } else {
            setActionNotice({
              ok: null,
              err: errorText(res.e) || "Something went wrong. Please try again.",
              id: Date.now(),
            });
          }
        }
      : undefined;

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (newie?.telegram_chat_id) {
      setAwaitingTelegram(false);
      setRefreshingTg(false);
    }
  }, [newie?.telegram_chat_id]);

  useEffect(() => {
    if (!awaitingTelegram || newie?.telegram_chat_id) return undefined;
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      router.refresh();
    };
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [awaitingTelegram, newie?.telegram_chat_id, router]);

  if (isPreview) {
    return <PreviewList previewCtas={previewCtas} nowMs={nowMs} />;
  }

  const enriched = useMemo(() => {
    return assignments.map((a) => ({
      ...a,
      _due: getDueStatus(a.cta?.due_at, a.status, nowMs),
    }));
  }, [assignments, nowMs]);

  const counts = useMemo(() => {
    let open = 0;
    let overdue = 0;
    let done = 0;
    let review = 0;
    for (const a of enriched) {
      if (a.status === "done") {
        done += 1;
      } else if (a.status === "review") {
        review += 1;
      } else {
        open += 1;
        if (a._due.isOverdue) overdue += 1;
      }
    }
    const total = enriched.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { open, overdue, done, review, total, pct };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = enriched.filter((a) => {
      if (filter === "open" && a.status === "done") return false;
      if (filter === "overdue" && !(a.status === "open" && a._due.isOverdue)) return false;
      if (filter === "done" && a.status !== "done") return false;
      if (!q) return true;
      return (
        (a.cta?.title || "").toLowerCase().includes(q) ||
        (a.cta?.description || "").toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      const rank = { open: 0, review: 1, done: 2 };
      if (a.status !== b.status) return (rank[a.status] ?? 0) - (rank[b.status] ?? 0);
      if (a._due.isOverdue !== b._due.isOverdue) return a._due.isOverdue ? -1 : 1;
      return String(a.cta?.due_at || "").localeCompare(String(b.cta?.due_at || ""));
    });
  }, [enriched, filter, query]);

  const handleManualRefreshTg = () => {
    setRefreshingTg(true);
    router.refresh();
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => setRefreshingTg(false), 1200);
  };

  return (
    <div className="cta-workspace">
      <div className={`cta-top-grid${telegramEnabled ? "" : " is-single"}`}>
        <section className="cta-summary-card" aria-label="Onboarding progress">
          <div className="cta-summary-head">
            <div className="portal-heading-with-tip">
              <h2>Onboarding Progress</h2>
              <InfoTip
                label="About Onboarding Progress"
                text={
                  counts.total === 0
                    ? "No tasks assigned by your Team Leader yet."
                    : counts.done === counts.total
                      ? "All current tasks have been completed."
                      : `${counts.open} task${counts.open > 1 ? "s" : ""} waiting to be completed.`
                }
              />
            </div>
            <strong className="cta-summary-pct">{counts.pct}%</strong>
          </div>

          <div className="mentor-progress-track cta-progress-track" aria-hidden="true">
            <div
              className={`mentor-progress-fill${counts.total > 0 && counts.done === counts.total ? " is-complete" : ""}`}
              style={{ width: `${counts.pct}%` }}
            />
          </div>

          <div className="cta-summary-pills">
            <span className="cta-stat-pill">
              <strong>{counts.open}</strong> to do
            </span>
            <span className={`cta-stat-pill${counts.overdue > 0 ? " is-alert" : ""}`}>
              <strong>{counts.overdue}</strong> overdue
            </span>
            {counts.review > 0 && (
              <span className="cta-stat-pill">
                <strong>{counts.review}</strong> awaiting Team Leader review
              </span>
            )}
            <span className="cta-stat-pill is-done">
              <strong>{counts.done}</strong> done
            </span>
          </div>
        </section>

        {telegramEnabled && (
          <section className="cta-summary-card cta-tg-card" aria-label="Telegram reminders">
            <div className="cta-summary-head">
              <div className="portal-heading-with-tip">
                <h2>Telegram Reminders</h2>
                <InfoTip
                  label="About Telegram Reminders"
                  text={
                    newie?.telegram_chat_id
                      ? "Automatic alerts are active for new CTAs, D-3, D-1, and deadline morning."
                      : "Connect Telegram to receive deadline reminders directly."
                  }
                />
              </div>
              <span className={`mentor-tg-pill${newie?.telegram_chat_id ? " is-linked" : ""}`}>
                {newie?.telegram_chat_id
                  ? newie.telegram_username
                    ? `@${newie.telegram_username}`
                    : "Connected"
                  : "Not linked"}
              </span>
            </div>

            <div className="cta-tg-actions">
              {newie?.telegram_chat_id ? (
                !confirmUnlink ? (
                  <button
                    type="button"
                    className="portal-btn portal-btn-ghost portal-btn-sm"
                    onClick={() => setConfirmUnlink(true)}
                  >
                    Disconnect Telegram
                  </button>
                ) : (
                  <div className="portal-confirm-inline">
                    <form action={wrapAction(unlinkTelegramAction, () => setConfirmUnlink(false))}>
                      <ActionButton
                        label="Yes, disconnect"
                        pendingLabel="Disconnecting..."
                        className="portal-btn portal-btn-danger-sm"
                      />
                    </form>
                    <button
                      type="button"
                      className="portal-btn portal-btn-ghost-sm"
                      onClick={() => setConfirmUnlink(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )
              ) : (
                <>
                  <form
                    action="/api/telegram/connect"
                    method="post"
                    target="_blank"
                    onSubmit={() => setAwaitingTelegram(true)}
                  >
                    <button type="submit" className="portal-btn portal-btn-primary">
                      Connect Telegram
                    </button>
                  </form>
                  <button
                    type="button"
                    className="portal-btn portal-btn-secondary"
                    onClick={handleManualRefreshTg}
                  >
                    <ArrowsClockwise size={15} weight="bold" aria-hidden="true" className={refreshingTg ? "is-spin" : undefined} />
                    <span>{refreshingTg ? "Checking..." : "Check status"}</span>
                  </button>
                </>
              )}
            </div>
          </section>
        )}
      </div>

      <section className="mentor-panel" aria-label="Your CTA list">
        <div className="mentor-toolbar">
          <div className="portal-segmented" role="tablist" aria-label="Filter CTA status">
            {[
              { key: "open", label: "To Do", count: counts.open + counts.review },
              { key: "overdue", label: "Overdue", count: counts.overdue },
              { key: "done", label: "Done", count: counts.done },
              { key: "all", label: "All", count: counts.total },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={filter === tab.key}
                className={`portal-seg-btn${filter === tab.key ? " is-active" : ""}`}
                onClick={() => setFilter(tab.key)}
              >
                <span>{tab.label}</span>
                <span className="portal-seg-count">{tab.count}</span>
              </button>
            ))}
          </div>

          <label className="portal-search">
            <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title or description..."
              aria-label="Search CTA tasks"
            />
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="portal-empty-state">
            <p>
              {counts.total === 0
                ? "No CTAs from your Team Leader yet."
                : filter === "open"
                  ? "You have completed all open tasks."
                  : "No tasks match this filter."}
            </p>
            {(filter !== "all" || query) && counts.total > 0 && (
              <button
                type="button"
                className="portal-btn portal-btn-ghost"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                View all tasks
              </button>
            )}
          </div>
        ) : (
          <div className="cta-task-list">
            {filtered.map((a) => {
              const isDone = a.status === "done";
              const isReview = a.status === "review";
              const tracked = Boolean(a.cta?.drive_folder_id);
              const due = a._due;
              const ds = a.drive_summary;
              return (
                <article
                  key={a.id}
                  className={`cta-task-card is-${due.tone}${isDone ? " is-completed" : ""}`}
                >
                  <div className="cta-task-main">
                    <div className="cta-task-head">
                      <h3 className={`cta-task-title${isDone ? " is-done" : ""}`}>
                        {isDone && <CheckCircle size={17} weight="fill" aria-hidden="true" className="cta-done-ico" />}
                        <span>{a.cta?.title}</span>
                      </h3>
                      {isReview && (
                        <span className="mentor-status-badge is-soon">
                          Awaiting Team Leader review
                        </span>
                      )}
                    </div>

                    <p className="cta-task-meta">
                      <Clock size={14} weight="regular" aria-hidden="true" />
                      <span>Deadline: {formatDue(a.cta?.due_at)}</span>
                      {isDone && a.done_at && (
                        <span> · Completed: {formatDue(a.done_at)}</span>
                      )}
                    </p>

                    {a.cta?.description && <p className="cta-task-desc">{a.cta.description}</p>}

                    {a.cta?.link && (
                      <div className="cta-task-links">
                        <a
                          className="portal-icon-link"
                          href={a.cta.link}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                          <span>Open document / link</span>
                        </a>
                      </div>
                    )}

                    {tracked && (
                      <div className="mentor-drive">
                        <div className="mentor-drive-head">
                          <span className="mentor-drive-path">Upload to Drive: {a.cta.drive_folder_path || "CTA folder"}</span>
                          <a className="portal-icon-link" href={driveFolderUrl(a.cta.drive_folder_id)} target="_blank" rel="noopener noreferrer">
                            <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                            <span>Open folder</span>
                          </a>
                        </div>
                        <p className="portal-muted mentor-drive-hint">
                          {a.drive_checked_at ? (
                            <>
                              Last checked by Minerva {formatDue(a.drive_checked_at)}:{" "}
                              <span className={`mentor-drive-pill is-${a.drive_status || "unknown"}`}>{driveStatusText(a.drive_status)}</span>
                              {ds?.freestyle && " · without rawmat (freestyle, noted only)"}
                              {ds?.confidence === "perkiraan" && " · file ownership is estimated"}
                            </>
                          ) : (
                            "Minerva checks this folder on D-1 and deadline day. Upload your rawmat and content outputs here."
                          )}
                        </p>
                        {ds?.files?.length > 0 && (
                          <span className="mentor-drive-files">
                            {ds.files.slice(0, 5).map((f, i) =>
                              f.link ? (
                                <a key={i} href={f.link} target="_blank" rel="noopener noreferrer">
                                  {f.name}
                                </a>
                              ) : (
                                <span key={i}>{f.name}</span>
                              )
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="cta-task-action">
                    {isDone ? (
                      <form action={wrapAction(reopenAction)}>
                        <input type="hidden" name="id" value={a.id} />
                        <ActionButton
                          label="Reopen"
                          pendingLabel="Reopening..."
                          className="portal-btn portal-btn-ghost"
                        />
                      </form>
                    ) : isReview ? (
                      <form action={wrapAction(reopenAction)}>
                        <input type="hidden" name="id" value={a.id} />
                        <ActionButton
                          label="Cancel review"
                          pendingLabel="Cancelling..."
                          className="portal-btn portal-btn-ghost"
                          title="Cancel review request"
                        />
                      </form>
                    ) : (
                      <form action={wrapAction(markDoneAction)}>
                        <input type="hidden" name="id" value={a.id} />
                        <ActionButton
                          label={tracked ? "Request Team Leader review" : "Mark as done"}
                          pendingLabel="Saving..."
                          icon={<Check size={14} weight="bold" aria-hidden="true" />}
                          className="portal-btn portal-btn-primary"
                        />
                      </form>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {updateAltEmailsAction && (
        <section className="mentor-panel" aria-label="Google Drive upload emails">
          <div className="mentor-panel-head">
            <div className="portal-heading-with-tip">
              <h2>Google Drive Upload Emails</h2>
              <InfoTip
                label="About Google Drive Upload Emails"
                text="Uploading to Drive with another account (e.g., your AIESEC email)? Add it here so Minerva recognizes your files."
              />
            </div>
          </div>
          <form action={wrapAction(updateAltEmailsAction)} className="mentor-inline-form">
            <label className="portal-field">
              <span>Other emails (comma-separated, max 5)</span>
              <input
                name="altEmails"
                type="text"
                maxLength={1500}
                defaultValue={(newie?.alt_emails || []).join(", ")}
                placeholder="name@aiesec.or.id"
              />
            </label>
            <div className="mentor-inline-form-actions">
              <ActionButton
                label="Save emails"
                pendingLabel="Saving..."
                className="portal-btn portal-btn-secondary"
              />
            </div>
          </form>
        </section>
      )}

      <PortalNoticeBar
        floating
        okMessage={actionNotice?.ok}
        errMessage={actionNotice?.err}
        noticeKey={actionNotice?.id}
      />
    </div>
  );
}
