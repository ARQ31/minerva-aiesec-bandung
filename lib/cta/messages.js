// Fixed notice texts for the CTA pages. Server actions redirect with a key
// (?ok=...) or an index (?e=...), and pages only render text from these lists,
// so a crafted URL can't make the page show arbitrary text.

export const OK_TEXTS = {
  newie_added: "Member added. They can now sign in with Google at /cta.",
  newie_updated: "Member details updated.",
  newie_removed: "Member removed along with their CTA assignments.",
  cta_created: "CTA created.",
  cta_updated: "CTA updated.",
  cta_deleted: "CTA deleted.",
  cta_nudged: "Reminder sent.",
  cta_nudged_gmail: "Gmail reminder sent.",
  cta_nudged_telegram: "Telegram reminder sent.",
  assignment_toggled: "Member assignment status updated.",
  done: "Great! CTA marked as done.",
  reopened: "CTA reopened.",
  tg_unlinked: "Telegram disconnected.",
  drive_checked: "Drive folder checked.",
  drive_review: "Drive folder checked. New output found: status is now Awaiting Team Leader review.",
  review_done: "Marked as done after review.",
  review_returned: "Returned to member for revision.",
  review_requested: "Sent to mentor: status is now Awaiting mentor review.",
  alt_emails_saved: "Alternate emails saved.",
  digest_on: "Weekly email digest enabled (Sundays at 19:00 WIB).",
  digest_off: "Weekly email digest paused.",
  digest_preview_sent: "Sample weekly digest sent to your email.",
};

export const ERROR_TEXTS = [
  "Something went wrong. Please try again.",
  "Team Leaders only.",
  "Registered members only.",
  "Invalid data.",
  "Invalid email address.",
  "Name is required (max 80 characters).",
  "This email is already registered.",
  "Failed to save member.",
  "Member not found.",
  "Failed to update member.",
  "Title is required (max 120 characters).",
  "Description must be 1000 characters or fewer.",
  "Link must start with https:// (max 300 characters).",
  "Invalid deadline.",
  "Deadline must be at least 10 minutes from now.",
  "Deadline must be within 1 year.",
  "Select at least one member.",
  "Maximum 100 members per CTA.",
  "CTA not found.",
  "Failed to update CTA.",
  "Telegram bot is not configured yet.",
  "Supabase is not configured yet.",
  "Failed to connect Telegram. Please try again.",
  "No members with active Telegram need a reminder.",
  "Gmail notifications are not configured yet.",
  "No open members available to email.",
  "Failed to send reminder. Please try again.",
  "No open members need a reminder.",
  // Drive tracking (append only: pages link to these by index)
  "Google Drive is not configured yet.",
  "This CTA is not linked to a Drive folder yet.",
  "Invalid Drive folder or outside the Integrated folder.",
  "Failed to read Drive folder. Please try again.",
  "Invalid alternate emails (max 5).",
  // Weekly mentor digest (append only)
  "Nothing to report in the weekly digest right now.",
  "Preview limit reached (max 5 per hour). Please try again later.",
  "Invalid or expired unsubscribe link.",
];

export const errorIndex = (text) => Math.max(0, ERROR_TEXTS.indexOf(text));
export const errorText = (i) => ERROR_TEXTS[Number(i)] ?? null;
export const okText = (key) => OK_TEXTS[key] ?? null;

export function formatOkNotice(okKey, meta = {}) {
  const base = okText(okKey);
  if (!base) return null;
  if (okKey === "cta_created" && meta?.a !== undefined && meta?.a !== "") {
    return `${base} Assigned to ${Number(meta.a) || 0} members, ${Number(meta.n) || 0} notified right away.${String(meta.c) === "1" ? " Event also added to members' Google Calendar." : ""}`;
  }
  if (okKey === "cta_updated" && Number(meta?.n) > 0) {
    return `${base} ${Number(meta.n)} newly assigned members were notified right away.`;
  }
  if (okKey?.startsWith("cta_nudged") && meta?.n !== undefined && meta?.n !== "") {
    return `${base} Sent to ${Number(meta.n) || 0} members.`;
  }
  return base;
}
