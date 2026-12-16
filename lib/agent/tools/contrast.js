// WCAG 2.x contrast checker. Accepts HEX codes or brand color names
// ("AIESEC Blue", "dark grey", "white"), so probies can ask in their own words.
import { BRAND_COLORS } from "../../brand-data";

const NAMED = { white: "#FFFFFF", putih: "#FFFFFF", black: "#000000", hitam: "#000000" };
// Indonesian & shorthand color words -> words used in official BlueBook color names.
const ALIASES = {
  kuning: "yellow",
  biru: "blue",
  ungu: "purple",
  merah: "red",
  oranye: "orange",
  oren: "orange",
  hijau: "green",
  cyan: "cyan",
  toska: "cyan",
  abu: "grey",
  gray: "grey",
  gelap: "dark",
};

export function resolveColor(input) {
  const raw = String(input || "").trim();
  const hex = raw.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const value = `#${h.toUpperCase()}`;
    const brand = BRAND_COLORS.find((c) => c.hex.toUpperCase() === value);
    return { hex: value, name: brand?.name || null };
  }

  // Normalize multi-word phrases (e.g. "abu tua" -> "dark grey", "biru muda" -> "blue") before word matching.
  const q = raw
    .toLowerCase()
    .replace(/\b(abu[\s-]*abu\s*tua|abu\s*tua|abu\s*gelap)\b/g, "dark grey")
    .replace(/\b(abu[\s-]*abu\s*muda|abu\s*muda|abu\s*terang)\b/g, "light grey")
    .replace(/\b(off[\s-]*white)\b/g, "off-white");
  if (NAMED[q]) return { hex: NAMED[q], name: q === "putih" ? "white" : q === "hitam" ? "black" : q };

  // Match brand names by their words, e.g. "blue", "dark grey", "yellow", "bright red".
  const words = q
    .split(/\s+/)
    .filter((w) => w && w !== "aiesec" && w !== "warna")
    .map((w) => ALIASES[w] || w);
  const brand = BRAND_COLORS.find((c) => {
    const name = c.name.toLowerCase();
    return words.length > 0 && words.every((w) => name.includes(w));
  });
  return brand ? { hex: brand.hex.toUpperCase(), name: brand.name } : null;
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA, hexB) {
  const [l1, l2] = [luminance(hexA), luminance(hexB)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

export function checkContrast({ foreground, background }) {
  const fg = resolveColor(foreground);
  const bg = resolveColor(background);
  if (!fg || !bg) {
    return {
      error: `Unrecognized color: ${!fg ? foreground : background}. Use a HEX code (e.g. #037EF3) or an official brand color name.`,
    };
  }

  const ratio = contrastRatio(fg.hex, bg.hex);
  const result = {
    foreground: fg,
    background: bg,
    ratio: Number(ratio.toFixed(2)),
    passes: {
      normalTextAA: ratio >= 4.5,
      normalTextAAA: ratio >= 7,
      largeTextAA: ratio >= 3,
      largeTextAAA: ratio >= 4.5,
    },
  };

  // If normal text fails, suggest the brand colors (plus white/black) that pass on this background.
  if (!result.passes.normalTextAA) {
    const candidates = [
      ...BRAND_COLORS.map((c) => ({ name: c.name, hex: c.hex.toUpperCase() })),
      { name: "white", hex: "#FFFFFF" },
      { name: "black", hex: "#000000" },
    ];
    result.betterForegrounds = candidates
      .map((c) => ({ ...c, ratio: Number(contrastRatio(c.hex, bg.hex).toFixed(2)) }))
      .filter((c) => c.ratio >= 4.5)
      .sort((a, b) => b.ratio - a.ratio)
      .slice(0, 3);
  }
  return result;
}
