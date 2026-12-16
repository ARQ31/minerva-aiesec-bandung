"use client";

import { useState, useEffect, useCallback, useRef } from "react";

const TOP_RESET_Y = 72;
const CONDENSE_MIN_Y = 108;
const DOWN_DELTA = 8;
const UP_DELTA = -14;

function readScrollY(target) {
  if (typeof window === "undefined") return 0;
  if (target && target !== document && target !== document.documentElement && target !== document.body) {
    return null;
  }
  return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

// Hybrid Dynamic Island controller:
// - Expanded compact capsule near the top of the page or when scrolling up.
// - Condenses into a minimal brand pill when scrolling down past CONDENSE_MIN_Y.
// - Expands immediately on mouse hover, keyboard focus, or touch tap.
export function useIslandCondense() {
  const [condensed, setCondensed] = useState(false);
  const [peekOpen, setPeekOpen] = useState(false);
  const pointerIsMouseRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    let lastY = readScrollY(document) || 0;
    let frame = 0;
    let latestY = lastY;

    const update = () => {
      frame = 0;
      const delta = latestY - lastY;
      lastY = latestY;

      if (latestY <= TOP_RESET_Y) {
        setCondensed(false);
        setPeekOpen(false);
      } else if (latestY >= CONDENSE_MIN_Y && delta >= DOWN_DELTA) {
        setCondensed(true);
        setPeekOpen(false);
      } else if (delta <= UP_DELTA) {
        setCondensed(false);
        setPeekOpen(false);
      }
    };

    const onScroll = (event) => {
      const y = readScrollY(event.target);
      if (y === null) return;
      latestY = y;
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const onPointerEnter = useCallback((event) => {
    if (event.pointerType === "mouse") {
      pointerIsMouseRef.current = true;
    }
  }, []);

  const onPointerDown = useCallback((event) => {
    pointerIsMouseRef.current = event.pointerType === "mouse";
  }, []);

  // On touch devices (no hover), the first tap on the condensed mini-island
  // expands it instead of navigating away via the logo link.
  const onClickCapture = useCallback(
    (event) => {
      if (condensed && !peekOpen && !pointerIsMouseRef.current) {
        event.preventDefault();
        event.stopPropagation();
        setPeekOpen(true);
      }
    },
    [condensed, peekOpen]
  );

  return {
    islandClassName: `is-island${condensed ? " is-condensed" : ""}${peekOpen ? " is-peek" : ""}`,
    islandProps: {
      onPointerEnter,
      onPointerDown,
      onClickCapture,
    },
  };
}
