"use client";

import { useEffect, useId, useRef, useState } from "react";

export const INFO_TIP_HOVER_DELAY_MS = 500;

// Reusable "?" toggletip: opens after 500ms pointer dwell or instant focus/tap,
// hoverable over its own popup, and dismissible via click, Escape, or outside tap.
export function InfoTip({ label, text }) {
  const tipId = useId();
  const wrapRef = useRef(null);
  const hoverTimerRef = useRef(null);
  const pointerDownRef = useRef(false);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const open = !dismissed && (pinned || hovered || focused);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => clearHoverTimer, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        clearHoverTimer();
        setPinned(false);
        setHovered(false);
        setFocused(false);
        setDismissed(true);
      }
    };
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        clearHoverTimer();
        setPinned(false);
        setHovered(false);
        setFocused(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className="info-tip"
      onMouseEnter={() => {
        clearHoverTimer();
        setDismissed(false);
        hoverTimerRef.current = window.setTimeout(() => {
          hoverTimerRef.current = null;
          setHovered(true);
        }, INFO_TIP_HOVER_DELAY_MS);
      }}
      onMouseLeave={() => {
        clearHoverTimer();
        setHovered(false);
        setDismissed(false);
      }}
    >
      <button
        type="button"
        className="info-tip-btn"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={tipId}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onClick={() => {
          pointerDownRef.current = false;
          clearHoverTimer();
          if (open) {
            setPinned(false);
            setHovered(false);
            setFocused(false);
            setDismissed(true);
          } else {
            setDismissed(false);
            setPinned(true);
          }
        }}
        onFocus={() => {
          if (pointerDownRef.current) {
            pointerDownRef.current = false;
            return;
          }
          setDismissed(false);
          setFocused(true);
        }}
        onBlur={() => {
          pointerDownRef.current = false;
          setFocused(false);
          setDismissed(false);
        }}
      >
        ?
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={`info-tip-popup${open ? " is-open" : ""}`}
      >
        {text}
      </span>
    </span>
  );
}
