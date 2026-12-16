"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  PaperPlaneTilt,
  Sparkle,
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  ShieldCheck,
  CheckCircle,
  WarningCircle,
  FileText,
  ArrowSquareOut,
  CalendarBlank,
  Eye,
  Image as ImageIcon,
  ImageSquare,
  X as XIcon,
  Palette,
  ClockCounterClockwise,
  Plus,
  CheckSquare,
  Moon,
  Sun,
  SignIn,
  SignOut,
  Users,
  ChartBar,
  ArrowUpRight,
} from "@phosphor-icons/react";
const DesignReviewWidget = dynamic(
  () => import("../components/phase3-widgets.jsx").then((m) => m.DesignReviewWidget),
  { ssr: false }
);
const ContentDraftWidget = dynamic(
  () => import("../components/phase3-widgets.jsx").then((m) => m.ContentDraftWidget),
  { ssr: false }
);
const ApprovalSendWidget = dynamic(
  () => import("../components/phase4-widgets.jsx").then((m) => m.ApprovalSendWidget),
  { ssr: false }
);
const AgentActionWidget = dynamic(
  () => import("../components/agent-action-widget.jsx").then((m) => m.AgentActionWidget),
  { ssr: false }
);
const MyCtaWidget = dynamic(
  () => import("../components/agent-action-widget.jsx").then((m) => m.MyCtaWidget),
  { ssr: false }
);
const WidgetDeckSlider = dynamic(
  () => import("../components/agent-action-widget.jsx").then((m) => m.WidgetDeckSlider),
  { ssr: false }
);
import { stripActionTokens } from "../lib/agent/action-schema";
import { prepareImage } from "../lib/image-prep";
import { STARTER_QUESTIONS } from "../lib/brand-data";
import { LOGO_RULE_GROUPS, LOGO_RULES } from "../lib/logo-rules";
const RuleCard = dynamic(
  () => import("../components/logo-rules").then((m) => m.RuleCard),
  { ssr: false }
);
import { MinervaWordmark } from "../components/minerva-logo.jsx";
import { SupergraphicBackdrop } from "../components/supergraphic-backdrop.jsx";
const HistoryDrawer = dynamic(() => import("../components/history-drawer.jsx"), { ssr: false });
import { QuizWidget, OnboardingJourneyWidget, useProgress } from "../components/onboarding-widgets.jsx";
import { buildWidgetPayload } from "../lib/chat-engine";
import { useTheme } from "../lib/use-theme";
import { useIslandCondense } from "../lib/use-island-condense";
import {
  emptyState,
  loadState,
  saveState,
  upsertConversation,
  deleteConversation,
  setActive,
  newId,
  historyForRequest,
} from "../lib/conversation-store";
import { progressForRequest } from "../lib/progress-store";
import {
  Stepper,
  StepperItem,
  StepperTrigger,
  StepperIndicator,
  StepperSeparator,
} from "../components/ui/stepper";

