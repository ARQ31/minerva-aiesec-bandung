"use client";

import { useIslandCondense } from "../lib/use-island-condense";

export function PortalDockHeader({ children, className = "" }) {
  const { islandClassName, islandProps } = useIslandCondense();
  return (
    <header
      className={`app-header portal-dock ${islandClassName}${className ? ` ${className}` : ""}`}
      {...islandProps}
    >
      {children}
    </header>
  );
}
