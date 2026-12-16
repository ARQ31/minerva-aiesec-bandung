"use client";

import { createPortal } from "react-dom";
import { CaretDown } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { SignOut } from "@phosphor-icons/react/dist/ssr/SignOut";
import { useAnchoredPopover } from "../lib/use-anchored-popover";

/**
 * Formats an email address into a compact human-readable username for the
 * header trigger (e.g. "ariq.marwan2004@gmail.com" -> "Ariq Marwan") while
 * leaving the full address inside the dropdown popover.
 */
export function formatAccountDisplayName(email) {
  const raw = String(email || "").trim();
  if (!raw) return "";
  const atIdx = raw.indexOf("@");
  const local = (atIdx > 0 ? raw.slice(0, atIdx) : raw).split("+")[0];
  const words = local
    .split(/[._-]+/)
    .map((part) => part.replace(/\d+$/g, ""))
    .filter((part) => /[a-zA-Z]/.test(part))
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase());
  return words.length > 0 ? words.join(" ") : local;
}

/**
 * Signed-in account trigger anchored at the right edge of the Dynamic Island
 * header; opens a portal popover with full email and Sign Out action so island
 * overflow constraints never clip the menu.
 */
export function AccountMenu({ email, onSignOut = null, logoutNext = "/" }) {
  const { open, setOpen, triggerRef, menuRef, menuId, coords } = useAnchoredPopover({
    align: "right",
    estimatedWidth: 240,
  });

  if (!email) return null;
  const displayName = formatAccountDisplayName(email);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`portal-account-pill is-trigger${open ? " is-open" : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${email}`}
        title={email}
      >
        <span className="portal-account-dot" aria-hidden="true" />
        <span className="portal-account-email">{displayName}</span>
        <CaretDown size={12} weight="bold" className="account-menu-caret" aria-hidden="true" />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Account options"
            className="account-menu-popover"
            style={{ top: `${coords.top}px`, right: `${coords.right}px` }}
          >
            <div className="account-menu-identity">
              <span className="account-menu-kicker">Signed in as</span>
              <strong className="account-menu-email">{email}</strong>
            </div>
            <div className="account-menu-sep" role="separator" />
            {typeof onSignOut === "function" ? (
              <button
                type="button"
                role="menuitem"
                className="account-menu-signout"
                onClick={() => {
                  setOpen(false);
                  onSignOut();
                }}
              >
                <SignOut size={14} weight="bold" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            ) : (
              <form
                action={`/api/auth/logout?next=${encodeURIComponent(logoutNext)}`}
                method="post"
                onSubmit={() => setOpen(false)}
              >
                <button type="submit" role="menuitem" className="account-menu-signout">
                  <SignOut size={14} weight="bold" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </form>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
