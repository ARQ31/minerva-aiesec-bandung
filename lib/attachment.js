// Validates an image the browser attaches for design review. The browser
// resizes to <= 1280px JPEG first; this is the server-side gate.
import { sanitizePalette } from "./design-check";

// ~1MB of image bytes once decoded.
export const MAX_IMAGE_CHARS = 1_400_000;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

// Returns { ok: true, attachment } | { ok: false, error } | { ok: true, attachment: null } (none sent).
export function validateAttachment(raw) {
  if (raw === undefined || raw === null) return { ok: true, attachment: null };
  if (typeof raw !== "object") return { ok: false, error: "Invalid attachment." };
  const { dataUrl, palette, name } = raw;
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_IMAGE_CHARS) {
    return { ok: false, error: "Image is too large or invalid (max ~1MB)." };
  }
  const m = dataUrl.match(DATA_URL);
  if (!m) return { ok: false, error: "Image format must be JPG, PNG, or WebP." };
  return {
    ok: true,
    attachment: {
      dataUrl,
      mime: `image/${m[1]}`,
      palette: sanitizePalette(palette),
      name: typeof name === "string" ? name.slice(0, 80) : "design",
    },
  };
}
