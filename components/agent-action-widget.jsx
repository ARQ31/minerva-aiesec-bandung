"use client";

import { useState, useRef, useEffect, useId, useCallback } from "react";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { Clock } from "@phosphor-icons/react/dist/ssr/Clock";
import { XCircle } from "@phosphor-icons/react/dist/ssr/XCircle";
import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr/ArrowSquareOut";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { BrandKitCardCarousel } from "./brandkit-slider.jsx";
import { PencilSimple } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import { parseWibDateTime, formatDue } from "../lib/cta/logic";

export function buildEditedCtaDisplay(data, { title, due, description, link, newieIds }) {
  const cleanTitle = String(title || "").trim() || data?.draft?.title || "";
  const cleanDesc = String(description || "").trim();
  const cleanLink = String(link || "").trim();
  const ids = Array.isArray(newieIds) ? newieIds : [];
  const pool = data?.allNewies?.length > 0 ? data.allNewies : data?.recipients || [];
  const nextRecipients = pool.filter((n) => ids.includes(n.id));
  const dueIso = parseWibDateTime(due);
  const dueFormatted = dueIso
    ? formatDue(dueIso)
    : data?.details?.find((d) => d?.label === "Deadline (WIB)" || d?.label === "Tenggat WIB")?.value || due || "-";

  return {
    title: cleanTitle ? `Create CTA: ${cleanTitle}` : data?.title,
    summary: cleanTitle
      ? `Assigning "${cleanTitle}" to ${nextRecipients.length} members via Gmail.`
      : data?.summary,
    details: [
      { label: "Deadline (WIB)", value: dueFormatted },
      ...(cleanDesc ? [{ label: "Instructions", value: cleanDesc }] : []),
      ...(cleanLink ? [{ label: "Reference Link", value: cleanLink }] : []),
    ],
    recipients: nextRecipients,
    draft: {
      ...(data?.draft || {}),
      title: cleanTitle,
      due: due || "",
      description: cleanDesc,
      link: cleanLink,
      newieIds: ids,
      channel: "gmail",
    },
  };
}

export function buildEditedRawMaterialDisplay(data, { title, responsibleName, uploadDate, campaign, slides, caption }) {
  const cleanTitle = String(title || "").trim() || data?.draft?.title || "";
  const cleanResp = String(responsibleName || "").trim() || data?.draft?.responsibleName || "-";
  const cleanDate = String(uploadDate || "").trim() || "-";
  const cleanCamp = String(campaign || "").trim() || data?.draft?.campaign || "No campaign needed";
  const cleanCaption = String(caption ?? "").trim();
  const nextSlides = Array.isArray(slides) ? slides : data?.draft?.slides || [];
  const baseDraft = data?.draft || {};

  return {
    title: cleanTitle ? `Create Raw Material: ${cleanTitle}` : data?.title,
    summary: `Preparing Google Docs Raw Material (${baseDraft.type || "Feeds"}, ${nextSlides.length} slides). Editor access is granted to ${baseDraft.email || "-"} with Commenter link for the team.`,
    details: [
      { label: "Format", value: `${baseDraft.type || "Feeds"} · ${String(baseDraft.channel || "").trim() || "-"} · ${baseDraft.ratio || "4:5"}` },
      { label: "Campaign", value: cleanCamp },
      { label: "Upload Schedule", value: cleanDate },
      { label: "Responsible", value: `${cleanResp} (${baseDraft.email || "-"})` },
      { label: "Slide Count", value: `${nextSlides.length} slides` },
    ],
    draft: {
      ...baseDraft,
      title: cleanTitle,
      responsibleName: cleanResp,
      uploadDate: cleanDate,
      campaign: cleanCamp,
      slides: nextSlides,
      caption: cleanCaption,
    },
  };
}

const CHANNEL_OPTIONS = [
  { key: "both", label: "TG + Gmail" },
  { key: "gmail", label: "Gmail only" },
  { key: "telegram", label: "Telegram only" },
];

const RECIPIENT_PREVIEW_LIMIT = 6;

