// Validates and trims the conversation history the browser sends with each
// question. The client is not trusted: bad entries are dropped (not an error)
// and the size limits are enforced here, whatever the client sent.

export const HISTORY_LIMITS = {
  maxMessages: 12, // 6 turns
  maxCharsPerMessage: 1500,
  maxTotalChars: 6000,
};

const WIDGET_TAG = /\[\[WIDGET:[^\]]*\]\]/gi;

export function sanitizeHistory(raw, limits = HISTORY_LIMITS) {
  if (!Array.isArray(raw)) return [];

  const clean = raw
    .filter(
      (m) =>
        m &&
        typeof m === "object" &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string"
    )
    .map((m) => ({
      role: m.role,
      content: m.content.replace(WIDGET_TAG, "").trim().slice(0, limits.maxCharsPerMessage),
    }))
    .filter((m) => m.content)
    .slice(-limits.maxMessages);

  // Drop the oldest messages until the total fits.
  let total = clean.reduce((n, m) => n + m.content.length, 0);
  while (clean.length && total > limits.maxTotalChars) {
    total -= clean.shift().content.length;
  }
  return clean;
}
