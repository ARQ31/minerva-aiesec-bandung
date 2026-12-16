// Splits extracted PDF pages into search chunks. Bigger than the old Langflow
// chunks (~500 chars), so each chunk carries enough context to be found and
// to answer from. Self-contained so scripts/ can import it with Node.

export const CHUNK_TARGET = 1200;
export const CHUNK_OVERLAP = 200;

export function cleanText(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .replace(/<!--\s*image\s*-->/gi, " ")
    .replace(/(\w)-\n(\w)/g, "$1$2") // words hyphenated across lines
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Splits text into pieces <= max chars, preferring paragraph, then sentence,
// then word boundaries.
function splitLong(text, max) {
  if (text.length <= max) return [text];
  const out = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf("\n"));
    if (cut < max * 0.5) cut = window.lastIndexOf(" ");
    if (cut < max * 0.3) cut = max;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}

// pages: [{ page, text }] -> [{ index, page, content }]
export function chunkPages(pages, { target = CHUNK_TARGET, overlap = CHUNK_OVERLAP } = {}) {
  const pieces = [];
  for (const p of pages) {
    const text = cleanText(p.text);
    if (!text) continue;
    for (const para of text.split(/\n{2,}/)) {
      for (const piece of splitLong(para.trim(), target)) {
        if (piece) pieces.push({ page: p.page, text: piece });
      }
    }
  }

  const chunks = [];
  let current = null;
  const flush = () => {
    if (current && current.content.replace(/[^\p{L}\p{N}]/gu, "").length >= 40) {
      chunks.push({ index: chunks.length, page: current.page, content: current.content });
    }
  };
  for (const piece of pieces) {
    if (!current) {
      current = { page: piece.page, content: piece.text };
    } else if (current.content.length + 1 + piece.text.length <= target) {
      current.content += `\n${piece.text}`;
    } else {
      flush();
      // Carry the end of the previous chunk over, so text cut at a boundary
      // still appears whole in one chunk.
      const tail = current.content.slice(-overlap);
      const start = tail.indexOf(" ");
      current = { page: piece.page, content: `${start >= 0 ? tail.slice(start + 1) : tail}\n${piece.text}` };
    }
  }
  flush();
  return chunks;
}

// Pages whose extracted text is too short are image-only (slides, posters).
export const needsOcr = (text) => cleanText(text).replace(/[^\p{L}\p{N}]/gu, "").length < 40;