// Interactive Checklist Component
function InteractiveChecklist({ items, parseInline }) {
  const [checkedMap, setCheckedMap] = useState(() => {
    const initial = {};
    items.forEach((item, idx) => {
      if (item.checked) initial[idx] = true;
    });
    return initial;
  });

  const toggle = (idx) => {
    setCheckedMap((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  };

  const completedCount = items.filter((_, idx) => checkedMap[idx]).length;
  const progressPercent = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;
  const isAllDone = items.length > 0 && completedCount === items.length;

  return (
    <div className="mb-widget-mat is-coral">
      <div className="mb-coral-sticky-note" aria-hidden="true" />
      <div className={`bubble-checklist-card ${isAllDone ? "all-done" : ""}`}>
        <div className="checklist-card-header">
          <div className="checklist-card-meta">
            <span className="checklist-badge">
              <CheckSquare size={14} weight="bold" aria-hidden="true" />
              Interactive checklist
            </span>
            <span className="checklist-counter">
              <strong>{completedCount}</strong> of {items.length} done ({progressPercent}%)
            </span>
          </div>
          <div className="checklist-progress-track">
            <div
              className={`checklist-progress-fill ${isAllDone ? "complete" : ""}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
        <div className="checklist-items">
          {items.map((item, idx) => {
            const isDone = !!checkedMap[idx];
            return (
              <div
                key={idx}
                className={`checklist-item-row ${isDone ? "is-done" : ""}`}
                onClick={() => toggle(idx)}
                role="checkbox"
                aria-checked={isDone}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    toggle(idx);
                  }
                }}
              >
                <div className={`checklist-box ${isDone ? "checked" : ""}`}>
                  {isDone && <Check size={12} weight="bold" aria-hidden="true" />}
                </div>
                <div className="checklist-item-content">
                  {parseInline(item.text)}
                </div>
              </div>
            );
          })}
        </div>
        {isAllDone && (
          <div className="checklist-complete-banner">
            All checklist items are complete.
          </div>
        )}
      </div>
    </div>
  );
}

// Rich Markdown parser with interactive Callout Cards, Interactive Checklists, Color Chips, Tables, and Headings
const STREAM_CURSOR_SENTINEL = "\uE000";

function renderFormattedContent(text, isStreaming = false) {
  if (!text) {
    return isStreaming ? <span className="streaming-cursor" /> : null;
  }

  const lines = text.split("\n");
  if (isStreaming) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const t = lines[i].trim();
      if (!t) continue;
      if (t.startsWith("|") && t.endsWith("|")) {
        const cells = t.split("|").slice(1, -1).map((c) => c.trim());
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        const lastPipe = lines[i].lastIndexOf("|");
        lines[i] =
          lines[i].slice(0, lastPipe) +
          STREAM_CURSOR_SENTINEL +
          lines[i].slice(lastPipe);
      } else {
        lines[i] = lines[i] + STREAM_CURSOR_SENTINEL;
      }
      break;
    }
  }
  const parsedElements = [];

  let inTable = false;
  let tableHeader = [];
  let tableRows = [];

  let inList = false;
  let listType = null; // 'ul' or 'ol'
  let listItems = [];

  let inQuote = false;
  let quoteLines = [];

  let currentSectionContext = "";

  const flushTable = (key) => {
    if (tableHeader.length > 0 || tableRows.length > 0) {
      parsedElements.push(
        <div className="bubble-table-wrapper" key={`tbl-${key}`}>
          <table className="bubble-table">
            <thead>
              <tr>
                {tableHeader.map((h, i) => (
                  <th key={i}>{parseInline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>{parseInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      tableHeader = [];
      tableRows = [];
      inTable = false;
    }
  };

  const flushList = (key) => {
    if (listItems.length > 0) {
      const isChecklist =
        listItems.some((item) => /^\[([ xX])\]/.test(item.trim())) ||
        currentSectionContext.toLowerCase().includes("checklist");

      if (isChecklist) {
        const parsedChecklist = listItems.map((item) => {
          const match = item.trim().match(/^\[([ xX])\]\s*(.*)/);
          if (match) {
            return {
              checked: match[1].toLowerCase() === "x",
              text: match[2],
            };
          }
          return {
            checked: false,
            text: item,
          };
        });

        parsedElements.push(
          <InteractiveChecklist
            key={`checklist-${key}`}
            items={parsedChecklist}
            parseInline={parseInline}
          />
        );
      } else if (listType === "ol") {
        parsedElements.push(
          <ol className="bubble-list bubble-list-ordered" key={`ol-${key}`}>
            {listItems.map((item, ii) => (
              <li key={ii}>{parseInline(item)}</li>
            ))}
          </ol>
        );
      } else {
        parsedElements.push(
          <ul className="bubble-list bubble-list-bullet" key={`ul-${key}`}>
            {listItems.map((item, ii) => (
              <li key={ii}>{parseInline(item)}</li>
            ))}
          </ul>
        );
      }
      listItems = [];
      inList = false;
      listType = null;
      currentSectionContext = "";
    }
  };

  const flushQuote = (key) => {
    if (quoteLines.length > 0) {
      parsedElements.push(
        <div className="bubble-callout-card" key={`quote-${key}`}>
          <div className="callout-header">
            <span className="callout-badge">SAMPLE CAPTION / CONTENT DRAFT</span>
          </div>
          <div className="callout-body">
            {quoteLines.map((ql, qi) => (
              <p key={qi}>{parseInline(ql)}</p>
            ))}
          </div>
        </div>
      );
      quoteLines = [];
      inQuote = false;
    }
  };

  const flushAll = (key) => {
    if (inTable) flushTable(key);
    if (inList) flushList(key);
    if (inQuote) flushQuote(key);
  };

  const parseInline = (str) => {
    if (!str) return null;
    const parts = [];
    const regex = /(\uE000|\*\*.*?\*\*|`.*?`|#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<)]+)/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(str)) !== null) {
      if (match.index > lastIndex) {
        parts.push(str.substring(lastIndex, match.index));
      }
      const token = match[0];
      if (token === STREAM_CURSOR_SENTINEL) {
        parts.push(<span className="streaming-cursor" key={`cursor-${match.index}`} />);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        parts.push(
          <strong key={match.index}>{parseInline(token.slice(2, -2))}</strong>
        );
      } else if (token.startsWith("`") && token.endsWith("`")) {
        const inner = token.slice(1, -1);
        const hexMatch = inner.match(/^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/);
        if (hexMatch) {
          parts.push(
            <span className="color-chip" key={match.index} title={`Color: ${inner}`}>
              <span className="color-chip-swatch" style={{ backgroundColor: inner }} />
              <code>{inner}</code>
            </span>
          );
        } else {
          parts.push(<code key={match.index}>{inner}</code>);
        }
      } else if (token.startsWith("#") && /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(token)) {
        parts.push(
          <span className="color-chip" key={match.index} title={`Color: ${token}`}>
            <span className="color-chip-swatch" style={{ backgroundColor: token }} />
            <code>{token}</code>
          </span>
        );
      } else if (token.startsWith("[") && token.includes("](") && token.endsWith(")")) {
        const linkMatch = token.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/);
        let parsedUrl = null;
        if (linkMatch) {
          try {
            parsedUrl = new URL(linkMatch[2]);
          } catch { }
        }
        if (linkMatch && parsedUrl && parsedUrl.protocol === "https:") {
          const host = parsedUrl.hostname.toLowerCase();
          const trusted = /(^|\.)(aiesec\.(org|or\.id|net)|google\.com)$/i.test(host);
          const label = linkMatch[1];
          const shownLabel =
            trusted || label.toLowerCase().includes(host) ? label : `${label} (${host})`;
          parts.push(
            <a
              key={match.index}
              href={parsedUrl.href}
              title={parsedUrl.href}
              target="_blank"
              rel="noopener noreferrer"
              className="bubble-link"
            >
              <span>{shownLabel}</span>
              <ArrowSquareOut size={12} weight="bold" className="bubble-link-icon" aria-hidden="true" />
            </a>
          );
        } else {
          parts.push(token);
        }
      } else if (token.startsWith("https://")) {
        parts.push(
          <a
            key={match.index}
            href={token}
            target="_blank"
            rel="noopener noreferrer"
            className="bubble-link bubble-link-raw"
          >
            <span>{token}</span>
            <ArrowSquareOut size={12} weight="bold" className="bubble-link-icon" aria-hidden="true" />
          </a>
        );
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < str.length) {
      parts.push(str.substring(lastIndex));
    }
    return parts;
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();

    // Table detection: starts and ends with |
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      if (inList) flushList(index);
      if (inQuote) flushQuote(index);

      const cells = trimmed
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());

      // Check if it's separator line |:---|:---|
      if (cells.every((c) => /^:?-+:?$/.test(c))) {
        return; // ignore markdown separator line
      }

      if (!inTable) {
        inTable = true;
        tableHeader = cells;
      } else {
        tableRows.push(cells);
      }
      return;
    } else {
      if (inTable) {
        flushTable(index);
      }
    }

    // Blockquote detection: starts with > (Callout Card)
    if (trimmed.startsWith(">")) {
      if (inList) flushList(index);
      if (inTable) flushTable(index);

      inQuote = true;
      const quoteText = trimmed.replace(/^>\s*/, "");
      if (quoteText) {
        quoteLines.push(quoteText);
      }
      return;
    } else {
      if (inQuote) {
        flushQuote(index);
      }
    }

    // Empty line separates blocks
    if (!trimmed) {
      flushAll(index);
      return;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      flushAll(index);
      currentSectionContext = trimmed.substring(4);
      parsedElements.push(
        <h4 className="bubble-subheading" key={`h4-${index}`}>
          {parseInline(trimmed.substring(4))}
        </h4>
      );
      return;
    }
    if (trimmed.startsWith("## ")) {
      flushAll(index);
      currentSectionContext = trimmed.substring(3);
      parsedElements.push(
        <h3 className="bubble-heading" key={`h3-${index}`}>
          {parseInline(trimmed.substring(3))}
        </h3>
      );
      return;
    }
    if (trimmed.startsWith("# ")) {
      flushAll(index);
      currentSectionContext = trimmed.substring(2);
      parsedElements.push(
        <h2 className="bubble-mainheading" key={`h2-${index}`}>
          {parseInline(trimmed.substring(2))}
        </h2>
      );
      return;
    }

    const rawTrimmed = trimmed.replace(/\uE000/g, "");

    // Bullet points (including task lists - [ ] / - [x])
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || rawTrimmed === "-" || rawTrimmed === "*") {
      if (inList && listType !== "ul") flushList(index);
      inList = true;
      listType = "ul";
      listItems.push(trimmed.replace(/^[-*]\s?/, ""));
      return;
    }

    // Numbered lists
    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
    if (numMatch) {
      if (inList && listType !== "ol") flushList(index);
      inList = true;
      listType = "ol";
      listItems.push(numMatch[2]);
      return;
    }

    // If it's a normal paragraph line, flush list and output paragraph
    if (inList) flushList(index);

    // Lead-in line that ends with colon (e.g. "**Checklist sebelum submit:**")
    if (rawTrimmed.endsWith(":") || rawTrimmed.toLowerCase().includes("checklist")) {
      currentSectionContext = rawTrimmed;
    } else {
      currentSectionContext = "";
    }

    parsedElements.push(
      <p key={`p-${index}`}>{parseInline(trimmed)}</p>
    );
  });

  flushAll("end");

  return parsedElements;
}

function useTimedState(initial = null, delayMs = 2000) {
  const [value, setValue] = useState(initial);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const trigger = (nextValue) => {
    setValue(nextValue);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setValue(initial), delayMs);
  };

  return [value, trigger];
}

// -------------------------------------------------------------------
// GENERATIVE ACTIONABLE UI: 4 Modular Interactive Widget Cards
// -------------------------------------------------------------------

// A. COLOR_SWATCH_WIDGET: Interactive Color Palette & Contrast Simulator
function ColorSwatchWidget({ data }) {
  const colors = data?.colors || [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [contrastMode, setContrastMode] = useState("white"); // 'white' | 'black'
  const [copiedHex, triggerCopy] = useTimedState(null, 2000);

  const activeColor = colors[selectedIdx] || colors[0] || {
    name: "AIESEC Blue",
    hex: "#037EF3",
    rgb: "3, 126, 243",
    tag: "Primary",
    recommendedText: "white",
    contrastRating: { white: "4.0:1 (AA Large)", black: "5.3:1 (AA Pass)", best: "white" },
    contrastNotes: "Best with White Text.",
  };

  const handleCopy = (hex, e) => {
    e?.stopPropagation?.();
    navigator.clipboard.writeText(hex);
    triggerCopy(hex);
  };

  const isRecommended = activeColor.recommendedText === contrastMode;
  const ratingText =
    contrastMode === "white"
      ? activeColor.contrastRating?.white || "4.0:1 (AA Large)"
      : activeColor.contrastRating?.black || "5.3:1 (AA Pass)";
  const isAAA = ratingText.includes("AAA");
  const isAA = ratingText.includes("AA Pass") || ratingText.includes("AA Large");

  return (
    <div className="gen-widget-card color-swatch-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <Palette size={13} weight="bold" aria-hidden="true" /> Palette &amp; contrast simulator
          </span>
          <h4 className="gen-widget-title">Official Color Palette &amp; WCAG Checker</h4>
          <p className="gen-widget-subtitle">
            Pick a swatch to test readability contrast ratios and copy official HEX codes
          </p>
        </div>
      </div>

      {/* Swatch Grid */}
      <div className="color-swatch-grid">
        {colors.map((c, idx) => {
          const isSelected = selectedIdx === idx;
          const isCopied = copiedHex === c.hex;
          return (
            <div
              key={idx}
              className={`color-swatch-card ${isSelected ? "active" : ""}`}
              onClick={() => setSelectedIdx(idx)}
              role="button"
              tabIndex={0}
              title={`Select ${c.name} for contrast simulator`}
            >
              <div
                className="color-swatch-preview-tile"
                style={{ backgroundColor: c.hex }}
              >
                <span className="color-tag-pill">{c.tag}</span>
              </div>
              <div className="color-card-info">
                <span className="color-card-name">{c.name}</span>
                <div className="color-card-hex-row">
                  <span className="color-card-hex-code">{c.hex}</span>
                  <button
                    type="button"
                    className={`btn-gen-copy ${isCopied ? "copied" : ""}`}
                    onClick={(e) => handleCopy(c.hex, e)}
                    title={`Copy ${c.hex}`}
                  >
                    {isCopied ? (
                      <>
                        <Check size={12} /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Copy HEX
                      </>
                    )}
                  </button>
                </div>
                <span className="color-card-rgb">RGB: {c.rgb}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Contrast Simulator */}
      <div className="contrast-simulator-box">
        <div className="contrast-sim-top-bar">
          <div className="contrast-active-color-badge">
            <span
              className="contrast-dot"
              style={{ backgroundColor: activeColor.hex }}
            />
            <span>{activeColor.name} ({activeColor.hex})</span>
          </div>

          <div className="gen-segmented-nav">
            <button
              type="button"
              className={`gen-segmented-btn ${contrastMode === "white" ? "active" : ""}`}
              onClick={() => setContrastMode("white")}
            >
              White Text (#FFFFFF)
            </button>
            <button
              type="button"
              className={`gen-segmented-btn ${contrastMode === "black" ? "active" : ""}`}
              onClick={() => setContrastMode("black")}
            >
              Black Text (#000000)
            </button>
          </div>
        </div>

        {/* Live Canvas Preview */}
        <div
          className="contrast-preview-canvas"
          style={{
            backgroundColor: activeColor.hex,
            color: contrastMode === "white" ? "#FFFFFF" : "#000000",
          }}
        >
          <h3
            className="contrast-preview-headline"
            style={{ color: contrastMode === "white" ? "#FFFFFF" : "#000000" }}
          >
            AIESEC in Bandung
          </h3>
          <p
            className="contrast-preview-body"
            style={{
              color:
                contrastMode === "white"
                  ? "rgba(255, 255, 255, 0.92)"
                  : "rgba(0, 0, 0, 0.88)",
            }}
          >
            Youth Leadership Development • Global Exchange Opportunities
          </p>
        </div>

        <div className="contrast-score-bar">
          <div className="contrast-score-left">
            <span
              className={`wcag-pill ${isRecommended ? (isAAA ? "is-aaa" : "is-aa") : "is-warn"}`}
            >
              {isRecommended ? (
                <>
                  <CheckCircle size={13} weight="fill" aria-hidden="true" /> {ratingText} · Official Recommendation
                </>
              ) : (
                <>
                  <WarningCircle size={13} weight="fill" aria-hidden="true" /> {ratingText} · Contrast Caution
                </>
              )}
            </span>
            <span className="wcag-badge-row" aria-hidden="true">
              <span className={`wcag-level-chip ${isAA || isAAA ? "is-pass" : ""}`}>AA</span>
              <span className={`wcag-level-chip ${isAAA ? "is-pass" : ""}`}>AAA</span>
            </span>
          </div>
          <span className="contrast-advice-text">
            {activeColor.contrastNotes || "Use high-contrast text to keep feeds easy to read."}
          </span>
        </div>
      </div>
    </div>
  );
}

// B. LOGO_CLEARSPACE_WIDGET: Official Brand Kit Do's & Don'ts Inspector
function LogoClearspaceWidget({ data }) {
  const guidelines = data?.guidelines || {};
  const [activeGroup, setActiveGroup] = useState(LOGO_RULE_GROUPS[0].id); // "aiesec-logo" | "human-logo"
  const [filterType, setFilterType] = useState("dont"); // default to "dont" matching Brand Kit Don'ts

  const groupInfo = LOGO_RULE_GROUPS.find((g) => g.id === activeGroup) || LOGO_RULE_GROUPS[0];
  const groupRules = LOGO_RULES.filter((r) => r.group === activeGroup);

  const dos = groupRules.filter((r) => r.type === "do");
  const donts = groupRules.filter((r) => r.type === "dont");

  const displayedRules =
    filterType === "all"
      ? groupRules
      : filterType === "do"
        ? dos
        : donts;

  return (
    <div className="gen-widget-card logo-clearspace-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <ShieldCheck size={13} weight="bold" aria-hidden="true" /> BlueBook logo rules
          </span>
          <h4 className="gen-widget-title">Logo Rules: Do&apos;s &amp; Don&apos;ts</h4>
          <p className="gen-widget-subtitle">
            Official guidelines for The AIESEC Logo &amp; The AIESEC Human sourced from AIESEC BlueBook 2022
          </p>
        </div>

        {/* Group Selector: The AIESEC Logo vs The AIESEC Human */}
        <div className="gen-segmented-nav">
          {LOGO_RULE_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`gen-segmented-btn ${activeGroup === g.id ? "active" : ""}`}
              onClick={() => setActiveGroup(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Tabs: Don'ts, Do's, Semua */}
      <div className="logo-widget-filter-bar">
        <div className="gen-segmented-nav">
          <button
            type="button"
            className={`gen-segmented-btn ${filterType === "dont" ? "active" : ""}`}
            onClick={() => setFilterType("dont")}
          >
            Don&apos;ts ({donts.length} Rules)
          </button>
          <button
            type="button"
            className={`gen-segmented-btn ${filterType === "do" ? "active" : ""}`}
            onClick={() => setFilterType("do")}
          >
            Do&apos;s ({dos.length} Rules)
          </button>
          <button
            type="button"
            className={`gen-segmented-btn ${filterType === "all" ? "active" : ""}`}
            onClick={() => setFilterType("all")}
          >
            All ({groupRules.length})
          </button>
        </div>

        <span className="logo-rules-head-meta">
          {groupInfo.pages}
        </span>
      </div>

      {/* Grid of RuleCard components matching Brand Kit */}
      <div className="logo-rules-grid">
        {displayedRules.map((r) => (
          <RuleCard key={r.id} rule={r} />
        ))}
      </div>

      {/* Master Assets Drive Link */}
      {guidelines.driveLink && (
        <div className="logo-widget-footer" style={{ marginTop: "14px" }}>
          <a
            href={guidelines.driveLink}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-gen-copy"
            style={{ width: "fit-content", textDecoration: "none" }}
          >
            <ArrowSquareOut size={13} weight="bold" aria-hidden="true" /> Open Master Brand Assets Drive (SVG / PNG)
          </a>
        </div>
      )}
    </div>
  );
}

// C. PRODUCT_GLOSSARY_WIDGET: Official Product Naming Linter Card
function ProductGlossaryWidget({ data }) {
  const products = data?.products || [];
  const [filter, setFilter] = useState(() => products[0]?.code || "GV");
  const [copiedCode, triggerCopy] = useTimedState(null, 2000);

  const activeCode = products.some((p) => p.code === filter) ? filter : products[0]?.code;
  const displayedProducts = activeCode ? products.filter((p) => p.code === activeCode) : products;

  const handleCopyBoilerplate = (code, text) => {
    navigator.clipboard.writeText(text);
    triggerCopy(code);
  };

  return (
    <div className="gen-widget-card product-glossary-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <FileText size={13} weight="bold" aria-hidden="true" /> Product naming standards
          </span>
          <h4 className="gen-widget-title">Product Naming Standards &amp; Boilerplates</h4>
          <p className="gen-widget-subtitle">
            Official naming vs common mistakes &amp; 1-click product boilerplate copy
          </p>
        </div>

        <div className="gen-segmented-nav">
          {products.map((p) => (
            <button
              key={p.code}
              type="button"
              className={`gen-segmented-btn ${activeCode === p.code ? "active" : ""}`}
              onClick={() => setFilter(p.code)}
            >
              {p.code}
            </button>
          ))}
        </div>
      </div>

      <div className="product-glossary-list">
        {displayedProducts.map((p) => {
          const isCopied = copiedCode === p.code;
          return (
            <div key={p.code} className="product-linter-card">
              <div className="product-card-top-row">
                <div className="product-header-left">
                  <span className={`product-code-pill ${p.code.toLowerCase()}`}>
                    {p.code}
                  </span>
                  <span className="product-full-name">{p.name}</span>
                </div>

                <button
                  type="button"
                  className={`btn-gen-copy ${isCopied ? "copied" : ""}`}
                  onClick={() => handleCopyBoilerplate(p.code, p.boilerplate)}
                  title="Copy official product description for proposals or captions"
                >
                  {isCopied ? (
                    <>
                      <Check size={12} /> Boilerplate Copied
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copy Boilerplate
                    </>
                  )}
                </button>
              </div>

              <p className="product-definition-text">{p.definition}</p>

              {/* Side-by-side Linter Comparison */}
              <div className="linter-comparison-grid">
                <div className="linter-col">
                  <span className="linter-col-label official">
                    <CheckCircle size={14} weight="fill" aria-hidden="true" /> Official Naming
                  </span>
                  <span className="official-naming-tag">
                    {p.officialNaming || `${p.name} (${p.code})`}
                  </span>
                  <span className="linter-rule-note">{p.rule}</span>
                </div>

                <div className="linter-col">
                  <span className="linter-col-label mistake">
                    <WarningCircle size={14} weight="fill" aria-hidden="true" /> Common Mistakes (Avoid)
                  </span>
                  <div className="mistakes-badges-wrap">
                    {(p.commonMistakes || []).map((m, mi) => (
                      <span key={mi} className="mistake-badge">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// D. APPROVAL_PIC_WIDGET: Actionable Escalation & Approval Flow Card
function ApprovalPicWidget({ data }) {
  const steps = data?.steps || [];
  const contacts = data?.contacts || [];
  const template = data?.template || "";
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [copiedTemplate, triggerCopy] = useTimedState(false, 2000);
  const [showPreview, setShowPreview] = useState(false);

  const activeStep = steps[activeStepIdx] || steps[0] || {
    step: 1,
    timeline: "H-4",
    title: "Drafting & Visual Layout",
    role: "Content Creator",
    description: "Finalize visual copy & layout in Figma or Canva.",
    checklist: [],
  };

  const handleCopyTemplate = () => {
    navigator.clipboard.writeText(template);
    triggerCopy(true);
  };

  return (
    <div className="gen-widget-card approval-pic-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <span className="gen-widget-badge">
            <CalendarBlank size={13} weight="bold" aria-hidden="true" /> Content approval flow
          </span>
          <h4 className="gen-widget-title">Content Approval Flow &amp; PIC Contacts</h4>
          <p className="gen-widget-subtitle">
            Internal LC AiB filtering standards through national verification
          </p>
        </div>

        <button
          type="button"
          className={`btn-gen-copy ${copiedTemplate ? "copied" : ""}`}
          onClick={handleCopyTemplate}
          title="Copy ready-to-send approval chat template for WhatsApp"
        >
          {copiedTemplate ? (
            <>
              <Check size={12} /> Template Copied
            </>
          ) : (
            <>
              <Copy size={12} /> Copy Approval Chat Template
            </>
          )}
        </button>
      </div>

      <div className="approval-widget-content">
        {/* Modern Connected Visual Stepper */}
        <div className="approval-stepper-wrapper">
          <Stepper
            value={activeStepIdx + 1}
            onValueChange={(val) => setActiveStepIdx(val - 1)}
            className="approval-modern-stepper"
          >
            {steps.map((st, idx) => (
              <StepperItem
                key={st.step}
                step={st.step}
                className="approval-stepper-item"
              >
                <StepperTrigger className="approval-stepper-trigger">
                  <StepperIndicator className="approval-stepper-indicator" />
                  <span className="approval-stepper-title">
                    {st.shortTitle || st.title}
                  </span>
                </StepperTrigger>
                {idx < steps.length - 1 && (
                  <StepperSeparator className="approval-stepper-separator" />
                )}
              </StepperItem>
            ))}
          </Stepper>
        </div>

        {/* Active Step Detail Card */}
        <div className="active-step-panel">
          <div className="active-step-header">
            <div>
              <strong style={{ fontSize: "1.05rem", color: "var(--text-heading)" }}>
                {activeStep.title}
              </strong>
            </div>
          </div>
          <p className="product-definition-text">{activeStep.description}</p>
          <div className="active-step-checklist">
            {(activeStep.checklist || []).map((ch, ci) => (
              <div key={ci} className="active-step-checklist-item">
                <CheckCircle size={14} weight="fill" aria-hidden="true" />
                <span>{ch}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Escalation PIC Contacts Grid */}
        <div className="pic-contacts-grid">
          {contacts.map((c, idx) => (
            <div key={idx} className="pic-contact-card">
              <span className="pic-entity-tag">{c.entity}</span>
              <span className="pic-role-title">{c.role}</span>
              <p className="pic-resp-text">{c.responsibility}</p>
            </div>
          ))}
        </div>

        {/* Collapsible Template Preview */}
        <div className="approval-template-action-card">
          <div className="approval-template-top-row">
            <span
              style={{
                fontSize: "0.85rem",
                fontFamily: "var(--font-display)",
                fontWeight: 800,
                color: "var(--text-heading)",
              }}
            >
              Ready-to-Send WhatsApp Chat Format
            </span>
            <button
              type="button"
              className="btn-ghost-action"
              onClick={() => setShowPreview(!showPreview)}
              style={{ fontSize: "0.78rem", cursor: "pointer" }}
            >
              <Eye size={12} /> {showPreview ? "Hide" : "Preview Message Format"}
            </button>
          </div>
          {showPreview && (
            <pre className="approval-template-preview-pre">{template}</pre>
          )}
        </div>
      </div>
    </div>
  );
}

// Master Generative UI Dispatcher
function GenerativeWidget({ widget, onAsk, onWidgetStateChange, deckNav = null }) {
  if (!widget || !widget.type) return null;

  switch (widget.type) {
    case "QUIZ_WIDGET":
      return <QuizWidget data={widget.data} />;
    case "DESIGN_REVIEW_WIDGET":
      return <DesignReviewWidget data={widget.data} />;
    case "CONTENT_DRAFT_WIDGET":
      return <ContentDraftWidget data={widget.data} />;
    case "APPROVAL_SEND_WIDGET":
      return <ApprovalSendWidget data={widget.data} />;
    case "AGENT_ACTION_WIDGET":
      return <AgentActionWidget data={widget.data} onStateChange={onWidgetStateChange} deckNav={deckNav} />;
    case "MY_CTA_WIDGET":
      return <MyCtaWidget data={widget.data} onAsk={onAsk} />;
    case "ONBOARDING_JOURNEY_WIDGET":
      return <OnboardingJourneyWidget onAsk={onAsk} />;
    case "COLOR_SWATCH_WIDGET":
      return <ColorSwatchWidget data={widget.data} />;
    case "LOGO_CLEARSPACE_WIDGET":
      return <LogoClearspaceWidget data={widget.data} />;
    case "PRODUCT_GLOSSARY_WIDGET":
      return <ProductGlossaryWidget data={widget.data} />;
    case "APPROVAL_PIC_WIDGET":
      return <ApprovalPicWidget data={widget.data} />;
    default:
      return null;
  }
}

// Maps the server's fallbackReason to a short badge label and a tooltip.
function describeOffline(rawReason) {
  // Agent failures arrive as "agent_<reason>" (or bare "<reason>" when unconfigured).
  const backend = "Agent";
  const reason = typeof rawReason === "string" && rawReason.startsWith("agent_") ? rawReason.slice(6) : rawReason;

  if (reason === "budget") {
    return { label: "Agent daily limit", hint: "Daily agent limit reached. Answer served by the built-in engine." };
  }
  if (reason === "not_configured") {
    return { label: "Agent not configured", hint: "AGENT_LLM_BASE_URL / AGENT_LLM_API_KEY is not configured. Answer served by the built-in engine." };
  }
  if (reason === "timeout") {
    return { label: `${backend} timed out`, hint: `${backend} took too long to respond. Answer served by the built-in engine.` };
  }
  if (reason === "unreachable") {
    return { label: `${backend} lost connection`, hint: `Server could not reach ${backend}. Answer served by the built-in engine.` };
  }
  if (reason === "stream_error") {
    return { label: `${backend} stream error`, hint: `${backend} failed mid-stream. Answer served by the built-in engine.` };
  }
  if (reason === "empty_response") {
    return { label: `${backend} empty reply`, hint: `${backend} returned an empty reply. Answer served by the built-in engine.` };
  }
  if (reason === "http_error") {
    return { label: `${backend} error`, hint: `${backend} returned an error. Answer served by the built-in engine.` };
  }
  if (reason && reason.startsWith("http_")) {
    return { label: `${backend} error ${reason.slice(5)}`, hint: `${backend} returned an error. Answer served by the built-in engine.` };
  }
  return { label: "Offline", hint: "Answers may be less complete." };
}

// Timeline of the tools the agent used for one answer.
// Shown after every tool has finished, while the model writes the answer.
const COMPOSING_STEP = { id: "_composing", status: "running", label: "Composing answer..." };

function AgentSteps({ steps, live = false }) {
  if (!steps || steps.length === 0) return null;
  // Live: one indicator only. When no tool is running anymore, show a final
  // "composing" step so there is never a gap without a spinner.
  const shown = live && steps.every((s) => s.status !== "running") ? [...steps, COMPOSING_STEP] : steps;
  const list = (
    <ol className="agent-steps-list">
      {shown.map((s) => (
        <li key={s.id} className={`agent-step agent-step-${s.status}`}>
          <span className="agent-step-icon" aria-hidden="true">
            {s.status === "done" ? (
              <Check size={12} weight="bold" />
            ) : s.status === "error" ? (
              <WarningCircle size={12} weight="bold" />
            ) : (
              <span className="agent-step-spinner" />
            )}
          </span>
          <span className="agent-step-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );

  if (live) return <div className="agent-steps agent-steps-live">{list}</div>;
  return (
    <details className="agent-steps">
      <summary>
        <Sparkle size={12} weight="fill" aria-hidden="true" /> {steps.length} Minerva steps
      </summary>
      {list}
    </details>
  );
}

// Inserts or updates a step (matched by id) in a steps array.
function upsertStep(steps = [], step) {
  const idx = steps.findIndex((s) => s.id === step.id);
  if (idx === -1) return [...steps, step];
  const next = [...steps];
  next[idx] = { ...next[idx], ...step };
  return next;
}

function getMessageWidgets(m) {
  if (Array.isArray(m?.widgets) && m.widgets.length > 0) {
    return m.widgets.filter((w) => w && w.type);
  }
  return m?.widget?.type ? [m.widget] : [];
}

// Messages as saved in localStorage: widgets are kept as type + params only and
// rebuilt from lib/brand-data.js on load, so they always show current data.
function toStoredMessage(m) {
  const storedWidgets = getMessageWidgets(m).map((w) =>
    stripActionTokens({ type: w.type, params: w.params || null })
  );
  return {
    role: m.role,
    content: m.content || "",
    timestamp: m.timestamp,
    source: m.source,
    isLive: !!m.isLive,
    status: m.role === "assistant" ? m.status || "partial" : undefined,
    // Images are not stored (size + privacy); only the fact that one was sent.
    hasImage: m.imagePreview || m.hasImage ? true : undefined,
    logId: m.logId,
    feedback: m.feedback,
    steps: m.steps?.length ? m.steps.map(({ id, tool, label, status }) => ({ id, tool, label, status })) : undefined,
    widget: storedWidgets[0],
    widgets: storedWidgets.length ? storedWidgets : undefined,
  };
}

function fromStoredMessage(m) {
  const rebuilt = getMessageWidgets(m)
    .map((w) => buildWidgetPayload(w.type, w.params))
    .filter(Boolean);
  return {
    ...m,
    isStreaming: false,
    widget: rebuilt[0] || null,
    widgets: rebuilt,
  };
}

const EXTENDED_QUICK_ASK = [
  {
    title: "Check WCAG Color Contrast",
    category: "Accessibility",
    keywords: "wcag contrast ratio text background dark grey blue yellow white hex color",
    prompt: "Check WCAG contrast ratio for AIESEC Blue #037EF3 on white and AIESEC Dark Grey #52565E backgrounds.",
  },
  {
    title: "Draft Instagram Caption",
    category: "Copywriting",
    keywords: "caption draft ig instagram feed story reels copy hashtag copywriting social",
    prompt: "Help me draft an Instagram Feed caption for Global Volunteer (GV) recruitment following AIESEC in Bandung guidelines.",
  },
  {
    title: "Prepare PIC Approval Message",
    category: "Workflow",
    keywords: "whatsapp wa pic approval tl lcvp submit send template message",
    prompt: "Prepare a WhatsApp approval request message for TL Brand Management.",
  },
  {
    title: "Check Logo Clearspace & Rules",
    category: "Branding",
    keywords: "clearspace spacing stretch distortion white logo bluebook rules size",
    prompt: "Show me the BlueBook logo clearspace rules and common mistakes to avoid.",
  },
  {
    title: "AIESEC Future Leaders (AFL) Guide",
    category: "Products",
    keywords: "afl yellow orange gradient ewa initiative #ffc602 #ffab40 future leaders naming color",
    prompt: "What are the official naming and color guidelines for AIESEC Future Leaders (AFL)?",
  },
  {
    title: "Global Talent (GTa) vs Global Teacher (GTe)",
    category: "Products",
    keywords: "gta gte gt gv difference product naming abbreviation",
    prompt: "Explain the naming rules and differences between GV, GTa, and GTe.",
  },
  {
    title: "Start Brand Onboarding Quiz",
    category: "Onboarding",
    keywords: "quiz test onboarding module progress colors logo products approval",
    prompt: "Show my onboarding progress and let me start a brand quiz.",
  },
  {
    title: "Browse Brand Assets Drive",
    category: "Assets",
    keywords: "drive folder assets master vector svg png download link bluebook",
    prompt: "List the available folders in Google Drive Brand Assets.",
  },
];

// Casual Indonesian Hero greetings (exception to full-English rule per user preference; zero emojis)
const HERO_GREETINGS = {
  morning: [
    "Pagi! Siap bikin gebrakan hari ini?",
    "Semangat pagi! Jangan lupa ngopi dulu.",
    "Pagi yang cerah, waktunya berkarya.",
  ],
  afternoon: [
    "Siang! Jangan lupa makan siang.",
    "Tetap waras di jam-jam rawan.",
    "Setengah hari lewat, gas terus!",
  ],
  evening: [
    "Sore! Draft aman terkendali kan?",
    "Jam kritis revisi, semangat!",
    "Sebentar lagi malam, gaskeun!",
  ],
  night: [
    "Malam! Masih nyicil desain?",
    "Jam produktifnya anak Marcomm nih.",
    "Jangan lembur kalau belum urgent.",
  ],
  lateNight: [
    "CTA numpuk ya?",
    "Tidur woi, besok revisi.",
    "Masih melek demi Figma?",
    "Jam segini baru ngerjain CTA?",
    "Semangat, nasib anak marketing.",
  ],
};

function getBandungHour() {
  try {
    const h = Number(
      new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        hour12: false,
        timeZone: "Asia/Jakarta",
      }).format(new Date())
    );
    if (Number.isFinite(h)) return h % 24;
  } catch { }
  return new Date().getHours();
}

function pickHeroGreeting(hour) {
  let pool = HERO_GREETINGS.lateNight;
  if (hour >= 5 && hour < 11) pool = HERO_GREETINGS.morning;
  else if (hour >= 11 && hour < 15) pool = HERO_GREETINGS.afternoon;
  else if (hour >= 15 && hour < 19) pool = HERO_GREETINGS.evening;
  else if (hour >= 19 && hour < 22) pool = HERO_GREETINGS.night;
  return pool[Math.floor(Math.random() * pool.length)];
}

const IMAGE_UPLOAD_ENABLED = false;

export default function Home() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState("");
  const [agentSteps, setAgentSteps] = useState([]);
  const [convState, setConvState] = useState(emptyState);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [attachment, setAttachment] = useState(null); // { dataUrl, palette, name, previewUrl }
  const [preparingImage, setPreparingImage] = useState(false);
  const fileInputRef = useRef(null);
  const composerAnchorRef = useRef(null);
  const convRef = useRef(emptyState());
  const hydratedRef = useRef(false);
  const [quickAskOpen, setQuickAskOpen] = useState(false);
  const [quickAskDismissed, setQuickAskDismissed] = useState(false);
  const [activeQuickIdx, setActiveQuickIdx] = useState(-1);
  // Set when messages are replaced from storage, so loading a chat doesn't
  // count as "updating" it.
  const skipPersistRef = useRef(false);
  const progress = useProgress();
  const [theme, toggleTheme] = useTheme();
  const { islandClassName, islandProps } = useIslandCondense();
  const [toast, showToast] = useTimedState(null, 2800);
  const [copiedIndex, triggerCopiedIndex] = useTimedState(null, 2000);
  const [offlineReason, setOfflineReason] = useState(null);
  const offlineInfo = offlineReason ? describeOffline(offlineReason) : null;
  const [heroGreeting, setHeroGreeting] = useState("");
  const [viewer, setViewer] = useState({
    authenticated: false,
    email: null,
    isNewie: false,
    isMentor: false,
    isAdmin: false,
  });

  // Dynamic time-aware Indonesian greeting (Bandung WIB)
  useEffect(() => {
    setHeroGreeting(pickHeroGreeting(getBandungHour()));
  }, []);

  // Load current session role + surface OAuth error toast if redirected back from Google sign-in.
  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const authErr = url.searchParams.get("error");
    if (authErr) {
      showToast(
        authErr === "not_allowed"
          ? "This Google account is not registered as a member, mentor, or admin."
          : "Google sign-in failed. Please try again."
      );
      url.searchParams.delete("error");
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setViewer(data);
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout?next=/", { method: "POST" });
    } catch { }
    setViewer({ authenticated: false, email: null, isNewie: false, isMentor: false, isAdmin: false });
    showToast("You have been signed out.");
  };

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const abortControllerRef = useRef(null);
  const stepsRef = useRef([]);

  useEffect(() => {
    if (!quickAskOpen) return undefined;
    const handlePointerDown = (e) => {
      if (composerAnchorRef.current && !composerAnchorRef.current.contains(e.target)) {
        setQuickAskOpen(false);
        setActiveQuickIdx(-1);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [quickAskOpen]);

  const copyToClipboard = (text, idx = null) => {
    navigator.clipboard.writeText(text);
    if (idx !== null) triggerCopiedIndex(idx);
    showToast("Copied to clipboard!");
  };

  const scrollToBottom = (behavior = "auto") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  const isStreaming = messages.some((m) => m.isStreaming);
  const isBusy = isLoading || isStreaming;

  // Read-modify-write against storage, so another open tab's chats are never
  // overwritten by this tab's older copy. The active chat is per tab.
  const commitConversations = (update) => {
    const fresh = loadState(window.localStorage);
    const base = { ...fresh, activeId: convRef.current.activeId };
    const { state } = saveState(window.localStorage, update(base));
    convRef.current = state;
    setConvState(state);
    return state;
  };

  // Keep the list in sync when another tab saves.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== null && e.key !== "minerva_conversations_v1") return;
      const fresh = loadState(window.localStorage);
      const activeId = fresh.conversations.some((c) => c.id === convRef.current.activeId)
        ? convRef.current.activeId
        : null;
      convRef.current = { ...fresh, activeId };
      setConvState(convRef.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Load saved conversations once.
  useEffect(() => {
    const st = loadState(window.localStorage);
    convRef.current = st;
    setConvState(st);
    const active = st.conversations.find((c) => c.id === st.activeId);
    if (active) {
      skipPersistRef.current = true;
      setMessages(active.messages.map(fromStoredMessage));
    }
    hydratedRef.current = true;
  }, []);

  // Save the active conversation whenever a turn has finished.
  useEffect(() => {
    if (!hydratedRef.current || isBusy) return;
    if (skipPersistRef.current) {
      skipPersistRef.current = false;
      return;
    }
    if (messages.length === 0) return;
    const id = convRef.current.activeId || newId();
    const stored = messages.map(toStoredMessage);
    commitConversations((base) => upsertConversation(base, id, stored));
  }, [messages, isBusy]);

  useEffect(() => {
    if (messages.length > 0) {
      scrollToBottom("auto");
    }
  }, [messages, isLoading]);

  const handlePickImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPreparingImage(true);
    try {
      setAttachment(await prepareImage(file));
    } catch (err) {
      showToast(err.message || "Failed to process image.");
    } finally {
      setPreparingImage(false);
    }
  };

  const handleSendMessage = async (textToSend) => {
    // Widget buttons send text only; the typed message can carry the image.
    const sendingImage = textToSend ? null : attachment;
    const query = (textToSend || input).trim() || (sendingImage ? "Please review this design." : "");
    if (!query || isBusy || preparingImage || abortControllerRef.current) return;
    setQuickAskOpen(false);
    setQuickAskDismissed(false);
    setActiveQuickIdx(-1);
    if (sendingImage) setAttachment(null);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const userMessage = {
      role: "user",
      content: query,
      imagePreview: sendingImage?.previewUrl,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const history = historyForRequest(messages);
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    setIsLoading(true);
    setLoadingStage("Searching brand guidelines...");
    stepsRef.current = [];
    setAgentSteps([]);

    let hasStartedAssistant = false;
    let meta = {
      source: "AIESEC in Bandung Guidelines",
      isLive: false,
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: query,
          stream: true,
          history,
          ...(convRef.current.activeId ? { conversationId: convRef.current.activeId } : {}),
          progress: progressForRequest(progress),
          ...(sendingImage
            ? { attachment: { dataUrl: sendingImage.dataUrl, palette: sendingImage.palette, name: sendingImage.name } }
            : {}),
        }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        let errText = "Failed to reach Minerva";
        try {
          const errData = await res.json();
          errText = errData.error || errText;
        } catch { }
        throw new Error(errText);
      }

      const contentType = res.headers.get("content-type") || "";

      if (contentType.includes("application/json")) {
        const data = await res.json();
        setIsLoading(false);
        setLoadingStage("");
        setOfflineReason(data.isFallback ? data.fallbackReason || "unknown" : null);
        hasStartedAssistant = true;
        const widgets = Array.isArray(data.widgets) && data.widgets.length > 0
          ? data.widgets
          : data.widget
            ? [data.widget]
            : [];
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.reply || "",
            widget: widgets[0] || null,
            widgets,
            steps: data.steps || [],
            logId: data.logId,
            status: "complete",
            source: data.source || meta.source,
            isLive: !!data.isLive,
            isStreaming: false,
            timestamp: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
        ]);
      } else {
        if (!res.body) {
          throw new Error("Stream response unavailable");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        const processBlock = (block) => {
          if (!block.trim()) return;

          let eventType = "message";
          let dataStr = "";

          const lines = block.split(/\r?\n/);
          for (const l of lines) {
            if (l.startsWith("event:")) {
              eventType = l.slice(6).trim();
            } else if (l.startsWith("data:")) {
              dataStr = l.slice(5).trim();
            }
          }

          if (!dataStr) return;

          try {
            const data = JSON.parse(dataStr);

            if (eventType === "stage" && data.stage) {
              setLoadingStage(data.stage);
            } else if (eventType === "step" && data.id) {
              stepsRef.current = upsertStep(stepsRef.current, data);
              setAgentSteps(stepsRef.current);
              if (hasStartedAssistant) {
                setMessages((prev) => {
                  const next = [...prev];
                  const lastIdx = next.length - 1;
                  if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                    next[lastIdx] = { ...next[lastIdx], steps: stepsRef.current };
                  }
                  return next;
                });
              }
            } else if (eventType === "meta") {
              meta.source = data.source || meta.source;
              meta.isLive = !!data.isLive;
              setOfflineReason(data.isFallback ? data.fallbackReason || "unknown" : null);
              if (hasStartedAssistant) {
                setMessages((prev) => {
                  const next = [...prev];
                  const lastIdx = next.length - 1;
                  if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                    next[lastIdx] = {
                      ...next[lastIdx],
                      source: meta.source,
                      isLive: meta.isLive,
                    };
                  }
                  return next;
                });
              }
            } else if (eventType === "token" && data.chunk) {
              if (!hasStartedAssistant) {
                hasStartedAssistant = true;
                setIsLoading(false);
                setLoadingStage("");
                setMessages((prev) => [
                  ...prev,
                  {
                    role: "assistant",
                    content: data.chunk,
                    steps: stepsRef.current,
                    source: meta.source,
                    isLive: meta.isLive,
                    isStreaming: true,
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  },
                ]);
              } else {
                setMessages((prev) => {
                  const next = [...prev];
                  const lastIdx = next.length - 1;
                  if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                    next[lastIdx] = {
                      ...next[lastIdx],
                      content: next[lastIdx].content + data.chunk,
                    };
                  }
                  return next;
                });
              }
            } else if (eventType === "logged" && data.logId) {
              setMessages((prev) => {
                const next = [...prev];
                const lastIdx = next.length - 1;
                if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                  next[lastIdx] = { ...next[lastIdx], logId: data.logId };
                }
                return next;
              });
            } else if (eventType === "reset") {
              // The agent discarded a draft and is working again: clear it.
              setMessages((prev) => {
                const next = [...prev];
                const lastIdx = next.length - 1;
                if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                  next[lastIdx] = { ...next[lastIdx], content: "" };
                }
                return next;
              });
            } else if (eventType === "widget") {
              if (!hasStartedAssistant) {
                hasStartedAssistant = true;
                setIsLoading(false);
                setLoadingStage("");
                setMessages((prev) => [
                  ...prev,
                  {
                    role: "assistant",
                    content: "",
                    widget: data,
                    widgets: [data],
                    steps: stepsRef.current,
                    source: meta.source,
                    isLive: meta.isLive,
                    isStreaming: true,
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  },
                ]);
              } else {
                setMessages((prev) => {
                  const next = [...prev];
                  const lastIdx = next.length - 1;
                  if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                    const prevWidgets = getMessageWidgets(next[lastIdx]);
                    const nextWidgets = [...prevWidgets, data];
                    next[lastIdx] = {
                      ...next[lastIdx],
                      widget: nextWidgets[0] || null,
                      widgets: nextWidgets,
                    };
                  }
                  return next;
                });
              }
            } else if (eventType === "done") {
              setMessages((prev) => {
                const next = [...prev];
                const lastIdx = next.length - 1;
                if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
                  const finalWidgets =
                    Array.isArray(data.widgets) && data.widgets.length > 0
                      ? data.widgets
                      : data.widget
                        ? [data.widget]
                        : getMessageWidgets(next[lastIdx]);
                  next[lastIdx] = {
                    ...next[lastIdx],
                    content: typeof data.reply === "string" ? data.reply : next[lastIdx].content,
                    widget: finalWidgets[0] || null,
                    widgets: finalWidgets,
                    steps: data.steps ?? next[lastIdx].steps,
                    status: "complete",
                    isStreaming: false,
                  };
                }
                return next;
              });
            } else if (eventType === "error") {
              const streamErr = new Error(data.error || "An error occurred while streaming the response");
              streamErr.isStreamError = true;
              throw streamErr;
            }
          } catch (parseErr) {
            if (parseErr.isStreamError) throw parseErr;
            console.warn("SSE parse error:", parseErr);
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() || "";

          for (const block of blocks) {
            processBlock(block);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          processBlock(buffer);
        }

        // Finalize streaming (no "done" event means the answer is incomplete)
        setMessages((prev) => {
          const next = [...prev];
          const lastIdx = next.length - 1;
          if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
            next[lastIdx] = {
              ...next[lastIdx],
              status: next[lastIdx].status || "partial",
              isStreaming: false,
            };
          }
          return next;
        });
      }
    } catch (err) {
      setLoadingStage("");
      if (err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false, status: "partial" } : m))
        );
        return;
      }
      if (!hasStartedAssistant) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `Temporary connection error: "${err.message}". Please resend your question.`,
            source: "Connection Issue",
            isLive: false,
            status: "error",
            isStreaming: false,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
      } else {
        setMessages((prev) => {
          const next = [...prev];
          const lastIdx = next.length - 1;
          if (lastIdx >= 0 && next[lastIdx].role === "assistant") {
            next[lastIdx] = {
              ...next[lastIdx],
              status: next[lastIdx].status === "complete" ? "complete" : "partial",
              isStreaming: false,
            };
          }
          return next;
        });
        showToast("Connection lost: " + err.message);
      }
    } finally {
      if (abortControllerRef.current === abortController) {
        setIsLoading(false);
        setLoadingStage("");
        abortControllerRef.current = null;
      }
    }
  };

  // Feedback on one answer. Saved on the message; sent to /api/feedback when
  // the answer was logged (Supabase configured).
  const [commentFor, setCommentFor] = useState(null); // message index with open comment box
  const [commentText, setCommentText] = useState("");

  const sendFeedback = async (idx, rating, comment = null) => {
    const msg = messages[idx];
    if (!msg) return;
    setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, feedback: { rating, comment } } : m)));
    if (rating === 1) showToast("Thanks for your feedback.");
    else showToast("Feedback recorded for review.");
    if (!msg.logId) return;
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logId: msg.logId, rating, comment }),
      });
    } catch { }
  };

  const startNewChat = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
    setLoadingStage("");
    setHistoryOpen(false);
    setQuickAskOpen(false);
    setQuickAskDismissed(false);
    setActiveQuickIdx(-1);
    if (messages.length === 0 && !convRef.current.activeId) return;
    skipPersistRef.current = true;
    setMessages([]);
    commitConversations((base) => setActive(base, null));
    showToast("New chat started. Previous chats are saved in History.");
  };

  const openConversation = (id) => {
    if (isBusy) return;
    const conv = convRef.current.conversations.find((c) => c.id === id);
    if (!conv) return;
    skipPersistRef.current = true;
    setMessages(conv.messages.map(fromStoredMessage));
    commitConversations((base) => setActive(base, id));
    setHistoryOpen(false);
  };

  const removeConversation = (id) => {
    if (isBusy) return;
    if (convRef.current.activeId === id) {
      skipPersistRef.current = true;
      setMessages([]);
    }
    commitConversations((base) => deleteConversation(base, id));
    showToast("Conversation deleted.");
  };

  const updateMessageWidget = (msgIdx, widgetIdx, nextParams) => {
    setMessages((prev) =>
      prev.map((m, i) => {
        if (i !== msgIdx) return m;
        const list = getMessageWidgets(m);
        if (!list[widgetIdx]) return m;
        const nextList = list.map((w, wi) =>
          wi === widgetIdx
            ? {
              ...w,
              params: nextParams,
              data: { ...(w.data || {}), ...nextParams },
            }
            : w
        );
        return {
          ...m,
          widget: nextList[0] || null,
          widgets: nextList,
        };
      })
    );
  };

  const roleStarters = viewer.authenticated
    ? [
      ...(viewer.isNewie
        ? [
          {
            category: "Your CTAs",
            title: "Check CTAs & nearest deadline",
            prompt: "Check my current CTA list and tell me which task has the closest deadline.",
          },
          {
            category: "Action Agent",
            title: "Help complete a CTA task",
            prompt: "Show my open CTAs and guide me with practical steps to complete them.",
          },
        ]
        : []),
      ...(viewer.isMentor
        ? [
          {
            category: "Mentor Agent",
            title: "Audit team CTA progress",
            prompt: "Check CTA progress for all members right now and list who still has open tasks.",
          },
          {
            category: "Action Agent",
            title: "Create a new CTA via chat",
            prompt: "Create a CTA 'Review BlueBook Logo' for all members due in 3 days at 17:00 WIB.",
          },
        ]
        : []),
    ]
    : [];

  const isHomeEmpty = messages.length === 0;
  const rawQuickQuery = input.trim();
  const isSlashTrigger = rawQuickQuery.startsWith("/");
  const filterQuery = (isSlashTrigger ? rawQuickQuery.slice(1) : rawQuickQuery).trim().toLowerCase();

  const primaryQuickItems = STARTER_QUESTIONS.slice(0, 5);
  const matchedQuickItems = filterQuery
    ? (() => {
      const tokens = filterQuery.split(/\s+/).filter(Boolean);
      return [...STARTER_QUESTIONS, ...roleStarters, ...EXTENDED_QUICK_ASK]
        .filter((item) => {
          const haystack = `${item.title} ${item.category || ""} ${item.prompt} ${item.keywords || ""}`.toLowerCase();
          return tokens.every((tok) => haystack.includes(tok));
        })
        .slice(0, 6);
    })()
    : [];

  const flatQuickAskItems = filterQuery
    ? matchedQuickItems
    : [...primaryQuickItems, ...roleStarters];

  const showQuickAsk = quickAskOpen && !isBusy && !preparingImage && flatQuickAskItems.length > 0;

  const selectQuickAsk = (item) => {
    if (!item) return;
    setQuickAskOpen(false);
    setQuickAskDismissed(false);
    setActiveQuickIdx(-1);
    handleSendMessage(item.prompt);
  };

  const handleKeyDown = (e) => {
    if (showQuickAsk) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveQuickIdx((prev) => (prev + 1) % flatQuickAskItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveQuickIdx((prev) => (prev <= 0 ? flatQuickAskItems.length - 1 : prev - 1));
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setQuickAskOpen(false);
        setQuickAskDismissed(true);
        setActiveQuickIdx(-1);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && activeQuickIdx >= 0 && flatQuickAskItems[activeQuickIdx]) {
        e.preventDefault();
        selectQuickAsk(flatQuickAskItems[activeQuickIdx]);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleTextareaChange = (e) => {
    const nextVal = e.target.value;
    setInput(nextVal);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;

    if (nextVal.trim() === "/") {
      setQuickAskOpen(true);
      setQuickAskDismissed(false);
      setActiveQuickIdx(0);
    } else if (nextVal === "") {
      setQuickAskDismissed(false);
      setActiveQuickIdx(-1);
      if (isHomeEmpty && document.activeElement === textareaRef.current) {
        setQuickAskOpen(true);
      }
    } else if (isHomeEmpty && !quickAskDismissed) {
      setQuickAskOpen(true);
      setActiveQuickIdx(-1);
    } else if (quickAskOpen) {
      setActiveQuickIdx(-1);
    }
  };

  const removeAllConversations = () => {
    if (isBusy) return;
    if (!window.confirm("Delete all chat history in this browser? This cannot be undone.")) return;
    skipPersistRef.current = messages.length > 0;
    setMessages([]);
    commitConversations(() => emptyState());
    showToast("All history cleared.");
  };

  return (
    <div className="app-container has-supergraphic">
      <a href="#main-workspace" className="skip-to-content">
        Skip to main content
      </a>

      {/* Parahyangan supergraphic edge layer (replaces dot grid + corner halos) */}
      <SupergraphicBackdrop className={isHomeEmpty ? "" : "is-chat"} />

      {/* Unified Fluid Island Header */}
      <header className={`app-header ${islandClassName}`} {...islandProps}>
        <div className="brand-wrapper">
          <Link href="/" className="portal-brand-link" aria-label="Minerva Home">
            <MinervaWordmark size="sm" showMark={false} />
          </Link>
          {offlineInfo && (
            <span
              className="status-tag is-offline"
              title={offlineInfo.hint}
              role="status"
            >
              {offlineInfo.label}
            </span>
          )}
          {viewer.authenticated && viewer.email && (
            <>
              <span className="portal-brand-divider" aria-hidden="true">|</span>
              <span className="portal-account-pill" title={viewer.email}>
                <span className="portal-account-dot" aria-hidden="true" />
                <span className="portal-account-email">{viewer.email}</span>
              </span>
            </>
          )}
        </div>

        <span className="island-divider" aria-hidden="true" />

        <div className="header-actions">
          <nav className="island-nav-group" aria-label="Main navigation">
            <Link href="/brand-kit" className="island-nav-link" aria-label="Brand Kit" title="Brand Kit">
              <Palette size={15} weight="regular" aria-hidden="true" />
              <span>Brand Kit</span>
            </Link>
            {viewer.authenticated && viewer.isNewie && (
              <Link href="/cta" className="island-nav-link" aria-label="CTA" title="CTA">
                <CheckSquare size={15} weight="regular" aria-hidden="true" />
                <span>CTA</span>
              </Link>
            )}
            {viewer.authenticated && viewer.isMentor && (
              <Link href="/mentor" className="island-nav-link" aria-label="Mentor Portal" title="Mentor">
                <Users size={15} weight="regular" aria-hidden="true" />
                <span>Mentor</span>
              </Link>
            )}
            {viewer.authenticated && viewer.isAdmin && (
              <Link href="/admin" className="island-nav-link" aria-label="Admin Portal" title="Admin">
                <ChartBar size={15} weight="regular" aria-hidden="true" />
                <span>Admin</span>
              </Link>
            )}
          </nav>

          <div className="island-util-group">
            <button
              type="button"
              className="island-icon-btn"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open conversation history"
              title="Open conversation history"
            >
              <ClockCounterClockwise size={16} weight="regular" aria-hidden="true" />
              <span>History</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                className="island-icon-btn"
                onClick={startNewChat}
                aria-label="Start a new chat"
                title="Start a new chat"
              >
                <Plus size={16} weight="bold" aria-hidden="true" />
                <span>New Chat</span>
              </button>
            )}

            <button
              type="button"
              className="island-icon-btn is-square"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              title={theme === "light" ? "Dark Mode" : "Light Mode"}
            >
              {theme === "light" ? (
                <Moon size={16} weight="regular" aria-hidden="true" />
              ) : (
                <Sun size={16} weight="regular" aria-hidden="true" />
              )}
            </button>

            {viewer.authenticated ? (
              <button
                type="button"
                className="island-icon-btn"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
              >
                <SignOut size={15} weight="regular" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                className="island-cta-btn"
                onClick={() => window.location.assign("/api/auth/login?next=/")}
              >
                <SignIn size={15} weight="bold" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
        <span className="island-condensed-dot" aria-hidden="true" />
      </header>

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        conversations={convState.conversations}
        activeId={convState.activeId}
        busy={isBusy}
        progress={progress}
        onNewChat={startNewChat}
        onOpen={openConversation}
        onDelete={removeConversation}
        onDeleteAll={removeAllConversations}
      />

      {/* Main Workspace */}
      <main id="main-workspace" className="workspace-body">
        <section className={`chat-main${isHomeEmpty ? " is-empty" : ""}`}>
          <div className={`messages-container${isHomeEmpty ? " is-empty" : ""}`} id="chat-messages-list">
            {/* Minimalist Frameless Editorial Hero (Shown if no messages yet) */}
            {isHomeEmpty && (
              <section className="mb-hero-frameless" aria-label="Welcome to Minerva">
                <div className="mb-tile-hero-content">
                  <h2 className="mb-hero-headline">
                    <span className="mb-hero-italic">{heroGreeting || "\u00A0"}</span>
                    <span className="mb-hero-bold">
                      Get to know AIESEC brand identity with{" "}
                      <span className="minerva-glow-word">Minerva</span>
                    </span>
                  </h2>
                </div>
              </section>
            )}

            {/* Message Bubble Feed */}
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`message-row ${msg.role}`}
                id={`msg-${idx}`}
              >
                <div className="message-bubble">
                  {msg.role === "assistant" && msg.steps?.length > 0 && (
                    <AgentSteps steps={msg.steps} live={msg.isStreaming && !msg.content} />
                  )}
                  <div className="bubble-content">
                    {msg.role === "user" && msg.imagePreview && (
                      <img className="user-attachment" src={msg.imagePreview} alt="Attached design" />
                    )}
                    {msg.role === "user" && !msg.imagePreview && msg.hasImage && (
                      <span className="user-attachment-chip">
                        <ImageIcon size={13} weight="regular" /> Design image (not saved)
                      </span>
                    )}
                    {msg.role === "assistant"
                      ? msg.isStreaming && !msg.content && msg.steps?.length > 0
                        ? null
                        : renderFormattedContent(msg.content, msg.isStreaming)
                      : msg.content}
                  </div>

                  {/* Generative Actionable UI Widget / Slider Deck */}
                  {(() => {
                    const msgWidgets = msg.role === "assistant" ? getMessageWidgets(msg) : [];
                    if (msgWidgets.length === 0) return null;
                    return (
                      <div className="bubble-widget-container">
                        <WidgetDeckSlider
                          items={msgWidgets}
                          renderItem={(w, wIdx, deckNav) => (
                            <GenerativeWidget
                              key={`${convState.activeId || "live"}-${idx}-${w.type}-${wIdx}`}
                              widget={w}
                              onAsk={(t) => handleSendMessage(t)}
                              onWidgetStateChange={(nextParams) => updateMessageWidget(idx, wIdx, nextParams)}
                              deckNav={deckNav}
                            />
                          )}
                        />
                      </div>
                    );
                  })()}


                  {msg.role === "assistant" && commentFor === idx && (
                    <form
                      className="feedback-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendFeedback(idx, -1, commentText.trim() || null);
                        setCommentFor(null);
                      }}
                    >
                      <label htmlFor={`fb-${idx}`}>What could be better? (optional)</label>
                      <textarea
                        id={`fb-${idx}`}
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        maxLength={500}
                        rows={2}
                        placeholder="e.g., the answer missed details about official fonts"
                      />
                      <div className="feedback-actions">
                        <button type="button" className="draft-copy" onClick={() => setCommentFor(null)}>
                          Cancel
                        </button>
                        <button type="submit" className="history-new">
                          Send feedback
                        </button>
                      </div>
                    </form>
                  )}

                  {msg.role === "assistant" && (
                    <div className="message-footer">
                      {msg.source && (
                        <span className="source-badge">
                          {msg.isLive && <span className="live-dot" />}
                          {msg.source}
                        </span>
                      )}

                      {!msg.isStreaming && (
                        <div className="footer-actions">
                          <button
                            className="btn-ghost-action"
                            onClick={() => copyToClipboard(msg.content, idx)}
                            title="Copy Message"
                          >
                            {copiedIndex === idx ? (
                              <>
                                <Check size={13} weight="bold" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy size={13} weight="regular" /> Copy
                              </>
                            )}
                          </button>

                          <button
                            className="btn-ghost-action"
                            onClick={() => {
                              setCommentFor(null);
                              sendFeedback(idx, 1);
                            }}
                            style={{
                              color: msg.feedback?.rating === 1 ? "var(--aiesec-blue)" : undefined,
                            }}
                            title="Helpful Answer"
                            aria-pressed={msg.feedback?.rating === 1}
                          >
                            <ThumbsUp size={13} weight={msg.feedback?.rating === 1 ? "fill" : "regular"} />
                          </button>

                          <button
                            className="btn-ghost-action"
                            onClick={() => {
                              setCommentText(msg.feedback?.comment || "");
                              setCommentFor(commentFor === idx ? null : idx);
                            }}
                            style={{
                              color: msg.feedback?.rating === -1 ? "var(--aiesec-coral)" : undefined,
                            }}
                            title="Needs Improvement"
                            aria-pressed={msg.feedback?.rating === -1}
                          >
                            <ThumbsDown size={13} weight={msg.feedback?.rating === -1 ? "fill" : "regular"} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* Typing Loader with Stage Indicator */}
            {isLoading && (
              <div className="message-row assistant" aria-live="polite">
                <div className={`message-bubble typing-bubble ${agentSteps.length > 0 ? "typing-bubble-steps" : ""}`}>
                  {agentSteps.length > 0 ? (
                    <AgentSteps steps={agentSteps} live />
                  ) : (
                    <>
                      <div className="typing-dots" aria-hidden="true">
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                      </div>
                      {loadingStage && (
                        <span className="typing-stage" key={loadingStage}>
                          {loadingStage}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Double-Bezel Composer Dock */}
          <div className={`input-section${isHomeEmpty ? " is-centered" : ""}`}>
            <div className="input-box-wrapper">
              <div className="composer-anchor" ref={composerAnchorRef}>
                {IMAGE_UPLOAD_ENABLED && (attachment || preparingImage) && (
                  <div className="attach-preview">
                    {preparingImage ? (
                      <span className="attach-preparing">Preparing image...</span>
                    ) : (
                      <>
                        <img src={attachment.previewUrl} alt="" />
                        <span className="attach-text">
                          <span className="attach-name">{attachment.name}</span>
                          <span className="attach-note">Sent to AI provider for review, not stored.</span>
                        </span>
                        <button type="button" className="attach-remove" onClick={() => setAttachment(null)} title="Remove image">
                          <XIcon size={14} weight="bold" />
                        </button>
                      </>
                    )}
                  </div>
                )}

                {showQuickAsk && (
                  <div
                    className={`quick-ask-popover ${isHomeEmpty ? "is-below" : "is-above"}`}
                    role="region"
                    aria-label="Quick Ask suggestions"
                  >
                    <div className="quick-ask-head">
                      <span className="quick-ask-label">
                        {filterQuery
                          ? `QUICK ASK · ${flatQuickAskItems.length} ${flatQuickAskItems.length === 1 ? "MATCH" : "MATCHES"}`
                          : "QUICK ASK"}
                      </span>
                      <button
                        type="button"
                        className="quick-ask-esc"
                        onClick={() => {
                          setQuickAskOpen(false);
                          setQuickAskDismissed(true);
                          setActiveQuickIdx(-1);
                        }}
                      >
                        Esc to close
                      </button>
                    </div>

                    <div id="quick-ask-listbox" role="listbox" aria-label="Quick Ask suggestions" className="quick-ask-list">
                      {(filterQuery ? flatQuickAskItems : primaryQuickItems).map((item, idx) => (
                        <button
                          key={`qa-${idx}-${item.title}`}
                          id={`quick-ask-opt-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={activeQuickIdx === idx}
                          className={`quick-ask-option${activeQuickIdx === idx ? " is-active" : ""}`}
                          onMouseEnter={() => setActiveQuickIdx(idx)}
                          onClick={() => selectQuickAsk(item)}
                        >
                          <span className="quick-ask-option-main">
                            <span className="quick-ask-option-title">{item.title}</span>
                            {filterQuery && (
                              <span className="quick-ask-option-preview">{item.prompt}</span>
                            )}
                          </span>
                          <span className="quick-ask-option-meta">
                            {item.category && <span className="quick-ask-option-cat">{item.category}</span>}
                            <ArrowUpRight size={14} weight="bold" className="quick-ask-option-arrow" aria-hidden="true" />
                          </span>
                        </button>
                      ))}

                      {!filterQuery && roleStarters.length > 0 && (
                        <>
                          <div className="quick-ask-divider" role="presentation">
                            <span>Role Shortcuts</span>
                          </div>
                          {roleStarters.map((item, rIdx) => {
                            const optIdx = primaryQuickItems.length + rIdx;
                            return (
                              <button
                                key={`qa-role-${rIdx}-${item.title}`}
                                id={`quick-ask-opt-${optIdx}`}
                                type="button"
                                role="option"
                                aria-selected={activeQuickIdx === optIdx}
                                className={`quick-ask-option${activeQuickIdx === optIdx ? " is-active" : ""}`}
                                onMouseEnter={() => setActiveQuickIdx(optIdx)}
                                onClick={() => selectQuickAsk(item)}
                              >
                                <span className="quick-ask-option-main">
                                  <span className="quick-ask-option-title">{item.title}</span>
                                </span>
                                <span className="quick-ask-option-meta">
                                  {item.category && <span className="quick-ask-option-cat">{item.category}</span>}
                                  <ArrowUpRight size={14} weight="bold" className="quick-ask-option-arrow" aria-hidden="true" />
                                </span>
                              </button>
                            );
                          })}
                        </>
                      )}
                    </div>

                    <div className="quick-ask-foot" aria-hidden="true">
                      <span>Up/Down Navigate</span>
                      <span>·</span>
                      <span>Enter Select</span>
                      <span>·</span>
                      <span>Esc Dismiss</span>
                    </div>
                  </div>
                )}

                <div className="input-bezel-shell">
                  <div className="input-pill-container">
                    {IMAGE_UPLOAD_ENABLED && (
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        hidden
                        onChange={handlePickImage}
                      />
                    )}
                    <div className="composer-tools-group">
                      {IMAGE_UPLOAD_ENABLED && (
                        <button
                          type="button"
                          className="btn-attach"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isBusy || preparingImage}
                          title="Attach design for review"
                          aria-label="Attach design image"
                        >
                          <ImageSquare size={19} weight="regular" />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn-quick-ask${showQuickAsk ? " is-active" : ""}`}
                        onClick={() => {
                          if (showQuickAsk) {
                            setQuickAskOpen(false);
                            setQuickAskDismissed(true);
                            setActiveQuickIdx(-1);
                          } else {
                            setQuickAskOpen(true);
                            setQuickAskDismissed(false);
                            setActiveQuickIdx(-1);
                            textareaRef.current?.focus();
                          }
                        }}
                        disabled={isBusy || preparingImage}
                        title="Quick Ask suggestions (/)"
                        aria-label="Toggle Quick Ask suggestions"
                        aria-expanded={showQuickAsk}
                        aria-controls="quick-ask-listbox"
                      >
                        <Sparkle size={18} weight={showQuickAsk ? "fill" : "regular"} aria-hidden="true" />
                      </button>
                    </div>
                    <span className="composer-tools-divider" aria-hidden="true" />
                    <textarea
                      ref={textareaRef}
                      className="chat-textarea"
                      placeholder="Ask brand rules, HEX, or CTAs..."
                      value={input}
                      onFocus={() => {
                        if (isHomeEmpty && !quickAskDismissed) setQuickAskOpen(true);
                      }}
                      onChange={handleTextareaChange}
                      onKeyDown={handleKeyDown}
                      rows={1}
                      maxLength={1000}
                      id="chat-input-textarea"
                      role="combobox"
                      aria-expanded={showQuickAsk}
                      aria-controls="quick-ask-listbox"
                      aria-autocomplete="list"
                      aria-activedescendant={
                        showQuickAsk && activeQuickIdx >= 0 ? `quick-ask-opt-${activeQuickIdx}` : undefined
                      }
                    />
                    <button
                      className="btn-send"
                      onClick={() => handleSendMessage()}
                      disabled={(!input.trim() && !attachment) || isBusy || preparingImage}
                      id="btn-send-message"
                      title="Send Question"
                      aria-label="Send message"
                    >
                      <PaperPlaneTilt size={18} weight="fill" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

      </main>

      {/* Floating Toast Notification */}
      {toast && (
        <div className="toast-notice" id="app-toast" role="status">
          <Sparkle size={15} weight="fill" color="var(--brand-daffodil)" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
