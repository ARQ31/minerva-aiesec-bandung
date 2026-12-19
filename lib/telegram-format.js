// Pure Markdown -> Telegram HTML converter, safe HTML splitter, and widget text fallbacks.
// Telegram HTML only allows: <b>, <i>, <code>, <pre>, <a href="https://...">.
// Never allows arbitrary HTML tags, non-HTTPS links, or broken tag splits.

export function escapeTelegramHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function formatInlineMarkdown(escapedLine) {
  const codeSpans = [];
  let s = escapedLine.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codeSpans.push(`<code>${code}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });

  // Links: [label](url) -> allow https:// only; drop unsafe schemes to plain text.
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
    const unescapedUrl = rawUrl.replace(/&amp;/g, "&").replace(/&quot;/g, '"');
    const safe = safeHttpsUrl(unescapedUrl);
    if (!safe) return `${label} (${rawUrl})`;
    return `<a href="${escapeTelegramHtml(safe)}">${label}</a>`;
  });

  // Bold **text**
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, "<b>$1</b>");
  // Italic *text* or _text_ (avoid breaking snake_case identifiers)
  s = s.replace(/(^|[\s(])\*([^*\n]+?)\*(?=$|[\s).,!?:;])/g, "$1<i>$2</i>");
  s = s.replace(/(^|[\s(])_([^_\n]+?)_(?=$|[\s).,!?:;])/g, "$1<i>$2</i>");

  // Restore inline code spans untouched.
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || "");
  return s;
}

export function markdownToTelegramHtml(md) {
  const input = String(md ?? "").replace(/\r\n?/g, "\n");
  if (!input.trim()) return "";

  // Extract fenced code blocks before escaping/formatting inline text.
  const codeBlocks = [];
  const withPlaceholders = input.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, body) => {
    const idx = codeBlocks.push(`<pre>${escapeTelegramHtml(body.replace(/\n$/, ""))}</pre>`) - 1;
    return `\n\u0000BLOCK${idx}\u0000\n`;
  });

  const lines = withPlaceholders.split("\n");
  const out = [];

  for (const rawLine of lines) {
    const blockMatch = rawLine.trim().match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      out.push(codeBlocks[Number(blockMatch[1])] || "");
      continue;
    }

    // Markdown table separator row (e.g. | --- | --- |) -> skip.
    if (/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(rawLine)) {
      continue;
    }

    // Markdown table row -> plain "a | b | c" line.
    if (/^\s*\|(.+)\|\s*$/.test(rawLine)) {
      const cells = rawLine
        .trim()
        .slice(1, -1)
        .split("|")
        .map((c) => formatInlineMarkdown(escapeTelegramHtml(c.trim())));
      out.push(cells.join(" | "));
      continue;
    }

    const escaped = escapeTelegramHtml(rawLine);

    // Headings -> bold line.
    const headingMatch = escaped.match(/^\s*#{1,6}\s+(.+)$/);
    if (headingMatch) {
      out.push(`<b>${formatInlineMarkdown(headingMatch[1].trim())}</b>`);
      continue;
    }

    // Unordered list items -> plain "- item" (no emoji/bullets).
    const listMatch = escaped.match(/^(\s*)[*-]\s+(.+)$/);
    if (listMatch) {
      out.push(`${listMatch[1]}- ${formatInlineMarkdown(listMatch[2])}`);
      continue;
    }

    out.push(formatInlineMarkdown(escaped));
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const TOKEN_RE = /<(\/?)(b|i|code|pre|a)(?:\s+href="[^"]*")?>|&[a-zA-Z0-9#]+;/g;

function findSafeSplit(html, maxLen) {
  // Prefer paragraph break, then line break, then space before maxLen.
  const slice = html.slice(0, maxLen);
  let cut = slice.lastIndexOf("\n\n");
  if (cut >= Math.floor(maxLen * 0.4)) return cut;
  cut = slice.lastIndexOf("\n");
  if (cut >= Math.floor(maxLen * 0.4)) return cut;
  cut = slice.lastIndexOf(" ");
  if (cut >= Math.floor(maxLen * 0.4)) return cut;
  return maxLen;
}

function adjustOutsideToken(html, pos) {
  // Never cut inside an HTML tag (<...>) or entity (&...;).
  const lastLt = html.lastIndexOf("<", pos - 1);
  const lastGt = html.lastIndexOf(">", pos - 1);
  if (lastLt > lastGt) pos = lastLt;

  const lastAmp = html.lastIndexOf("&", pos - 1);
  const lastSemi = html.lastIndexOf(";", pos - 1);
  if (lastAmp > lastSemi && pos - lastAmp <= 10) pos = lastAmp;

  return Math.max(0, pos);
}

export function splitTelegramHtml(html, maxLen = 3800) {
  const text = String(html ?? "");
  if (!text) return [];
  if (text.length <= maxLen) return [text];

  const parts = [];
  let rest = text;
  let reopenPrefix = "";

  while (rest.length > 0) {
    const budget = Math.max(100, maxLen - reopenPrefix.length - 40);
    if (reopenPrefix.length + rest.length <= maxLen) {
      parts.push(reopenPrefix + rest);
      break;
    }

    let cut = adjustOutsideToken(rest, findSafeSplit(rest, budget));
    if (cut === 0) {
      cut = Math.min(rest.length, budget);
    }

    const chunk = reopenPrefix + rest.slice(0, cut);
    const openStack = [];
    TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_RE.exec(chunk)) !== null) {
      const full = m[0];
      if (!full.startsWith("<")) continue;
      const closing = m[1] === "/";
      const tag = m[2];
      if (closing) {
        const idx = openStack.map((t) => t.tag).lastIndexOf(tag);
        if (idx >= 0) openStack.splice(idx, 1);
      } else {
        openStack.push({ tag, open: full });
      }
    }

    const closeSuffix = openStack
      .slice()
      .reverse()
      .map((t) => `</${t.tag}>`)
      .join("");
    parts.push((chunk + closeSuffix).trimEnd());

    reopenPrefix = openStack.map((t) => t.open).join("");
    rest = rest.slice(cut).replace(/^\n+/, "");
  }

  return parts.filter((p) => p.length > 0);
}

export function widgetFallbackText(widgets, appUrl = "") {
  if (!Array.isArray(widgets) || widgets.length === 0) return "";
  const webBase = String(appUrl || "").replace(/\/+$/, "");
  const lines = [];

  for (const w of widgets) {
    const type = w?.type || "";
    if (!type || type === "AGENT_ACTION_WIDGET" || type === "MY_CTA_WIDGET") continue;
    if (type === "COLOR_SWATCH_WIDGET") {
      const colors = Array.isArray(w.payload?.colors)
        ? w.payload.colors
            .slice(0, 6)
            .map((c) => `${escapeTelegramHtml(c.name || "")} <code>${escapeTelegramHtml(c.hex || "")}</code>`.trim())
            .join(", ")
        : "";
      if (colors) {
        lines.push(`Brand colors: ${colors}`);
        continue;
      }
    }
    const label = String(type)
      .replace(/_WIDGET$/i, "")
      .replace(/_/g, " ")
      .toLowerCase();
    lines.push(
      webBase
        ? `Interactive ${escapeTelegramHtml(label)} view is available on the web: ${escapeTelegramHtml(webBase)}`
        : `Interactive ${escapeTelegramHtml(label)} view is available on the web app.`
    );
  }

  return lines.join("\n");
}
