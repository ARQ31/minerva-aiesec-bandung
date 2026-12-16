"use client";

// Approval request to the PIC: editable message, opened in WhatsApp by the
// newie. Nothing is sent by Minerva; WhatsApp sends only after they press Send.
import { useState, useId } from "react";
import { PaperPlaneTilt, ChatCircleDots } from "@phosphor-icons/react";
import { PICS, MAX_WA_TEXT } from "../lib/approval-request";

export function ApprovalSendWidget({ data }) {
  const [text, setText] = useState(data?.message || "");
  const [pic, setPic] = useState(data?.pic || "tl");
  const uid = useId();
  if (!data) return null;

  const picId = `${uid}-pic`;
  const textId = `${uid}-text`;
  const placeholders = (text.match(/\[[^\]]+\]/g) || []).filter((p) => !p.startsWith("[x]"));
  const href = `/api/wa?to=${encodeURIComponent(pic)}&text=${encodeURIComponent(text.slice(0, MAX_WA_TEXT))}`;

  return (
    <div className="gen-widget-card approval-send-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <ChatCircleDots size={13} weight="bold" /> Send to PIC
          </span>
          <h4 className="gen-widget-title">Content Approval Request</h4>
          <p className="gen-widget-subtitle">Review and edit first. The message is only sent after you press Send in WhatsApp.</p>
        </div>
      </div>

      <label className="approval-send-label" htmlFor={picId}>
        Send to
      </label>
      <select id={picId} className="approval-send-select" value={pic} onChange={(e) => setPic(e.target.value)}>
        {Object.entries(PICS).map(([id, p]) => (
          <option key={id} value={id}>
            {p.label}
          </option>
        ))}
      </select>

      <label className="approval-send-label" htmlFor={textId}>
        Message
      </label>
      <textarea
        id={textId}
        className="approval-send-text"
        value={text}
        maxLength={MAX_WA_TEXT}
        onChange={(e) => setText(e.target.value)}
        rows={10}
      />

      {placeholders.length > 0 && (
        <p className="approval-send-warn">Still needs filling: {placeholders.join(", ")}</p>
      )}

      <div className="draft-actions">
        <a
          className={`history-new approval-send-btn ${text.trim() ? "" : "disabled"}`}
          href={text.trim() ? href : undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!text.trim()}
        >
          <PaperPlaneTilt size={14} weight="fill" /> Open WhatsApp
        </a>
      </div>
    </div>
  );
}
