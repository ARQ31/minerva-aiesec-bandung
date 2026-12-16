"use client";

import { useEffect, useRef, useState } from "react";

// Ultra-slim 2px top progress bar. Activates via CSS for any pending Server
// Action form ([data-pending="true"]) and via click detection for internal
// Next.js Link navigations between portal routes / filters.
export function PortalNavProgress({ routeKey = "" }) {
  const [navigating, setNavigating] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    setNavigating(false);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [routeKey]);

  useEffect(() => {
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target?.closest?.("a[href]");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href") || "";
      if (!href.startsWith("/") || href.startsWith("/api/")) return;
      try {
        const next = new URL(href, window.location.origin);
        if (next.pathname === window.location.pathname && next.search === window.location.search) {
          return;
        }
      } catch {
        return;
      }
      setNavigating(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setNavigating(false), 8000);
    };

    const onPopState = () => setNavigating(false);
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPopState);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div
      className={`portal-progress-bar${navigating ? " is-active" : ""}`}
      aria-hidden="true"
    />
  );
}
