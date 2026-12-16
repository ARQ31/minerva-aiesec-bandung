// Brand copy linter for captions and drafts: product naming, AIESEC spelling,
// and Instagram limits. Rules are deterministic so the agent can't "forget" them.
import { PRODUCT_TERMS } from "../../brand-data";

const IG_CAPTION_LIMIT = 2200;
const IG_HASHTAG_LIMIT = 30;

// [pattern, replacement or null (needs a human choice), message]
const NAMING_RULES = [
  [/\bGTA\b/g, "GTa", "The official abbreviation for Global Talent is GTa (lowercase 'a')."],
  [/\bGTE\b/g, "GTe", "The official abbreviation for Global Teacher is GTe (lowercase 'e')."],
  [/\bGT\b/g, null, "GT is ambiguous. Use GTa (Global Talent) or GTe (Global Teacher)."],
  [/\bGlobal Volunteering\b/gi, "Global Volunteer", "Official name: Global Volunteer."],
  [/\bGlobal Talents\b/gi, "Global Talent", "Official name: Global Talent."],
  [/\bGlobal Teaching\b/gi, "Global Teacher", "Official name: Global Teacher."],
  [/\bGV Volunteer\b/gi, "Global Volunteer (GV)", "Avoid 'GV Volunteer' (redundant)."],
  [/\bAIESEC Volunteer\b/gi, "Global Volunteer", "The official program name is Global Volunteer."],
  [/\b(?:https?:\/\/)?bit\.ly(?:\/[^\s)]*)?/gi, null, "Do not use bit.ly links; use the official aiesec.or.id domain (e.g., aiesec.or.id/...)."],
];

// AIESEC must be all caps (and spelled right). Skips URLs, emails, handles
// and hashtags, where lowercase is normal (aiesec.org, @aiesecinbandung).
// Also catches the member word "AIESECer(s)", e.g. "Aiesecer" -> "AIESECer".
const AIESEC_WORD = /\b(aiesec|aisec)(ers?)?\b/gi;

// Returns [{ index, word, suffix }] where `word` is the misspelled AIESEC part.
function findAiesecMisspellings(text) {
  const out = [];
  for (const m of text.matchAll(AIESEC_WORD)) {
    if (m[1] === "AIESEC") continue;
    const before = text[m.index - 1] || "";
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (/[./@#\-]/.test(before) || /^\.\w/.test(after)) continue;
    out.push({ index: m.index, word: m[1], suffix: m[2] || "" });
  }
  return out;
}

function createLinePos(text) {
  let starts = null;
  return (index) => {
    if (!starts) {
      starts = [0];
      for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) starts.push(i + 1);
      }
    }
    let lo = 0;
    let hi = starts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= index) lo = mid + 1;
      else hi = mid - 1;
    }
    return hi + 1;
  };
}

export function lintCopy({ text }) {
  const input = String(text || "");
  const linePos = createLinePos(input);
  const issues = [];
  let fixedText = input;

  for (const [pattern, replacement, message] of NAMING_RULES) {
    for (const m of input.matchAll(pattern)) {
      issues.push({
        severity: "error",
        rule: "product-naming",
        found: m[0],
        suggestion: replacement,
        message,
        line: linePos(m.index),
      });
    }
    if (replacement) fixedText = fixedText.replace(pattern, replacement);
  }

  const misspellings = findAiesecMisspellings(input);
  for (const m of misspellings) {
    issues.push({
      severity: "error",
      rule: "aiesec-spelling",
      found: m.word + m.suffix,
      suggestion: "AIESEC" + m.suffix,
      message: "AIESEC must always be written in all caps.",
      line: linePos(m.index),
    });
  }
  if (misspellings.length > 0) {
    // Only rescan fixedText when naming replacements shifted string indexes.
    const toFix = fixedText === input ? misspellings : findAiesecMisspellings(fixedText);
    for (let i = toFix.length - 1; i >= 0; i--) {
      const m = toFix[i];
      fixedText = fixedText.slice(0, m.index) + "AIESEC" + fixedText.slice(m.index + m.word.length);
    }
  }

  // First mention of a product should use its full name: "Global Volunteer (GV)".
  for (const p of PRODUCT_TERMS) {
    const abbr = new RegExp(`\\b${p.code}\\b`);
    const abbrIdx = input.search(abbr);
    if (abbrIdx === -1) continue;
    const fullIdx = input.toLowerCase().indexOf(p.name.toLowerCase());
    if (fullIdx === -1 || fullIdx > abbrIdx) {
      issues.push({
        severity: "warning",
        rule: "first-mention",
        found: p.code,
        suggestion: p.officialNaming,
        message: `On first mention, write the full name: ${p.officialNaming}.`,
        line: linePos(abbrIdx),
      });
    }
  }

  if (input.length > IG_CAPTION_LIMIT) {
    issues.push({
      severity: "error",
      rule: "ig-caption-length",
      found: `${input.length} characters`,
      suggestion: null,
      message: `Instagram captions are limited to ${IG_CAPTION_LIMIT} characters.`,
    });
  }
  const hashtags = input.match(/#[\p{L}\p{N}_]+/gu) || [];
  if (hashtags.length > IG_HASHTAG_LIMIT) {
    issues.push({
      severity: "error",
      rule: "ig-hashtag-limit",
      found: `${hashtags.length} hashtags`,
      suggestion: null,
      message: `Instagram allows at most ${IG_HASHTAG_LIMIT} hashtags per post.`,
    });
  }
  if (hashtags.length > 0 && !hashtags.some((h) => h.toLowerCase() === "#aiesecinbandung")) {
    issues.push({
      severity: "warning",
      rule: "official-hashtag",
      found: null,
      suggestion: "#AIESECinBandung",
      message: "Include the official hashtag #AIESECinBandung.",
    });
  }

  return {
    passed: !issues.some((i) => i.severity === "error"),
    errorCount: issues.filter((i) => i.severity === "error").length,
    warningCount: issues.filter((i) => i.severity === "warning").length,
    issues,
    fixedText: fixedText !== input ? fixedText : null,
  };
}
