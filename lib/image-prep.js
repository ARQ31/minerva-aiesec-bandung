// Browser-side image preparation for design review: shrink the upload to a
// JPEG the server accepts, and extract its main colors for the palette check.

export const MAX_SIDE = 1280;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

// Main colors from RGBA pixel data: bucket by 4 bits per channel, average each
// bucket, return the top `max` as [{ hex, share }]. Transparent pixels are skipped.
export function extractPalette(rgba, max = 6) {
  const buckets = new Map();
  let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    e.r += r;
    e.g += g;
    e.b += b;
    e.n++;
    buckets.set(key, e);
    total++;
  }
  if (!total) return [];
  const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
  return [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((e) => ({
      hex: `#${hex(e.r / e.n)}${hex(e.g / e.n)}${hex(e.b / e.n)}`.toUpperCase(),
      share: Number((e.n / total).toFixed(3)),
    }));
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image could not be read."));
    };
    img.src = url;
  });
}

// Returns { dataUrl, palette, name, previewUrl }.
export async function prepareImage(file) {
  if (!ACCEPTED.includes(file.type)) throw new Error("Format must be JPG, PNG, or WebP.");
  if (file.size > MAX_FILE_BYTES) throw new Error("Maximum file size is 10MB.");
  const img = await loadImage(file);

  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  // White behind transparent PNGs so JPEG doesn't turn them black.
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  if (dataUrl.length > 1_300_000) dataUrl = canvas.toDataURL("image/jpeg", 0.6);
  if (dataUrl.length > 1_300_000) throw new Error("Image is too detailed. Try resizing it smaller first.");

  const small = document.createElement("canvas");
  small.width = 64;
  small.height = Math.max(1, Math.round((64 * h) / w));
  const sctx = small.getContext("2d");
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  const palette = extractPalette(sctx.getImageData(0, 0, small.width, small.height).data);

  return { dataUrl, palette, name: file.name.slice(0, 80), previewUrl: dataUrl };
}
