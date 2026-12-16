// Turns chat logs (with feedback) into the numbers the /admin page shows.
import { normalizeQuestion } from "./answer-cache";

const WIB_MS = 7 * 3_600_000;

function toWibDay(msOrIso) {
  const ms = typeof msOrIso === "number" ? msOrIso : new Date(msOrIso).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + WIB_MS).toISOString().slice(0, 10);
}

export function computeStats(logs, { now = Date.now(), days = 30 } = {}) {
  const total = logs.length;
  let fallback = 0;
  let withFeedbackCount = 0;
  let up = 0;
  let down = 0;
  let imageReviews = 0;
  const latencies = [];
  const downvoted = [];
  const upvoted = [];
  const fallbacks = [];

  // Questions per day for the last `days` calendar days in WIB (oldest first).
  const perDay = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = toWibDay(now - i * 86_400_000);
    perDay.push({ day, count: 0 });
  }
  const dayIndex = new Map(perDay.map((d, i) => [d.day, i]));
  const groups = new Map();
  const toolUsage = {};
  const widgetUsage = {};
  const sourceBreakdown = { agent: 0, cache: 0, fallback: 0 };

  for (const l of logs) {
    if (l.is_fallback) {
      fallback++;
      sourceBreakdown.fallback++;
      if (fallbacks.length < 50) fallbacks.push(l);
    } else if (String(l.source || "").toLowerCase().includes("cache")) {
      sourceBreakdown.cache++;
    } else {
      sourceBreakdown.agent++;
    }

    if (l.feedback) {
      withFeedbackCount++;
      if (l.feedback.rating === 1) {
        up++;
        if (upvoted.length < 50) upvoted.push(l);
      } else if (l.feedback.rating === -1) {
        down++;
        if (downvoted.length < 50) downvoted.push(l);
      }
    }
    if (Number.isFinite(l.latency_ms)) latencies.push(l.latency_ms);
    if (l.had_image) imageReviews++;
    if (l.widget) widgetUsage[l.widget] = (widgetUsage[l.widget] || 0) + 1;

    const wibDayKey = toWibDay(l.created_at);
    const dayIdx = wibDayKey ? dayIndex.get(wibDayKey) : undefined;
    if (dayIdx !== undefined) perDay[dayIdx].count++;

    const key = normalizeQuestion(l.question || "");
    if (key) {
      const g = groups.get(key) || { question: l.question, count: 0, down: 0 };
      g.count++;
      if (l.feedback?.rating === -1) g.down++;
      groups.set(key, g);
    }

    for (const t of l.tools || []) {
      toolUsage[t] = (toolUsage[t] || 0) + 1;
    }
  }

  latencies.sort((a, b) => a - b);
  const topQuestions = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 10);

  return {
    total,
    fallbackRate: total ? fallback / total : 0,
    feedbackRate: total ? withFeedbackCount / total : 0,
    up,
    down,
    medianLatencyMs: latencies.length ? latencies[Math.floor(latencies.length / 2)] : null,
    p95LatencyMs: latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : null,
    imageReviews,
    perDay,
    topQuestions,
    downvoted,
    upvoted,
    fallbacks,
    toolUsage: Object.entries(toolUsage).sort((a, b) => b[1] - a[1]),
    widgetUsage: Object.entries(widgetUsage).sort((a, b) => b[1] - a[1]),
    sourceBreakdown,
  };
}

// CSV with a header row; cells quoted, and formula-like cells prefixed with '
// so spreadsheet apps don't execute them (CSV injection).
export function toCsv(logs) {
  const cols = ["created_at", "question", "answer", "source", "is_fallback", "fallback_reason", "tools", "widget", "model", "latency_ms", "had_image", "rating", "comment"];
  const cell = (v) => {
    let s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("|") : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const rows = logs.map((l) =>
    cols.map((c) => cell(c === "rating" ? l.feedback?.rating : c === "comment" ? l.feedback?.comment : l[c])).join(",")
  );
  return [cols.join(","), ...rows].join("\r\n");
}
