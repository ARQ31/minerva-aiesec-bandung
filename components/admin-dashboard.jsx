"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CaretRight,
  Copy,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { InfoTip } from "./info-tip";

const pct = (n) => `${Math.round((n || 0) * 100)}%`;

const fmtDay = (d) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const fmtWibTimestamp = (iso) =>
  new Date(iso).toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  });

function formatCaseMarkdown(item, kind = "feedback") {
  const heading =
    kind === "fallback"
      ? "### Agent Fallback Case"
      : item.feedback?.rating === 1
        ? "### Positive Feedback"
        : "### Needs Improvement Case";
  const parts = [
    heading,
    `- **Time (WIB):** ${fmtWibTimestamp(item.created_at)}`,
    `- **Question:** ${item.question || "–"}`,
  ];
  if (item.fallback_reason) parts.push(`- **Fallback Reason:** ${item.fallback_reason}`);
  if (item.source || item.model) {
    parts.push(`- **Pipeline:** ${[item.source, item.model].filter(Boolean).join(" / ")}`);
  }
  if (item.feedback?.comment) {
    parts.push(`- **User Comment:** ${item.feedback.comment}`);
  }
  parts.push("", "**Bot Answer:**", "```", item.answer || "–", "```");
  return parts.join("\n");
}

export function AdminDashboard({ stats, days = 30 }) {
  const perDay = stats?.perDay || [];
  const topQuestions = stats?.topQuestions || [];
  const downvoted = stats?.downvoted || [];
  const upvoted = stats?.upvoted || [];
  const fallbacks = stats?.fallbacks || [];
  const toolUsage = stats?.toolUsage || [];
  const widgetUsage = stats?.widgetUsage || [];
  const sourceBreakdown = stats?.sourceBreakdown || { agent: 0, cache: 0, fallback: 0 };

  const [inspectorTab, setInspectorTab] = useState("feedback");
  const [feedbackFilter, setFeedbackFilter] = useState("down");
  const [inspectorQuery, setInspectorQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const maxDayCount = useMemo(
    () => Math.max(1, ...perDay.map((d) => d.count || 0)),
    [perDay]
  );

  const maxToolCount = useMemo(
    () => Math.max(1, ...toolUsage.map(([, n]) => n || 0)),
    [toolUsage]
  );

  const maxWidgetCount = useMemo(
    () => Math.max(1, ...widgetUsage.map(([, n]) => n || 0)),
    [widgetUsage]
  );

  const allFeedback = useMemo(() => {
    return [...downvoted, ...upvoted].sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || ""))
    );
  }, [downvoted, upvoted]);

  const visibleFeedback = useMemo(() => {
    const base =
      feedbackFilter === "down"
        ? downvoted
        : feedbackFilter === "up"
          ? upvoted
          : allFeedback;
    const q = inspectorQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((l) => {
      const inQ = (l.question || "").toLowerCase().includes(q);
      const inC = (l.feedback?.comment || "").toLowerCase().includes(q);
      const inA = (l.answer || "").toLowerCase().includes(q);
      return inQ || inC || inA;
    });
  }, [feedbackFilter, downvoted, upvoted, allFeedback, inspectorQuery]);

  const visibleFallbacks = useMemo(() => {
    const q = inspectorQuery.trim().toLowerCase();
    if (!q) return fallbacks;
    return fallbacks.filter((l) => {
      const inQ = (l.question || "").toLowerCase().includes(q);
      const inR = (l.fallback_reason || "").toLowerCase().includes(q);
      const inA = (l.answer || "").toLowerCase().includes(q);
      return inQ || inR || inA;
    });
  }, [fallbacks, inspectorQuery]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyCase = async (item, kind) => {
    const text = formatCaseMarkdown(item, kind);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedId(item.id);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const totalFeedback = (stats?.up || 0) + (stats?.down || 0);
  const satisfactionPct = totalFeedback > 0 ? pct((stats.up || 0) / totalFeedback) : "–";
  const agentHealth = pct(1 - (stats?.fallbackRate || 0));
  const totalWidgets = widgetUsage.reduce((acc, [, n]) => acc + n, 0);
  const sourceTotal = Math.max(
    1,
    (sourceBreakdown.agent || 0) + (sourceBreakdown.cache || 0) + (sourceBreakdown.fallback || 0)
  );

  const midIdx = perDay.length > 2 ? Math.floor(perDay.length / 2) : -1;
  const fallbackAlert = (stats?.fallbackRate || 0) >= 0.15;

  return (
    <div className="admin-dashboard">
      <section className="portal-kpi-strip admin-kpi-strip" aria-label="Admin metric summary">
        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Questions ({days} days)</span>
          <strong className="portal-kpi-value">{stats?.total ?? 0}</strong>
          <span className="portal-kpi-sub">
            {((stats?.total || 0) / Math.max(1, days)).toFixed(1)} / day avg
          </span>
        </div>

        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Agent Health</span>
          <strong className={`portal-kpi-value${fallbackAlert ? " is-alert" : ""}`}>
            {agentHealth}
          </strong>
          <span className="portal-kpi-sub">
            {pct(stats?.fallbackRate)} fallback · {sourceBreakdown.cache || 0} cache
          </span>
        </div>

        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">User Satisfaction</span>
          <strong className="portal-kpi-value">{satisfactionPct}</strong>
          <span className="portal-kpi-sub">
            {stats?.up ?? 0} helpful · {stats?.down ?? 0} needs fix
          </span>
        </div>

        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Response Speed</span>
          <strong className="portal-kpi-value">
            {stats?.medianLatencyMs ? `${(stats.medianLatencyMs / 1000).toFixed(1)}s` : "–"}
          </strong>
          <span className="portal-kpi-sub">
            p95: {stats?.p95LatencyMs ? `${(stats.p95LatencyMs / 1000).toFixed(1)}s` : "–"}
          </span>
        </div>

        <div className="portal-kpi-cell">
          <span className="portal-kpi-label">Multimodal &amp; Widgets</span>
          <strong className="portal-kpi-value">{stats?.imageReviews ?? 0}</strong>
          <span className="portal-kpi-sub">{totalWidgets} interactive widgets</span>
        </div>
      </section>

      <section className="admin-panel" aria-label="Daily question volume">
        <div className="admin-panel-head">
          <div className="portal-heading-with-tip">
            <h2>Questions per Day (WIB)</h2>
            <InfoTip
              label="About Questions per Day (WIB)"
              text={`Daily interaction distribution across ${days} WIB calendar days.`}
            />
          </div>
          <span className="admin-chart-peak">Peak {maxDayCount} / day</span>
        </div>

        {perDay.length === 0 ? (
          <p className="admin-empty">No data available for this date range.</p>
        ) : (
          <div className="admin-chart-frame">
            <div className="admin-chart-yaxis" aria-hidden="true">
              <span>{maxDayCount}</span>
              <span>{Math.round(maxDayCount / 2)}</span>
              <span>0</span>
            </div>
            <div className="admin-chart-plot">
              <div className="admin-chart-grid" aria-hidden="true">
                <span className="admin-gridline" style={{ bottom: "100%" }} />
                <span className="admin-gridline" style={{ bottom: "50%" }} />
                <span className="admin-gridline" style={{ bottom: "0%" }} />
              </div>
              <div className="admin-bars-row" role="img" aria-label="Daily questions chart">
                {perDay.map((d) => {
                  const heightPct = Math.round(((d.count || 0) / maxDayCount) * 100);
                  const tip = `${fmtDay(d.day)} · ${d.count} questions`;
                  return (
                    <div key={d.day} className="admin-bar-slot" title={tip}>
                      <div
                        className={`admin-bar${d.count === 0 ? " is-zero" : ""}`}
                        style={{ height: d.count ? `${Math.max(4, heightPct)}%` : "2px" }}
                        data-tip={tip}
                        tabIndex={0}
                        aria-label={tip}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="admin-chart-xaxis">
                <span>{fmtDay(perDay[0].day)}</span>
                {midIdx > 0 && <span>{fmtDay(perDay[midIdx].day)}</span>}
                <span>{fmtDay(perDay[perDay.length - 1].day)}</span>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="admin-panel" aria-label="Most frequently asked questions">
        <div className="admin-panel-head">
          <div className="portal-heading-with-tip">
            <h2>Most Frequently Asked Questions</h2>
            <InfoTip
              label="About Most Frequently Asked Questions"
              text={`Top ${topQuestions.length} most frequently asked topics.`}
            />
          </div>
        </div>

        {topQuestions.length === 0 ? (
          <p className="admin-empty">No question data yet.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th className="is-num">Count</th>
                  <th className="is-num">Needs Fix</th>
                </tr>
              </thead>
              <tbody>
                {topQuestions.map((q, i) => (
                  <tr key={`${q.question}-${i}`}>
                    <td>
                      <span className="admin-q-rank">{String(i + 1).padStart(2, "0")}</span>
                      <span>{q.question}</span>
                    </td>
                    <td className="is-num">{q.count}</td>
                    <td className="is-num">
                      {q.down > 0 ? <span className="admin-down-pill">{q.down}</span> : "0"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="admin-analytics-grid">
        <section className="admin-panel" aria-label="Agent pipeline and tools">
          <div className="admin-panel-head">
            <div className="portal-heading-with-tip">
              <h2>Agent Pipeline &amp; Tools</h2>
              <InfoTip
                label="About Agent Pipeline & Tools"
                text="Share of answer sources and agent tool calls."
              />
            </div>
          </div>

          <div className="admin-source-block">
            <div className="admin-source-bar" aria-hidden="true">
              <span
                className="admin-source-seg is-agent"
                style={{ width: `${Math.round(((sourceBreakdown.agent || 0) / sourceTotal) * 100)}%` }}
              />
              <span
                className="admin-source-seg is-cache"
                style={{ width: `${Math.round(((sourceBreakdown.cache || 0) / sourceTotal) * 100)}%` }}
              />
              <span
                className="admin-source-seg is-fallback"
                style={{ width: `${Math.round(((sourceBreakdown.fallback || 0) / sourceTotal) * 100)}%` }}
              />
            </div>
            <div className="admin-source-legend">
              <span>
                <i className="dot is-agent" /> Agent LLM: <strong>{sourceBreakdown.agent || 0}</strong>
              </span>
              <span>
                <i className="dot is-cache" /> Cache: <strong>{sourceBreakdown.cache || 0}</strong>
              </span>
              <span>
                <i className="dot is-fallback" /> Fallback: <strong>{sourceBreakdown.fallback || 0}</strong>
              </span>
            </div>
          </div>

          {toolUsage.length === 0 ? (
            <p className="admin-empty">No tool calls recorded yet.</p>
          ) : (
            <ul className="admin-tool-list">
              {toolUsage.map(([tool, count]) => {
                const barWidth = Math.round((count / maxToolCount) * 100);
                return (
                  <li key={tool} className="admin-tool-row">
                    <div className="admin-tool-meta">
                      <code>{tool}</code>
                      <span className="admin-tool-count">{count}</span>
                    </div>
                    <div className="admin-tool-track" aria-hidden="true">
                      <div className="admin-tool-fill" style={{ width: `${Math.max(4, barWidth)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="admin-panel" aria-label="Triggered interactive widgets">
          <div className="admin-panel-head">
            <div className="portal-heading-with-tip">
              <h2>Interactive Widgets</h2>
              <InfoTip
                label="About Interactive Widgets"
                text="Interactive UI components displayed by the agent."
              />
            </div>
          </div>

          {widgetUsage.length === 0 ? (
            <p className="admin-empty">No interactive widgets triggered yet.</p>
          ) : (
            <ul className="admin-tool-list">
              {widgetUsage.map(([widget, count]) => {
                const barWidth = Math.round((count / maxWidgetCount) * 100);
                return (
                  <li key={widget} className="admin-tool-row">
                    <div className="admin-tool-meta">
                      <code>{widget}</code>
                      <span className="admin-tool-count">{count}</span>
                    </div>
                    <div className="admin-tool-track" aria-hidden="true">
                      <div className="admin-tool-fill is-widget" style={{ width: `${Math.max(4, barWidth)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="admin-panel" aria-label="Feedback and fallback log inspector">
        <div className="admin-panel-head">
          <div className="portal-heading-with-tip">
            <h2>Feedback &amp; Fallback Inspector</h2>
            <InfoTip
              label="About Feedback & Fallback Inspector"
              text="Inspect user comments and fallback responses in detail, and copy cases for evaluation."
            />
          </div>
          <label className="portal-search">
            <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
            <input
              type="search"
              value={inspectorQuery}
              onChange={(e) => setInspectorQuery(e.target.value)}
              placeholder="Search questions, comments, or answers..."
              aria-label="Search logs"
            />
          </label>
        </div>

        <div className="mentor-toolbar">
          <div className="portal-segmented" role="tablist" aria-label="Log inspector mode">
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "feedback"}
              className={`portal-seg-btn${inspectorTab === "feedback" ? " is-active" : ""}`}
              onClick={() => setInspectorTab("feedback")}
            >
              <span>Feedback Triage</span>
              <span className="portal-seg-count">{allFeedback.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "fallbacks"}
              className={`portal-seg-btn${inspectorTab === "fallbacks" ? " is-active" : ""}`}
              onClick={() => setInspectorTab("fallbacks")}
            >
              <span>Fallback Logs</span>
              <span className="portal-seg-count">{fallbacks.length}</span>
            </button>
          </div>

          {inspectorTab === "feedback" && (
            <div className="portal-segmented" role="group" aria-label="Filter feedback rating">
              {[
                { key: "down", label: "Needs fix (-1)", count: downvoted.length },
                { key: "up", label: "Helpful (+1)", count: upvoted.length },
                { key: "all", label: "All", count: allFeedback.length },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`portal-seg-btn${feedbackFilter === f.key ? " is-active" : ""}`}
                  onClick={() => setFeedbackFilter(f.key)}
                >
                  <span>{f.label}</span>
                  <span className="portal-seg-count">{f.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {inspectorTab === "feedback" ? (
          visibleFeedback.length === 0 ? (
            <p className="admin-empty">
              {allFeedback.length === 0
                ? "No feedback recorded in this time range."
                : "No feedback matches this filter or search."}
            </p>
          ) : (
            <ul className="admin-triage-list">
              {visibleFeedback.map((l) => {
                const isExpanded = expandedIds.has(l.id);
                const isCopied = copiedId === l.id;
                const isUp = l.feedback?.rating === 1;
                return (
                  <li key={l.id} className="admin-triage-item">
                    <div className="admin-triage-top">
                      <div className="admin-triage-main">
                        <div className="admin-triage-meta-row">
                          <span className="admin-triage-time">{fmtWibTimestamp(l.created_at)}</span>
                          <span className={`mentor-status-badge ${isUp ? "is-done" : "is-late"}`}>
                            {isUp ? "Helpful (+1)" : "Needs fix (-1)"}
                          </span>
                          {l.source && <span className="admin-meta-tag">{l.source}</span>}
                          {l.widget && <span className="admin-meta-tag">widget:{l.widget}</span>}
                          {Number.isFinite(l.latency_ms) && (
                            <span className="admin-meta-tag">{l.latency_ms}ms</span>
                          )}
                        </div>
                        <p className="admin-triage-q">{l.question}</p>
                        {l.feedback?.comment && (
                          <p className={`admin-triage-comment${isUp ? " is-positive" : ""}`}>
                            Comment: “{l.feedback.comment}”
                          </p>
                        )}
                      </div>

                      <div className="admin-triage-actions">
                        <button
                          type="button"
                          className="portal-btn portal-btn-secondary portal-btn-sm"
                          onClick={() => handleCopyCase(l, "feedback")}
                        >
                          {isCopied ? <Check size={14} weight="bold" aria-hidden="true" /> : <Copy size={14} weight="regular" aria-hidden="true" />}
                          <span>{isCopied ? "Copied" : "Copy case"}</span>
                        </button>

                        <button
                          type="button"
                          className="portal-btn portal-btn-ghost portal-btn-sm"
                          onClick={() => toggleExpand(l.id)}
                          aria-expanded={isExpanded}
                        >
                          <CaretRight
                            size={14}
                            weight="bold"
                            aria-hidden="true"
                            className={`admin-chevron${isExpanded ? " is-open" : ""}`}
                          />
                          <span>{isExpanded ? "Hide answer" : "View answer"}</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && <pre className="admin-answer">{l.answer || "–"}</pre>}
                  </li>
                );
              })}
            </ul>
          )
        ) : visibleFallbacks.length === 0 ? (
          <p className="admin-empty">
            {fallbacks.length === 0
              ? "No fallbacks. Every question was handled by the main agent."
              : "No fallback logs match your search."}
          </p>
        ) : (
          <ul className="admin-triage-list">
            {visibleFallbacks.map((l) => {
              const isExpanded = expandedIds.has(l.id);
              const isCopied = copiedId === l.id;
              return (
                <li key={l.id} className="admin-triage-item">
                  <div className="admin-triage-top">
                    <div className="admin-triage-main">
                      <div className="admin-triage-meta-row">
                        <span className="admin-triage-time">{fmtWibTimestamp(l.created_at)}</span>
                        <span className="mentor-status-badge is-soon">
                          {l.fallback_reason || "fallback"}
                        </span>
                        {l.model && <span className="admin-meta-tag">{l.model}</span>}
                        {l.source && <span className="admin-meta-tag">{l.source}</span>}
                      </div>
                      <p className="admin-triage-q">{l.question}</p>
                    </div>

                    <div className="admin-triage-actions">
                      <button
                        type="button"
                        className="portal-btn portal-btn-secondary portal-btn-sm"
                        onClick={() => handleCopyCase(l, "fallback")}
                      >
                        {isCopied ? <Check size={14} weight="bold" aria-hidden="true" /> : <Copy size={14} weight="regular" aria-hidden="true" />}
                        <span>{isCopied ? "Copied" : "Copy case"}</span>
                      </button>

                      <button
                        type="button"
                        className="portal-btn portal-btn-ghost portal-btn-sm"
                        onClick={() => toggleExpand(l.id)}
                        aria-expanded={isExpanded}
                      >
                        <CaretRight
                          size={14}
                          weight="bold"
                          aria-hidden="true"
                          className={`admin-chevron${isExpanded ? " is-open" : ""}`}
                        />
                        <span>{isExpanded ? "Hide answer" : "View answer"}</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && <pre className="admin-answer">{l.answer || "–"}</pre>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
