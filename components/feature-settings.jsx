"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { InfoTip } from "./info-tip";

function ToggleButton({ checked, label }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={pending}
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
      className={`learning-switch${checked ? " is-on" : ""}`}
    >
      <span className="learning-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function FeatureSettings({ imageUploadEnabled = false, toggleImageUploadAction }) {
  const [enabled, setEnabled] = useState(Boolean(imageUploadEnabled));
  const [notice, setNotice] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    setEnabled(Boolean(imageUploadEnabled));
  }, [imageUploadEnabled]);

  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!notice?.ok) return undefined;
    const id = notice.id;
    timerRef.current = window.setTimeout(() => {
      setNotice((prev) => (prev?.id === id ? null : prev));
    }, 5000);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [notice]);

  const handleToggle = toggleImageUploadAction
    ? async (formData) => {
        try {
          const res = await toggleImageUploadAction(formData);
          if (!res) return;
          if (res.ok) {
            setEnabled(Boolean(res.enabled));
            setNotice({ ok: true, text: res.message, id: Date.now() });
          } else {
            setNotice({ ok: false, text: res.error || "Failed to update setting.", id: Date.now() });
          }
        } catch {
          setNotice({ ok: false, text: "Something went wrong. Please try again.", id: Date.now() });
        }
      }
    : undefined;

  return (
    <section className="admin-panel" aria-label="Chat Features">
      <div className="admin-panel-head">
        <div className="portal-heading-with-tip">
          <h2>Chat Features</h2>
          <InfoTip
            label="About Chat Features"
            text="Control optional capabilities shown in the web chat composer. Changes take effect on reload and are enforced server-side."
          />
        </div>
      </div>

      <div className="learning-control-shell">
        <div className="learning-control-core">
          <div className="learning-control-capture">
            <div className="learning-control-copy">
              <div className="learning-control-title-row">
                <span
                  className={`learning-status-dot${enabled ? " is-on" : ""}`}
                  aria-hidden="true"
                />
                <span className="learning-control-label">Design image upload</span>
                <span className="learning-control-label">|</span>
                <p className="learning-control-sub">
                  {enabled
                    ? "Active · attach button is visible in chat composer"
                    : "Hidden · attach button is off and uploads are blocked"}
                </p>
              </div>
            </div>
            {handleToggle && (
              <form action={handleToggle} className="learning-switch-form">
                <input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
                <ToggleButton
                  checked={enabled}
                  label={enabled ? "Disable design image upload" : "Enable design image upload"}
                />
              </form>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <p
          key={notice.id}
          className={`portal-notice ${notice.ok ? "portal-ok" : "portal-err"}`}
          role={notice.ok ? "status" : "alert"}
        >
          {notice.text}
        </p>
      )}
    </section>
  );
}