function getWidgetActionStatus(item) {
  if (!item || item.type !== "AGENT_ACTION_WIDGET") return null;
  return item.data?.status || item.params?.status || "pending";
}

export function WidgetDeckSlider({ items, renderItem }) {
  const deckId = useId();
  const list = Array.isArray(items) ? items.filter((w) => w && w.type) : [];
  const total = list.length;

  const [activeIdx, setActiveIdx] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const trackRef = useRef(null);
  const prevBtnRef = useRef(null);
  const nextBtnRef = useRef(null);
  const slideRefs = useRef([]);
  const pendingTargetRef = useRef(null);
  const settledIdxRef = useRef(0);
  const rafRef = useRef(0);
  const settleTimerRef = useRef(null);
  const userInitiatedRef = useRef(false);

  const safeActiveIdx = total > 0 ? Math.min(activeIdx, total - 1) : 0;

  const computeNearestSlide = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 0;
    const trackRect = track.getBoundingClientRect();
    const trackCenter = trackRect.left + trackRect.width / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < total; i++) {
      const el = slideRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.left + rect.width / 2 - trackCenter);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [total]);

  const goToIndex = useCallback(
    (targetIdx, { fromControl = null } = {}) => {
      if (total <= 1) return;
      const clamped = Math.max(0, Math.min(total - 1, targetIdx));
      userInitiatedRef.current = true;
      pendingTargetRef.current = clamped;
      setActiveIdx(clamped);

      if (fromControl === "prev" && clamped === 0) {
        requestAnimationFrame(() => nextBtnRef.current?.focus());
      } else if (fromControl === "next" && clamped === total - 1) {
        requestAnimationFrame(() => prevBtnRef.current?.focus());
      }

      const track = trackRef.current;
      const slide = slideRefs.current[clamped];
      if (track && slide) {
        const trackRect = track.getBoundingClientRect();
        const slideRect = slide.getBoundingClientRect();
        const left = track.scrollLeft + (slideRect.left - trackRect.left);
        const reduceMotion =
          typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        track.scrollTo({ left, behavior: reduceMotion ? "auto" : "smooth" });
      }
    },
    [total]
  );

  useEffect(() => {
    setActiveIdx((prev) => (total > 0 ? Math.min(prev, total - 1) : 0));
  }, [total]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || total <= 1) return undefined;

    const supportsScrollEnd = typeof window !== "undefined" && "onscrollend" in window;

    const finalizeSettle = () => {
      const nearest = computeNearestSlide();
      pendingTargetRef.current = null;
      if (nearest !== settledIdxRef.current) {
        settledIdxRef.current = nearest;
        setActiveIdx((prev) => (prev === nearest ? prev : nearest));
        if (userInitiatedRef.current) {
          setAnnouncement(`Card ${nearest + 1} of ${total}`);
        }
      }
    };

    const onScroll = () => {
      userInitiatedRef.current = true;
      if (pendingTargetRef.current === null && !rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          const nearest = computeNearestSlide();
          setActiveIdx((prev) => (prev === nearest ? prev : nearest));
        });
      }
      if (!supportsScrollEnd) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(finalizeSettle, 120);
      }
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    if (supportsScrollEnd) {
      track.addEventListener("scrollend", finalizeSettle);
    }

    return () => {
      track.removeEventListener("scroll", onScroll);
      if (supportsScrollEnd) {
        track.removeEventListener("scrollend", finalizeSettle);
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      clearTimeout(settleTimerRef.current);
    };
  }, [total, computeNearestSlide]);

  if (total === 0) return null;

  if (total === 1) {
    return renderItem(list[0], 0, {
      inDeck: false,
      total: 1,
      index: 0,
      hasNextPending: false,
      goToNextPending: null,
    });
  }

  const actionItems = list.filter((it) => it.type === "AGENT_ACTION_WIDGET");
  const pendingCount = actionItems.filter((it) => getWidgetActionStatus(it) === "pending").length;
  const processedCount = actionItems.length - pendingCount;

  const findNextPendingFrom = (idx) => {
    for (let i = idx + 1; i < total; i++) {
      if (getWidgetActionStatus(list[i]) === "pending") return i;
    }
    for (let i = 0; i < idx; i++) {
      if (getWidgetActionStatus(list[i]) === "pending") return i;
    }
    return -1;
  };

  const baseIdx = pendingTargetRef.current ?? safeActiveIdx;

  return (
    <section
      className="widget-deck-shell"
      aria-roledescription="carousel"
      aria-label={`List of ${total} interactive cards`}
    >
      <div className="widget-deck-rail">
        <div className="widget-deck-meta">
          <span className="widget-deck-counter">
            {safeActiveIdx + 1} / {total}
          </span>
          {actionItems.length > 0 && (
            <span className={`widget-deck-progress${pendingCount === 0 ? " is-complete" : ""}`}>
              {pendingCount === 0
                ? `${actionItems.length} cards done`
                : processedCount > 0
                  ? `${processedCount} processed · ${pendingCount} pending`
                  : `${pendingCount} need confirmation`}
            </span>
          )}
        </div>

        <div className="widget-deck-controls">
          <button
            ref={prevBtnRef}
            type="button"
            className="widget-deck-nav-btn"
            aria-label="Previous card"
            disabled={safeActiveIdx === 0}
            onClick={() => goToIndex(baseIdx - 1, { fromControl: "prev" })}
          >
            <CaretLeft size={15} weight="bold" />
          </button>
          <button
            ref={nextBtnRef}
            type="button"
            className="widget-deck-nav-btn"
            aria-label="Next card"
            disabled={safeActiveIdx === total - 1}
            onClick={() => goToIndex(baseIdx + 1, { fromControl: "next" })}
          >
            <CaretRight size={15} weight="bold" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="widget-deck-track"
        tabIndex={0}
        role="group"
        aria-label="Swipe to view all cards"
      >
        {list.map((item, idx) => {
          const nextPendingIdx = findNextPendingFrom(idx);
          return (
            <div
              key={`${deckId}-slide-${idx}`}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              className="widget-deck-slide"
              role="group"
              aria-roledescription="slide"
              aria-label={`${idx + 1} of ${total}`}
            >
              {renderItem(item, idx, {
                inDeck: true,
                total,
                index: idx,
                hasNextPending: nextPendingIdx !== -1,
                goToNextPending: nextPendingIdx !== -1 ? () => goToIndex(nextPendingIdx) : null,
              })}
            </div>
          );
        })}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      <nav className="widget-deck-markers" aria-label="Select card">
        {list.map((item, idx) => {
          const isActive = idx === safeActiveIdx;
          const actStatus = getWidgetActionStatus(item);
          const itemTitle = item.data?.title || item.params?.title || `Card ${idx + 1}`;
          return (
            <button
              key={`${deckId}-marker-${idx}`}
              type="button"
              className={`widget-deck-marker${isActive ? " is-active" : ""}${actStatus ? ` is-${actStatus}` : ""}`}
              aria-label={`Open card ${idx + 1}: ${itemTitle}`}
              aria-current={isActive ? "true" : undefined}
              onClick={() => goToIndex(idx)}
            />
          );
        })}
      </nav>
    </section>
  );
}

