"use client";

import { useEffect, useRef, useState } from "react";
import { Check, X, Warning } from "@phosphor-icons/react";

const TRANSIENT_PARAMS = ["ok", "e", "a", "n", "c", "error", "lok", "le", "lc", "lm", "ld"];

export function PortalNoticeBar({ okMessage, errMessage, noticeKey = null, floating = false }) {
  const [dismissedKey, setDismissedKey] = useState(null);
  const timerRef = useRef(null);
  const activeKey = errMessage
    ? `err:${noticeKey ?? ""}:${errMessage}`
    : okMessage
      ? `ok:${noticeKey ?? ""}:${okMessage}`
      : null;

  useEffect(() => {
    if (floating || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    let changed = false;
    for (const k of TRANSIENT_PARAMS) {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k);
        changed = true;
      }
    }
    if (changed) {
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, [activeKey, floating]);

  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!okMessage || errMessage || !activeKey) return undefined;
    const key = activeKey;
    timerRef.current = window.setTimeout(() => {
      setDismissedKey(key);
    }, 6000);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [activeKey, okMessage, errMessage]);

  if (!activeKey || dismissedKey === activeKey) return null;

  const isError = Boolean(errMessage);
  const notice = (
    <div
      key={activeKey}
      className={`portal-notice ${isError ? "portal-err" : "portal-ok"}`}
      role={isError ? "alert" : "status"}
    >
      {isError ? <Warning size={15} weight="bold" aria-hidden="true" /> : <Check size={15} weight="bold" aria-hidden="true" />}
      <span className="portal-notice-text">{errMessage || okMessage}</span>
      <button
        type="button"
        className="portal-notice-close"
        onClick={() => setDismissedKey(activeKey)}
        aria-label="Dismiss notification"
      >
        <X size={14} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );

  if (floating) {
    return <div className="portal-toast-anchor">{notice}</div>;
  }
  return notice;
}
