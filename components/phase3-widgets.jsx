"use client";

// Design review and content draft widgets.
import { useState, useRef, useEffect } from "react";
import { Check, X, Question, Minus, Copy, Scan, PencilSimple, ClipboardText } from "@phosphor-icons/react";

const STATUS_META = {
  pass: { label: "Pass", icon: Check, cls: "dr-pass" },
  fail: { label: "Needs fix", icon: X, cls: "dr-fail" },
  unclear: { label: "Unclear", icon: Question, cls: "dr-unclear" },
  not_applicable: { label: "Not applicable", icon: Minus, cls: "dr-na" },
};

export function DesignReviewWidget({ data }) {
  if (!data) return null;
  const checks = data.checks || [];
  const fails = checks.filter((c) => c.status === "fail").length;
  const passes = checks.filter((c) => c.status === "pass").length;
  return (
    <div className="gen-widget-card dr-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <Scan size={13} weight="bold" /> Design review
          </span>
          <h4 className="gen-widget-title">
            {fails === 0 ? "Ready for PIC review" : `${fails} issue${fails > 1 ? "s" : ""} to fix`}
          </h4>
          {data.summary && <p className="gen-widget-subtitle">{data.summary}</p>}
        </div>
        <span className="dr-score">
          {passes}/{checks.filter((c) => c.status !== "not_applicable").length || checks.length} passed
        </span>
      </div>

      <ul className="dr-checks">
        {checks.map((c) => {
          const meta = STATUS_META[c.status] || STATUS_META.unclear;
          const Icon = meta.icon;
          return (
            <li key={c.id} className={`dr-check ${meta.cls}`}>
              <span className="dr-icon" aria-label={meta.label}>
                <Icon size={13} weight="bold" />
              </span>
              <span className="dr-text">
                <span className="dr-label">{c.label}</span>
                {c.note && <span className="dr-note">{c.note}</span>}
              </span>
            </li>
          );
        })}
      </ul>

      {data.colors?.length > 0 && (
        <div className="dr-section">
          <span className="mono-sublabel">Detected colors</span>
          <div className="dr-colors">
            {data.colors.map((c) => (
              <span key={c.hex} className={`dr-color ${c.onBrand ? "" : "dr-color-off"}`} title={c.onBrand ? `Close to ${c.nearest}` : `Off-palette (nearest: ${c.nearest})`}>
                <span className="dr-swatch" style={{ background: c.hex }} />
                {c.hex} · {Math.round(c.share * 100)}%{c.onBrand ? "" : " · off-palette"}
              </span>
            ))}
          </div>
          <p className="dr-hint">Photo colors may fall outside the palette; check graphic elements, typography, and backgrounds.</p>
        </div>
      )}

      {data.textIssues?.length > 0 && (
        <div className="dr-section">
          <span className="mono-sublabel">Copy in design</span>
          <ul className="dr-list">
            {data.textIssues.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {data.suggestions?.length > 0 && (
        <div className="dr-section">
          <span className="mono-sublabel">Suggested fixes</span>
          <ol className="dr-list">
            {data.suggestions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function CopyButton({ text, label, copiedLabel = "Copied" }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  return (
    <button
      type="button"
      className="draft-copy"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check size={13} weight="bold" /> : <Copy size={13} weight="regular" />} {copied ? copiedLabel : label}
    </button>
  );
}

export function ContentDraftWidget({ data }) {
  const [showTemplate, setShowTemplate] = useState(false);
  if (!data) return null;
  return (
    <div className="gen-widget-card draft-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <PencilSimple size={13} weight="bold" /> Content draft
          </span>
          <h4 className="gen-widget-title">{data.title}</h4>
          <p className="gen-widget-subtitle">
            {data.channelLabel} · {data.caption.length} characters
          </p>
        </div>
        <span className="draft-lint">
          <ClipboardText size={13} weight="bold" /> Passed brand check
        </span>
      </div>

      <pre className="draft-caption">{data.caption}</pre>

      {data.warnings?.length > 0 && (
        <ul className="draft-warnings">
          {data.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <div className="draft-actions">
        <CopyButton text={data.caption} label="Copy caption" />
        <button type="button" className="draft-copy" onClick={() => setShowTemplate((v) => !v)}>
          {showTemplate ? "Hide approval template" : "Approval template"}
        </button>
      </div>

      {showTemplate && (
        <div className="draft-template">
          <pre>{data.approvalTemplate}</pre>
          <CopyButton text={data.approvalTemplate} label="Copy template" />
        </div>
      )}
    </div>
  );
}
