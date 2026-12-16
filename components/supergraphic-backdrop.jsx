"use client";

import { useEffect, useRef } from "react";

// Decorative Parahyangan-style supergraphic layer. The source assets are
// white silhouettes, so each piece is used as a CSS mask and filled with a
// palette color. Pieces bleed off the viewport edges; the center reading lane
// is faded in CSS so body text never sits on a full-strength shape.
const PIECES = ["tl", "tr", "br", "bl"];
const MAX_SCROLL = 1600;

export function SupergraphicBackdrop({ className = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || typeof window === "undefined") return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;

    let frame = 0;
    let latest = 0;
    const apply = () => {
      frame = 0;
      root.style.setProperty("--sg-scroll", String(Math.min(latest, MAX_SCROLL)));
    };
    // The page can scroll on the window or on <body> (html and body both clip
    // overflow-x), so listen in the capture phase and only react to those two.
    const onScroll = (event) => {
      const target = event.target;
      if (target === document || target === document.documentElement) {
        latest = window.scrollY || document.documentElement.scrollTop || 0;
      } else if (target === document.body) {
        latest = document.body.scrollTop || 0;
      } else {
        return;
      }
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className={`sg-backdrop ${className}`.trim()} aria-hidden="true">
      {PIECES.map((id) => (
        <span key={id} className={`sg-piece sg-piece-${id}`} />
      ))}
      <span className="sg-grain" />
    </div>
  );
}
