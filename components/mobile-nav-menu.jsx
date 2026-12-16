"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { List } from "@phosphor-icons/react/dist/ssr/List";
import { useAnchoredPopover } from "../lib/use-anchored-popover";

/**
 * Compact labeled navigation menu trigger shown below 768px when multi-link
 * Chat or Portal headers would otherwise crowd narrow viewports.
 */
export function MobileNavMenu({ items = [] }) {
  const { open, setOpen, triggerRef, menuRef, menuId, coords } = useAnchoredPopover({
    align: "left",
    estimatedWidth: 224,
  });

  const visibleItems = Array.isArray(items) ? items.filter(Boolean) : [];
  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`mobile-nav-trigger${open ? " is-open" : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="Open navigation menu"
      >
        <List size={15} weight="bold" aria-hidden="true" />
        <span>Menu</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Navigation menu"
            className="mobile-nav-popover"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          >
            {visibleItems.map((item) => {
              const itemKey = item.key || item.href || item.label;
              const cls = `mobile-nav-item${item.active ? " is-active" : ""}`;
              if (item.href) {
                return (
                  <Link
                    key={itemKey}
                    href={item.href}
                    role="menuitem"
                    aria-current={item.active ? "page" : undefined}
                    className={cls}
                    onClick={() => setOpen(false)}
                  >
                    {item.label}
                  </Link>
                );
              }
              return (
                <button
                  key={itemKey}
                  type="button"
                  role="menuitem"
                  className={cls}
                  onClick={() => {
                    setOpen(false);
                    item.onClick?.();
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
