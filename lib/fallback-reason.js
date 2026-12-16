// Fallback reasons go to the browser (offline badge). In production, upstream
// HTTP status codes are collapsed so they don't reveal backend details.
export function publicReason(reason, env = process.env) {
  if (!reason || env.NODE_ENV !== "production") return reason;
  return reason.replace(/http_\d+$/, "http_error");
}
