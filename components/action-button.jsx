"use client";

import { useFormStatus } from "react-dom";

// Submit button wired to React useFormStatus: shows an inline hairline spinner
// and pending text, locks double-submits, and exposes data-pending="true" so
// the parent card and top progress bar respond via CSS without extra state.
export function ActionButton({
  label,
  pendingLabel = "Memproses...",
  icon = null,
  iconOnly = false,
  className = "",
  disabled = false,
  title,
  ariaLabel,
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={disabled || pending}
      data-pending={pending ? "true" : undefined}
      aria-busy={pending || undefined}
      aria-label={ariaLabel}
      title={title}
    >
      {pending ? (
        <span className={`portal-spinner${iconOnly ? " is-sm" : ""}`} aria-hidden="true" />
      ) : (
        icon
      )}
      {!iconOnly && <span>{pending ? pendingLabel : label}</span>}
    </button>
  );
}
