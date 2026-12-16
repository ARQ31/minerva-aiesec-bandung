"use client";

import { useIslandCondense } from "../lib/use-island-condense";

export function PortalDockHeader({ children }) {
  const { islandClassName, islandProps } = useIslandCondense();
  return (
    <header className={`app-header portal-dock ${islandClassName}`} {...islandProps}>
      {children}
    </header>
  );
}
