"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * Coordinates a portal-rendered popover anchored below its trigger button,
 * clamped safely inside the viewport with Escape and outside-tap dismissal.
 */
export function useAnchoredPopover({ align = "right", estimatedWidth = 228 } = {}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 64, right: 16, left: 16 });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const top = Math.round(rect.bottom + 8);
    if (align === "left") {
      const maxLeft = Math.max(8, vw - estimatedWidth - 8);
      setCoords({
        top,
        left: Math.max(8, Math.min(Math.round(rect.left), maxLeft)),
        right: 16,
      });
    } else {
      const maxRight = Math.max(8, vw - estimatedWidth - 8);
      setCoords({
        top,
        right: Math.max(8, Math.min(Math.round(vw - rect.right), maxRight)),
        left: 16,
      });
    }
  }, [align, estimatedWidth]);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();

    const handlePointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };

    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, updatePosition]);

  return { open, setOpen, triggerRef, menuRef, menuId, coords };
}
