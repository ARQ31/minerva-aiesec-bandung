"use client";

// Slide-in drawer with the onboarding journey and saved conversations.
import { useEffect } from "react";
import { Plus, Trash, X, ChatCircleText } from "@phosphor-icons/react";
import { groupConversations } from "../lib/conversation-store";
import { JourneySummary } from "./onboarding-widgets";

function relativeTime(ts, now = Date.now()) {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

export default function HistoryDrawer({
  open,
  onClose,
  conversations,
  activeId,
  busy,
  progress,
  onNewChat,
  onOpen,
  onDelete,
  onDeleteAll,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const groups = groupConversations(conversations);

  return (
    <>
      <div className={`history-overlay ${open ? "open" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside
        className={`history-drawer ${open ? "open" : ""}`}
        aria-label="Chat history"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="history-head">
          <h2>History</h2>
          <button type="button" className="history-icon-btn" onClick={onClose} title="Close">
            <X size={16} weight="bold" />
          </button>
        </div>

        <button type="button" className="history-new" onClick={onNewChat} disabled={busy}>
          <Plus size={15} weight="bold" /> New Chat
        </button>

        <section className="history-section">
          <span className="mono-sublabel">Onboarding progress</span>
          <JourneySummary progress={progress} compact />
        </section>

        <section className="history-section history-list-section">
          <span className="mono-sublabel">Conversation history</span>
          {groups.length === 0 && <p className="history-empty">No saved conversations yet.</p>}
          {groups.map((g) => (
            <div key={g.label} className="history-group">
              <span className="history-group-label">{g.label}</span>
              <ul>
                {g.items.map((c) => (
                  <li key={c.id} className={`history-item ${c.id === activeId ? "active" : ""}`}>
                    <button
                      type="button"
                      className="history-item-open"
                      onClick={() => onOpen(c.id)}
                      disabled={busy}
                      title={c.title}
                    >
                      <ChatCircleText size={15} weight="regular" />
                      <span className="history-item-text">
                        <span className="history-item-title">{c.title}</span>
                        <span className="history-item-time">{relativeTime(c.updatedAt)}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="history-icon-btn history-item-delete"
                      onClick={() => onDelete(c.id)}
                      disabled={busy}
                      title="Delete conversation"
                    >
                      <Trash size={14} weight="regular" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <div className="history-foot">
          {conversations.length > 0 && (
            <button type="button" className="history-delete-all" onClick={onDeleteAll} disabled={busy}>
              Clear all history
            </button>
          )}
          <p className="history-note">History is saved in this browser only.</p>
        </div>
      </aside>
    </>
  );
}
