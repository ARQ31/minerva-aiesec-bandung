// Browser-safe schema & sanitizers for Minerva Action Agent widgets.
// MUST NOT import any Node-only modules (used by client components via chat-engine.js).

export const ACTION_TYPES = ["toggle_my_cta", "create_cta", "nudge_cta", "create_raw_material"];
export const ACTION_STATUSES = ["pending", "executed", "cancelled", "reverted", "expired"];
export const ACTION_CHANNELS = ["both", "telegram", "gmail"];

const GDOC_EDIT_URL_RE = /^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{10,120}\/edit$/;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);

function sanitizeRawMaterialDraft(raw) {
  if (!raw || typeof raw !== "object") return null;
  const slides = Array.isArray(raw.slides)
    ? raw.slides
        .filter((s) => s && typeof s === "object" && typeof s.copywriting === "string")
        .slice(0, 20)
        .map((s, idx) => ({
          slideNumber: idx + 1,
          copywriting: str(s.copywriting, 1500),
          notes: str(s.notes, 600),
        }))
    : [];
  return {
    title: str(raw.title, 120),
    responsibleName: str(raw.responsibleName, 80),
    email: str(raw.email, 254),
    type: str(raw.type, 40) || "Feeds",
    channel: typeof raw.channel === "string" ? raw.channel.slice(0, 40) : "IG AIESEC Bandung (LC)",
    ratio: str(raw.ratio, 20) || "4:5",
    size: str(raw.size, 60) || "-",
    orientation: str(raw.orientation, 20) || "Potrait",
    ads: str(raw.ads, 10) || "No",
    captionMode: str(raw.captionMode, 40) || "Included Below",
    uploadDate: str(raw.uploadDate, 60) || "-",
    campaign: str(raw.campaign, 60) || "No campaign needed",
    slides,
    caption: str(raw.caption, 2200),
  };
}

function sanitizeRecipients(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && typeof r.name === "string" && r.name.trim())
    .slice(0, 100)
    .map((r) => ({
      id: str(r.id, 64),
      name: str(r.name, 80),
      telegramLinked: r.telegramLinked === true,
    }));
}

function sanitizeDraft(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    title: str(raw.title, 120),
    description: str(raw.description, 1000),
    link: str(raw.link, 300),
    due: str(raw.due, 20),
    assignAll: raw.assignAll === true,
    newieIds: Array.isArray(raw.newieIds)
      ? raw.newieIds.filter((x) => typeof x === "string").slice(0, 100)
      : [],
    channel: ACTION_CHANNELS.includes(raw.channel) ? raw.channel : "gmail",
  };
}

export function sanitizeActionWidgetParams(p) {
  if (!p || typeof p !== "object" || !ACTION_TYPES.includes(p.actionType)) return null;
  const linkHref =
    p.linkHref === "/cta" ||
    p.linkHref === "/mentor" ||
    (typeof p.linkHref === "string" && GDOC_EDIT_URL_RE.test(p.linkHref))
      ? p.linkHref
      : null;
  const details = Array.isArray(p.details)
    ? p.details
        .filter((d) => d && typeof d.label === "string" && typeof d.value === "string")
        .slice(0, 8)
        .map((d) => ({ label: str(d.label, 40), value: str(d.value, 240) }))
    : [];
  const isCreateCta = p.actionType === "create_cta";
  const isCreateRawMaterial = p.actionType === "create_raw_material";

  return {
    actionType: p.actionType,
    status: ACTION_STATUSES.includes(p.status) ? p.status : "pending",
    title: str(p.title, 160) || "Konfirmasi Aksi",
    summary: str(p.summary, 400),
    details,
    recipients: sanitizeRecipients(p.recipients),
    channel: isCreateCta ? "gmail" : ACTION_CHANNELS.includes(p.channel) ? p.channel : "both",
    allowChannelSelect: isCreateCta || isCreateRawMaterial ? false : p.allowChannelSelect === true,
    editable: p.editable === true,
    draft: isCreateCta
      ? sanitizeDraft({ ...p.draft, channel: "gmail" })
      : isCreateRawMaterial
        ? sanitizeRawMaterialDraft(p.draft)
        : null,
    allNewies: sanitizeRecipients(p.allNewies),
    confirmLabel: str(p.confirmLabel, 60) || "Konfirmasi",
    resultText: str(p.resultText, 300) || null,
    linkHref,
    linkLabel:
      str(p.linkLabel, 60) ||
      (linkHref === "/mentor"
        ? "Buka Team Leader Workspace"
        : linkHref?.startsWith("https://")
          ? "Buka Google Docs"
          : "Buka Halaman CTA"),
    undoLabel: str(p.undoLabel, 60) || null,
    errorText: str(p.errorText, 250) || null,
    expiresAt: typeof p.expiresAt === "string" ? p.expiresAt.slice(0, 40) : null,
    token: typeof p.token === "string" && p.token.length <= 8192 ? p.token : null,
    undoToken: typeof p.undoToken === "string" && p.undoToken.length <= 8192 ? p.undoToken : null,
  };
}

export function stripActionTokens(widget) {
  if (!widget || widget.type !== "AGENT_ACTION_WIDGET" || !widget.params) return widget;
  return {
    ...widget,
    params: {
      ...widget.params,
      token: null,
      undoToken: null,
    },
  };
}

export function sanitizeMyCtaWidgetParams(p) {
  if (!p || typeof p !== "object") return null;
  const items = Array.isArray(p.items)
    ? p.items
        .filter((item) => item && typeof item.title === "string")
        .slice(0, 15)
        .map((item) => ({
          id: str(item.id, 64),
          title: str(item.title, 120),
          description: str(item.description, 300) || null,
          link:
            typeof item.link === "string" && item.link.startsWith("https://")
              ? item.link.slice(0, 300)
              : null,
          dueAt: str(item.dueAt, 40),
          dueFormatted: str(item.dueFormatted, 80),
          status: item.status === "done" ? "done" : "open",
          dueCode: str(item.dueCode, 20) || "upcoming",
          dueLabel: str(item.dueLabel, 40),
          dueTone: ["done", "late", "soon", "neutral"].includes(item.dueTone) ? item.dueTone : "neutral",
        }))
    : [];

  const counts = p.counts && typeof p.counts === "object" ? p.counts : {};
  return {
    items,
    counts: {
      open: num(counts.open),
      overdue: num(counts.overdue),
      done: num(counts.done),
      total: num(counts.total),
    },
    telegramLinked: p.telegramLinked === true,
  };
}
