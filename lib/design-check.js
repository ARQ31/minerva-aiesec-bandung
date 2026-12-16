// Deterministic part of the design review: matches the image's main colors
// (extracted in the browser) to the official palette with CIE76 delta E.
import { BRAND_COLORS } from "./brand-data";

// White and black are always allowed (text, logo variants, backgrounds).
const NEUTRALS = [
  { name: "White", hex: "#FFFFFF" },
  { name: "Black", hex: "#000000" },
];
export const PALETTE = [...BRAND_COLORS.map((c) => ({ name: c.name, hex: c.hex.toUpperCase() })), ...NEUTRALS];

// delta E below this counts as "this brand color" (about "same color at a glance").
export const MATCH_DELTA_E = 12;
// Colors covering less of the image than this are ignored (anti-aliasing, noise).
export const MIN_SHARE = 0.04;

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function rgbToLab([r, g, b]) {
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

export function deltaE(hexA, hexB) {
  const a = rgbToLab(hexToRgb(hexA));
  const b = rgbToLab(hexToRgb(hexB));
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function nearestBrandColor(hex) {
  let best = null;
  for (const c of PALETTE) {
    const d = deltaE(hex, c.hex);
    if (!best || d < best.deltaE) best = { ...c, deltaE: d };
  }
  return { name: best.name, hex: best.hex, deltaE: Number(best.deltaE.toFixed(1)) };
}

const HEX = /^#[0-9A-F]{6}$/;

// palette: [{ hex, share }] from the browser (untrusted: validated here).
export function sanitizePalette(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p.hex === "string" && HEX.test(p.hex.toUpperCase()) && Number.isFinite(p.share))
    .map((p) => ({ hex: p.hex.toUpperCase(), share: Math.min(1, Math.max(0, p.share)) }))
    .slice(0, 8);
}

export function checkPalette(rawPalette) {
  const palette = sanitizePalette(rawPalette).filter((p) => p.share >= MIN_SHARE);
  const colors = palette.map((p) => {
    const nearest = nearestBrandColor(p.hex);
    return {
      hex: p.hex,
      share: Number(p.share.toFixed(2)),
      nearest: nearest.name,
      nearestHex: nearest.hex,
      deltaE: nearest.deltaE,
      onBrand: nearest.deltaE <= MATCH_DELTA_E,
    };
  });
  const offBrandShare = colors.filter((c) => !c.onBrand).reduce((n, c) => n + c.share, 0);
  return {
    colors,
    brandColorsUsed: [...new Set(colors.filter((c) => c.onBrand).map((c) => c.nearest))],
    offBrandShare: Number(offBrandShare.toFixed(2)),
    note: "Off-brand colors can come from photos; judge them only for graphic elements, text and backgrounds.",
  };
}