export function AgentActionWidget({ data, onStateChange, deckNav = null }) {
  const initialStatus = data?.status || "pending";
  const isExpiredOnLoad = initialStatus === "pending" && !data?.token;

  const [status, setStatus] = useState(isExpiredOnLoad ? "expired" : initialStatus);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState(data?.errorText || null);
  const [channel, setChannel] = useState(
    data?.actionType === "create_cta" ? "gmail" : data?.channel || "both"
  );
  const [resultText, setResultText] = useState(data?.resultText || null);
  const [resultLinkHref, setResultLinkHref] = useState(data?.linkHref || null);
  const [resultLinkLabel, setResultLinkLabel] = useState(data?.linkLabel || null);
  const [undoToken, setUndoToken] = useState(data?.undoToken || null);
  const [undoLabel, setUndoLabel] = useState(data?.undoLabel || null);
  const [showAllRecipients, setShowAllRecipients] = useState(false);

  // Inline quick-edit state for create_cta & create_raw_material
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(data?.draft?.title || "");
  const [editDue, setEditDue] = useState(data?.draft?.due || "");
  const [editDesc, setEditDesc] = useState(data?.draft?.description || "");
  const [editLink, setEditLink] = useState(data?.draft?.link || "");
  const [editNewieIds, setEditNewieIds] = useState(() => data?.draft?.newieIds || []);
  const [editResponsible, setEditResponsible] = useState(data?.draft?.responsibleName || "");
  const [editUploadDate, setEditUploadDate] = useState(data?.draft?.uploadDate || "");
  const [editCampaign, setEditCampaign] = useState(data?.draft?.campaign || "No campaign needed");
  const [editSlides, setEditSlides] = useState(() => data?.draft?.slides || []);
  const [editCaption, setEditCaption] = useState(data?.draft?.caption || "");
  const [recipientQuery, setRecipientQuery] = useState("");

  useEffect(() => {
    if (status !== "pending" || !data?.expiresAt) return undefined;
    const ms = Date.parse(data.expiresAt) - Date.now();
    if (!Number.isFinite(ms)) return undefined;
    if (ms <= 0) {
      setStatus("expired");
      setEditing(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      setStatus("expired");
      setEditing(false);
    }, Math.min(ms, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [status, data?.expiresAt]);

  if (!data) return null;

  const isEditableCta = data.actionType === "create_cta" && Boolean(data.draft);
  const isEditableRawMaterial = data.actionType === "create_raw_material" && Boolean(data.draft);
  const origIds = data.draft?.newieIds || [];
  const hasCtaChanges =
    isEditableCta &&
    (editTitle !== (data.draft.title || "") ||
      editDue !== (data.draft.due || "") ||
      editDesc !== (data.draft.description || "") ||
      editLink !== (data.draft.link || "") ||
      editNewieIds.length !== origIds.length ||
      editNewieIds.some((id, idx) => id !== origIds[idx]));

  const origSlides = data.draft?.slides || [];
  const hasRawMaterialChanges =
    isEditableRawMaterial &&
    (editTitle !== (data.draft.title || "") ||
      editResponsible !== (data.draft.responsibleName || "") ||
      editUploadDate !== (data.draft.uploadDate || "") ||
      editCampaign !== (data.draft.campaign || "No campaign needed") ||
      editCaption !== (data.draft.caption || "") ||
      editSlides.length !== origSlides.length ||
      editSlides.some(
        (s, i) => s.copywriting !== origSlides[i]?.copywriting || (s.notes || "") !== (origSlides[i]?.notes || "")
      ));
  const hasDraftChanges = hasCtaChanges || hasRawMaterialChanges;

  const display = hasCtaChanges
    ? buildEditedCtaDisplay(data, {
        title: editTitle,
        due: editDue,
        description: editDesc,
        link: editLink,
        newieIds: editNewieIds,
      })
    : hasRawMaterialChanges
      ? buildEditedRawMaterialDisplay(data, {
          title: editTitle,
          responsibleName: editResponsible,
          uploadDate: editUploadDate,
          campaign: editCampaign,
          slides: editSlides,
          caption: editCaption,
        })
      : data;

  const recipients = display.recipients || [];
  const totalRecipients = recipients.length;
  const tgLinkedCount = recipients.filter((r) => r.telegramLinked).length;
  const emailOnlyCount = totalRecipients - tgLinkedCount;
  const hasRecipientOverflow = totalRecipients > RECIPIENT_PREVIEW_LIMIT;
  const visibleRecipients =
    hasRecipientOverflow && !showAllRecipients
      ? recipients.slice(0, RECIPIENT_PREVIEW_LIMIT)
      : recipients;

  const newiePool = data.allNewies?.length > 0 ? data.allNewies : data.recipients || [];
  const filteredPool = recipientQuery.trim()
    ? newiePool.filter((n) => n.name.toLowerCase().includes(recipientQuery.trim().toLowerCase()))
    : newiePool;

  const visibleDetails = (display.details || []).filter(
    (d) =>
      !(
        totalRecipients > 0 &&
        ["penerima terbuka", "open recipients"].includes(String(d?.label || "").trim().toLowerCase())
      )
  );
  const recipientNamesText = visibleRecipients.map((r) => r.name).join(", ");
  const telegramStatusText =
    totalRecipients === 1
      ? tgLinkedCount === 1
        ? "Telegram account linked"
        : "Telegram account not linked"
      : tgLinkedCount === totalRecipients
        ? `All linked on Telegram (${totalRecipients}/${totalRecipients})`
        : tgLinkedCount === 0
          ? `No one linked on Telegram (0/${totalRecipients})`
          : `${tgLinkedCount} linked, ${emailOnlyCount} not linked on Telegram`;

  const toggleRecipient = (id) => {
    setEditNewieIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllRecipients = () => {
    setEditNewieIds(newiePool.map((n) => n.id).filter(Boolean));
  };

  const clearAllRecipients = () => {
    setEditNewieIds([]);
  };

  const commitState = (nextPartial) => {
    onStateChange?.({
      ...data,
      channel,
      ...nextPartial,
    });
  };

  const handleConfirm = async () => {
    if (!data.token || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const payload = {
        token: data.token,
        ...(data.allowChannelSelect && data.actionType !== "create_cta" && data.actionType !== "create_raw_material" ? { channel } : {}),
        ...(data.actionType === "create_cta" && (editing || hasCtaChanges)
          ? {
            overrides: {
              title: editTitle,
              due: editDue,
              description: editDesc,
              link: editLink,
              newieIds: editNewieIds,
              channel: "gmail",
            },
          }
          : {}),
        ...(data.actionType === "create_raw_material" && (editing || hasRawMaterialChanges)
          ? {
            overrides: {
              title: editTitle,
              responsibleName: editResponsible,
              uploadDate: editUploadDate,
              campaign: editCampaign,
              slides: editSlides,
              caption: editCaption,
            },
          }
          : {}),
      };
      const res = await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || "Failed to run action. Please try again.");
        return;
      }
      setStatus("executed");
      setEditing(false);
      setResultText(json.message);
      setResultLinkHref(json.linkHref || data.linkHref || null);
      setResultLinkLabel(json.linkLabel || data.linkLabel || null);
      setUndoToken(json.undoToken || null);
      setUndoLabel(json.undoLabel || null);
      commitState({
        ...(hasDraftChanges ? display : {}),
        status: "executed",
        resultText: json.message,
        linkHref: json.linkHref || data.linkHref,
        linkLabel: json.linkLabel || data.linkLabel,
        undoToken: json.undoToken || null,
        undoLabel: json.undoLabel || null,
        token: null,
      });
    } catch {
      setErrorMsg("Connection failed while running action.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = () => {
    if (busy) return;
    setStatus("cancelled");
    setErrorMsg(null);
    commitState({ status: "cancelled", token: null, undoToken: null });
  };

  const handleUndo = async () => {
    if (!undoToken || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: undoToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || "Failed to undo action.");
        return;
      }
      setStatus("reverted");
      setResultText(json.message);
      setUndoToken(null);
      setUndoLabel(null);
      commitState({
        status: "reverted",
        resultText: json.message,
        token: null,
        undoToken: null,
      });
    } catch {
      setErrorMsg("Connection failed while undoing action.");
    } finally {
      setBusy(false);
    }
  };

  const card = (
    <div className={`gen-widget-card agent-action-widget is-${status}`}>
      <div className="gen-widget-header agent-action-header">
        <div className="gen-widget-title-group">
          <h4 className="gen-widget-title agent-action-title">
            {editing ? `Edit: ${editTitle || display.title}` : display.title}
          </h4>
          {display.summary && <p className="gen-widget-subtitle agent-action-summary">{display.summary}</p>}
        </div>

        {status === "pending" && data.editable && (data.actionType === "create_cta" || data.actionType === "create_raw_material") && (
          <button
            type="button"
            className="draft-copy agent-action-edit-toggle"
            onClick={() => setEditing((v) => !v)}
          >
            <PencilSimple size={14} weight="regular" /> {editing ? "Close edit" : "Edit details"}
          </button>
        )}
      </div>

      {(visibleDetails.length > 0 || totalRecipients > 0) && !editing && (
        <dl className="agent-action-details">
          {totalRecipients > 0 && (
            <div className="agent-action-detail-row">
              <dt>Members</dt>
              <dd className={`agent-action-probies-text${showAllRecipients ? " is-expanded" : ""}`}>
                <span>{recipientNamesText}</span>
                {hasRecipientOverflow && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="agent-action-inline-toggle"
                      onClick={() => setShowAllRecipients((v) => !v)}
                      aria-expanded={showAllRecipients}
                    >
                      {showAllRecipients
                        ? "Collapse"
                        : `+${totalRecipients - RECIPIENT_PREVIEW_LIMIT} more`}
                    </button>
                  </>
                )}
              </dd>
            </div>
          )}
          {visibleDetails.map((d, i) => (
            <div key={i} className="agent-action-detail-row">
              <dt>{d.label}</dt>
              <dd>{d.value}</dd>
            </div>
          ))}
          {data.actionType === "create_raw_material" && display.draft?.slides?.length > 0 && (
            <div className="agent-action-detail-row">
              <dt>Content</dt>
              <dd>
                {display.draft.slides.map((s) => (
                  <div key={s.slideNumber} style={{ marginBottom: 6 }}>
                    <strong>Slide {s.slideNumber}:</strong> {s.copywriting}
                    {s.notes ? <span className="is-muted-note"> (Notes: {s.notes})</span> : null}
                  </div>
                ))}
                {display.draft.caption ? (
                  <div style={{ marginTop: 6 }}>
                    <strong>Caption:</strong> {display.draft.caption}
                  </div>
                ) : null}
              </dd>
            </div>
          )}
          {totalRecipients > 0 && data.actionType !== "create_cta" && (
            <div className="agent-action-detail-row">
              <dt>Telegram Status</dt>
              <dd className={tgLinkedCount === 0 ? "is-muted-note" : undefined}>{telegramStatusText}</dd>
            </div>
          )}
        </dl>
      )}

      {status === "pending" && editing && data.actionType === "create_cta" && (
        <div className="agent-action-edit-box">
          <label className="agent-action-field">
            <span>CTA Title</span>
            <input
              type="text"
              maxLength={120}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
          </label>
          <label className="agent-action-field">
            <span>Deadline (WIB)</span>
            <input
              type="datetime-local"
              value={editDue}
              onChange={(e) => setEditDue(e.target.value)}
            />
          </label>
          <label className="agent-action-field">
            <span>Instructions (optional)</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
            />
          </label>
          <label className="agent-action-field">
            <span>Reference link (optional, https://)</span>
            <input
              type="url"
              maxLength={300}
              value={editLink}
              onChange={(e) => setEditLink(e.target.value)}
              placeholder="https://..."
            />
          </label>
          {newiePool.length > 0 && (
            <div className="agent-action-field">
              <div className="agent-action-picker-head">
                <span>Select members ({editNewieIds.length}/{newiePool.length})</span>
                {newiePool.length > 3 && (
                  <div className="agent-action-picker-actions">
                    <button type="button" className="agent-action-text-btn" onClick={selectAllRecipients}>
                      Select all
                    </button>
                    <button type="button" className="agent-action-text-btn" onClick={clearAllRecipients}>
                      Clear
                    </button>
                  </div>
                )}
              </div>
              {newiePool.length > 6 && (
                <div className="agent-action-search-wrap">
                  <MagnifyingGlass size={14} weight="regular" className="agent-action-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    value={recipientQuery}
                    onChange={(e) => setRecipientQuery(e.target.value)}
                    placeholder="Search members by name..."
                    aria-label="Search members by name"
                  />
                </div>
              )}
              <div className="agent-action-chips is-editable">
                {filteredPool.length === 0 ? (
                  <span className="agent-action-empty-note">No matching members found.</span>
                ) : (
                  filteredPool.map((n) => {
                    const picked = editNewieIds.includes(n.id);
                    return (
                      <button
                        key={n.id}
                        type="button"
                        className={`agent-action-chip-btn${picked ? " is-picked" : ""}`}
                        onClick={() => toggleRecipient(n.id)}
                        aria-pressed={picked}
                      >
                        {n.name}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {status === "pending" && editing && data.actionType === "create_raw_material" && (
        <div className="agent-action-edit-box">
          <label className="agent-action-field">
            <span>Content Title</span>
            <input type="text" maxLength={120} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </label>
          <label className="agent-action-field">
            <span>Responsible Name</span>
            <input type="text" maxLength={80} value={editResponsible} onChange={(e) => setEditResponsible(e.target.value)} />
          </label>
          <label className="agent-action-field">
            <span>Upload Date &amp; Time (WIB)</span>
            <input type="text" maxLength={60} value={editUploadDate} onChange={(e) => setEditUploadDate(e.target.value)} />
          </label>
          <label className="agent-action-field">
            <span>Campaign</span>
            <input type="text" maxLength={60} value={editCampaign} onChange={(e) => setEditCampaign(e.target.value)} />
          </label>
          {editSlides.map((s, idx) => (
            <div key={idx} className="agent-action-field">
              <span>Slide {idx + 1}: Copywriting &amp; Notes</span>
              <textarea
                rows={2}
                maxLength={1500}
                value={s.copywriting || ""}
                onChange={(e) =>
                  setEditSlides((prev) => prev.map((it, i) => (i === idx ? { ...it, copywriting: e.target.value } : it)))
                }
              />
              <input
                type="text"
                maxLength={600}
                placeholder="Designer notes (optional)"
                value={s.notes || ""}
                onChange={(e) =>
                  setEditSlides((prev) => prev.map((it, i) => (i === idx ? { ...it, notes: e.target.value } : it)))
                }
              />
            </div>
          ))}
          <label className="agent-action-field">
            <span>Caption &amp; Hashtags</span>
            <textarea rows={3} maxLength={2200} value={editCaption} onChange={(e) => setEditCaption(e.target.value)} />
          </label>
        </div>
      )}

      {status === "pending" && data.allowChannelSelect && data.actionType !== "create_cta" && data.actionType !== "create_raw_material" && (
        <div className="agent-action-channels">
          <span className="mono-sublabel">Notification channel</span>
          <div className="gen-segmented-nav" role="group" aria-label="Select notification channel">
            {CHANNEL_OPTIONS.map((ch) => (
              <button
                key={ch.key}
                type="button"
                className={`gen-segmented-btn${channel === ch.key ? " active" : ""}`}
                onClick={() => setChannel(ch.key)}
                disabled={busy}
              >
                {ch.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="agent-action-banner is-error" role="alert">
          {errorMsg}
        </p>
      )}

      {status === "pending" && (
        <div className="agent-action-footer">
          <button
            type="button"
            className="portal-btn portal-btn-ghost agent-action-cancel-btn"
            onClick={handleCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="agent-action-confirm-btn group"
            onClick={handleConfirm}
            disabled={busy}
          >
            <span>{busy ? "Running..." : data.confirmLabel || "Confirm & Run"}</span>
            <ArrowRight size={15} weight="bold" className="agent-action-btn-arrow" aria-hidden="true" />
          </button>
        </div>
      )}

      {status === "executed" && (
        <div className="agent-action-banner is-success" role="status">
          <div className="agent-action-banner-main">
            <CheckCircle size={15} weight="fill" />
            <span>{resultText || "Action completed successfully."}</span>
          </div>
          <div className="agent-action-banner-links">
            {deckNav?.hasNextPending && deckNav?.goToNextPending && (
              <button
                type="button"
                className="draft-copy is-primary-chip"
                onClick={deckNav.goToNextPending}
              >
                Next card <CaretRight size={14} weight="bold" />
              </button>
            )}
            {undoToken && undoLabel && (
              <button
                type="button"
                className="draft-copy"
                onClick={handleUndo}
                disabled={busy}
              >
                <ArrowCounterClockwise size={14} weight="bold" /> {busy ? "Reverting..." : undoLabel}
              </button>
            )}
            {resultLinkHref && (
              <a
                className="agent-action-link"
                href={resultLinkHref}
                target={resultLinkHref.startsWith("https://") ? "_blank" : undefined}
                rel={resultLinkHref.startsWith("https://") ? "noopener noreferrer" : undefined}
              >
                <span>{resultLinkLabel || "Open workspace"}</span>
                <ArrowSquareOut size={14} weight="bold" />
              </a>
            )}
          </div>
        </div>
      )}

      {status === "reverted" && (
        <div className="agent-action-banner is-muted" role="status">
          <div className="agent-action-banner-main">
            <ArrowCounterClockwise size={14} weight="bold" />
            <span>{resultText || "Status reverted to its previous state."}</span>
          </div>
        </div>
      )}

      {status === "cancelled" && (
        <div className="agent-action-banner is-muted" role="status">
          <div className="agent-action-banner-main">
            <XCircle size={15} weight="fill" />
            <span>Action cancelled by user. No changes were made.</span>
          </div>
        </div>
      )}

      {status === "expired" && (
        <div className="agent-action-banner is-muted" role="status">
          <div className="agent-action-banner-main">
            <Clock size={14} weight="regular" />
            <span>Confirmation session expired. Ask Minerva to prepare it again if still needed.</span>
          </div>
        </div>
      )}
    </div>
  );

  return card;
}

export function MyCtaWidget({ data, onAsk }) {
  if (!data) return null;
  const items = data.items || [];
  const counts = data.counts || { open: 0, overdue: 0, done: 0, total: items.length };

  const renderCtaContent = (item) => (
    <>
      <div className="my-cta-item-head">
        <strong className="my-cta-item-title">{item.title}</strong>
        <span className={`mentor-status-badge is-${item.dueTone}`}>{item.dueLabel}</span>
      </div>
      <p className="my-cta-item-due">
        <Clock size={14} weight="regular" aria-hidden="true" /> Deadline: {item.dueFormatted}
      </p>
      {item.status === "open" && onAsk && (
        <div className="my-cta-item-actions">
          <button
            type="button"
            className="draft-copy"
            onClick={() =>
              onAsk(
                `Help me complete CTA "${item.title}": share the relevant brand guidelines and practical steps.`
              )
            }
          >
            Help me do it
          </button>
          <button
            type="button"
            className="draft-copy is-primary-chip"
            onClick={() => onAsk(`Please mark CTA "${item.title}" as done`)}
          >
            Mark as done
          </button>
        </div>
      )}
    </>
  );

  return (
    <div className="gen-widget-card my-cta-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <h4 className="gen-widget-title">
            {counts.total === 0
              ? "Your CTA List: No tasks yet"
              : counts.open === 0
                ? "Your CTA List: All completed"
                : `Your CTA List · ${counts.open} remaining`}
          </h4>
          <p className="gen-widget-subtitle">
            {counts.done}/{counts.total} done ·{" "}
            {data.telegramLinked ? (
              "Telegram reminders active"
            ) : (
              <a href="/cta" className="agent-action-inline-link">
                Connect Telegram in /cta
              </a>
            )}
          </p>
        </div>
        <a className="draft-copy" href="/cta">
          Open /cta <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
        </a>
      </div>

      {items.length === 0 ? (
        <p className="gen-widget-subtitle">Your mentor has not assigned any CTAs yet.</p>
      ) : items.length > 2 ? (
        <BrandKitCardCarousel
          items={items}
          itemKey={(item) => item.id}
          className="chat-card-carousel chat-cta-carousel"
          initialVisibleCount={2}
          ariaLabel="Assigned CTA tasks"
          prevLabel="Previous CTA task"
          nextLabel="Next CTA task"
          renderItem={(item) => (
            <div className={`my-cta-item is-${item.dueTone}${item.status === "done" ? " is-done" : ""}`}>
              {renderCtaContent(item)}
            </div>
          )}
        />
      ) : (
        <ul className="my-cta-list">
          {items.map((item) => (
            <li key={item.id} className={`my-cta-item is-${item.dueTone}${item.status === "done" ? " is-done" : ""}`}>
              {renderCtaContent(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
