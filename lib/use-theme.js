"use client";

import { useState, useEffect } from "react";

export const THEME_KEY = "aiesec_buddy_theme";

// Manages light/dark theme state synced with localStorage and document[data-theme].
export function useTheme(defaultTheme = "light") {
  const [theme, setTheme] = useState(defaultTheme);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY) || defaultTheme;
      setTheme(savedTheme);
      document.documentElement.setAttribute("data-theme", savedTheme);
    } catch {}
  }, [defaultTheme]);

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    try {
      localStorage.setItem(THEME_KEY, nextTheme);
    } catch {}
  };

  return [theme, toggleTheme];
}
