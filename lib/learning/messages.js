// Fixed notice texts for the /admin self-learning review panel.
// Server actions redirect with a fixed key (?lok=...) or index (?le=...) so URLs
// cannot inject arbitrary text into the page.

export const LEARNING_OK_TEXTS = {
  approved: "Lesson approved and will now be used in Minerva answers.",
  rejected: "Lesson rejected.",
  disabled: "Lesson disabled.",
  enabled: "Lesson re-enabled.",
  edited: "Lesson updated and approved.",
  processed: "Correction processing completed.",
  capture_on: "Correction capture enabled.",
  capture_off: "Correction capture paused. Thumbs-down and active lessons remain active.",
};

export const LEARNING_ERROR_TEXTS = [
  "Something went wrong. Please try again.",
  "Only admins can manage Minerva lessons.",
  "Too many requests. Please wait a moment.",
  "Invalid lesson data (max 300 characters).",
  "Lesson not found.",
  "Supabase or embedding service is not configured yet.",
];

export const learningErrorIndex = (text) => Math.max(0, LEARNING_ERROR_TEXTS.indexOf(text));
export const learningErrorText = (i) => LEARNING_ERROR_TEXTS[Number(i)] ?? null;
export const learningOkText = (key) => LEARNING_OK_TEXTS[key] ?? null;
