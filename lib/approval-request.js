// Approval request message for the PIC, sent by the newie via WhatsApp.
// Shared by the agent tool, the widget and /api/wa.
import { fillApprovalTemplate } from "./content-brief";

export const PICS = {
  tl: { label: "TL Brand Management", greeting: "TL Brand Management" },
  lcvp: { label: "LCVP Brand & Marketing", greeting: "LCVP Brand & Marketing" },
};
export const MAX_WA_TEXT = 1500;

const HTTPS_URL = /^https:\/\/[^\s<>"']{3,300}$/;

export function buildApprovalMessage({ title, product, channel, schedule, assetLink, pic = "tl" }) {
  const who = PICS[pic] || PICS.tl;
  let text = fillApprovalTemplate({ title, product, channel }).replace("[TL Brand Management / LCVP Name]", who.greeting);
  if (typeof schedule === "string" && schedule.trim()) {
    text = text.replace("[Publish Date & Time]", schedule.trim().slice(0, 80));
  }
  if (typeof assetLink === "string" && HTTPS_URL.test(assetLink.trim())) {
    text = text.replace("[Google Drive / Figma Link]", assetLink.trim());
  }
  return text.slice(0, MAX_WA_TEXT);
}

// Widget params (also re-read from localStorage): re-validate.
export function sanitizeApprovalParams(p) {
  if (!p || typeof p !== "object" || typeof p.message !== "string" || !p.message.trim()) return null;
  return { message: p.message.slice(0, MAX_WA_TEXT), pic: PICS[p.pic] ? p.pic : "tl" };
}

// Digits only, 8-15 long (E.164 without "+"), else null.
export function normalizeWaNumber(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

export function buildWaUrl({ number, text }) {
  const q = `text=${encodeURIComponent(String(text || "").slice(0, MAX_WA_TEXT))}`;
  return number ? `https://wa.me/${number}?${q}` : `https://wa.me/?${q}`;
}
