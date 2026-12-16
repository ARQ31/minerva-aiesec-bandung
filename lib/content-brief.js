// Content brief facts for drafting (official naming, boilerplate, hashtags,
// channel limits) plus the approval request template, filled in. Shared by
// the agent tools and the browser widget.
import { PRODUCT_TERMS, APPROVAL_REQUEST_TEMPLATE, APPROVAL_WORKFLOW_STEPS } from "./brand-data";

export const CHANNELS = {
  instagram_feed: {
    label: "Instagram Feeds",
    captionLimit: 2200,
    hashtagMax: 30,
    notes: "Strong hook in the first ~125 characters (before 'more'). Clear CTA + link in bio.",
  },
  instagram_carousel: {
    label: "Carousel",
    captionLimit: 2200,
    hashtagMax: 30,
    notes: "Slide 1 = hook, final slide = CTA. Caption summarizes the slides.",
  },
  instagram_reels: {
    label: "Reels",
    captionLimit: 2200,
    hashtagMax: 30,
    notes: "Short caption (1-3 sentences); core message lives in the video and on-screen text.",
  },
  instagram_story: {
    label: "Story",
    captionLimit: 250,
    hashtagMax: 3,
    notes: "Short text readable in 3 seconds; use a link sticker for the CTA.",
  },
  tiktok: {
    label: "TikTok",
    captionLimit: 2200,
    hashtagMax: 10,
    notes: "Casual, short caption; hook within the first 2 seconds of video.",
  },
};

export const PRODUCT_KEYS = [...PRODUCT_TERMS.map((p) => p.code), "BRAND"];

function productInfo(product) {
  const p = PRODUCT_TERMS.find((t) => t.code.toLowerCase() === String(product || "").toLowerCase());
  if (p) return { code: p.code, officialNaming: p.officialNaming, rule: p.rule, boilerplate: p.boilerplate };
  return { code: "BRAND", officialNaming: "AIESEC in Bandung", rule: null, boilerplate: null };
}

const PRODUCT_COLOR_HINTS = {
  AFL: "AFL is an AIDN EwA initiative: use AFL gradient #FFC602 to #FFAB40 and omit 'Powered by AIESEC' on the logo (AIDN Brand Guidelines 2025).",
  LV: "LV is an AIDN EwA initiative: use LV gradient #EE8421 to #BF6612 and omit 'Powered by AIESEC' on the logo (AIDN Brand Guidelines 2025).",
  GV: "Global Volunteer uses Bright Red #F85A40 paired with the Powered by AIESEC logo.",
  GTa: "Global Talent uses Strong Cyan #0CB9C1 paired with the Powered by AIESEC logo.",
  GTe: "Global Teacher uses Carrot Orange #F48924 paired with the Powered by AIESEC logo.",
  Member: "AIESEC Member uses AIESEC Blue #037EF3.",
};

export function getContentBrief({ product, channel, goal } = {}) {
  const ch = CHANNELS[channel] || CHANNELS.instagram_feed;
  const prod = productInfo(product);
  const review = APPROVAL_WORKFLOW_STEPS.find((s) => s.step === 3);
  return {
    product: prod,
    channel: { id: CHANNELS[channel] ? channel : "instagram_feed", ...ch },
    goal: typeof goal === "string" ? goal.slice(0, 200) : null,
    requiredHashtags: ["#AIESECinBandung"],
    tone: review?.checklist.find((c) => c.toLowerCase().includes("tone")) || "Tone of voice: Empowering & Approachable",
    colorHint: PRODUCT_COLOR_HINTS[prod.code] || null,
    rules: [
      "On first mention, write the full product name along with its abbreviation.",
      "AIESEC is always written in all caps.",
      "Include a clear CTA; use official s.AIESEC.or.id shortlinks (never bit.ly) and confirm the bio link is active.",
    ],
  };
}

export function fillApprovalTemplate({ title, product, channel }) {
  const prod = productInfo(product);
  const ch = CHANNELS[channel] || CHANNELS.instagram_feed;
  return APPROVAL_REQUEST_TEMPLATE.replace("[Content / Campaign Title]", title || "[Content / Campaign Title]")
    .replace("[GV / GTa / GTe / AFL / Brand Awareness]", prod.code === "BRAND" ? "Brand Awareness" : prod.officialNaming)
    .replace("[Instagram Feeds / Reels / Carousel / Story / TikTok]", ch.label);
}

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

// Widget params come back from localStorage on reload: re-validate them.
export function sanitizeDraftParams(p) {
  if (!p || typeof p !== "object" || typeof p.caption !== "string") return null;
  const channel = CHANNELS[p.channel] ? p.channel : "instagram_feed";
  const product = PRODUCT_KEYS.includes(p.product) ? p.product : "BRAND";
  return {
    title: str(p.title, 120) || "Content draft",
    product,
    channel,
    caption: str(p.caption, 2200),
    warnings: Array.isArray(p.warnings) ? p.warnings.filter((w) => typeof w === "string").slice(0, 6).map((w) => w.slice(0, 200)) : [],
  };
}
