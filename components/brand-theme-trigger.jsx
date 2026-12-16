"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MinervaWordmark } from "./minerva-logo";
import { useTheme } from "../lib/use-theme";

/**
 * Interactive MINERVA wordmark that toggles Light/Dark theme directly and
 * announces the action via a crisp portal tooltip on desktop cursor hover or
 * keyboard focus.
 */
export function BrandThemeTrigger({ className = "portal-brand-link" }) {
  const [theme, toggleTheme] = useTheme("light");
  const [mounted, setMounted] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [coords, setCoords] = useState({ top: 64, left: 16 });
  const triggerRef = useRef(null);
  const hoverTimerRef = useRef(null);
  const pointerDownRef = useRef(false);
  const tipId = useId();

  useEffect(() => {
    setMounted(true);
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const isDark = mounted && theme === "dark";
  const tipText = isDark ? "Switch to Light mode" : "Switch to Dark mode";
  const tipOpen = hovered || focused;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    setCoords({
      top: Math.round(rect.bottom + 10),
      left: Math.max(8, Math.round(rect.left)),
    });
  }, []);

  useEffect(() => {
    if (!tipOpen) return undefined;
    updatePosition();

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setHovered(false);
        setFocused(false);
      }
    };

    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tipOpen, updatePosition]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`brand-theme-trigger ${className}`.trim()}
        onClick={() => {
          pointerDownRef.current = false;
          toggleTheme();
        }}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === "touch") return;
          if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
          hoverTimerRef.current = window.setTimeout(() => {
            hoverTimerRef.current = null;
            setHovered(true);
          }, 120);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "touch") return;
          if (hoverTimerRef.current !== null) {
            window.clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = null;
          }
          setHovered(false);
        }}
        onFocus={() => {
          if (pointerDownRef.current) {
            pointerDownRef.current = false;
            return;
          }
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        aria-label={tipText}
        aria-pressed={isDark}
        aria-describedby={tipOpen ? tipId : undefined}
      >
        <MinervaWordmark size="sm" showMark={false} />
      </button>

      {tipOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={tipId}
            role="tooltip"
            className="brand-theme-tooltip"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          >
            {tipText}
          </div>,
          document.body
        )}
    </>
  );
}
