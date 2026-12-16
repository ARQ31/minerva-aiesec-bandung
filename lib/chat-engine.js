import {
  BRAND_COLORS,
  PRODUCT_TERMS,
  LOGO_GUIDELINES,
  APPROVAL_WORKFLOW_STEPS,
  APPROVAL_REQUEST_TEMPLATE,
  ESCALATION_CONTACTS,
} from "./brand-data";
import { MODULES, getQuiz } from "./onboarding";
import { sanitizeReviewParams } from "./design-review";
import { sanitizeDraftParams, fillApprovalTemplate, CHANNELS } from "./content-brief";
import { sanitizeApprovalParams, PICS } from "./approval-request";
import { sanitizeActionWidgetParams, sanitizeMyCtaWidgetParams } from "./agent/action-schema";

// Comprehensive emoji stripper ensuring zero emojis reach the user
// Removes emoji characters only, without touching whitespace. Safe to apply
// to individual streamed chunks (stripAllEmojis would trim word boundaries).
export function stripEmojiChars(text) {
  if (!text || typeof text !== "string") return text;
  return text.replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu, "");
}

export function stripAllEmojis(text) {
  if (!text || typeof text !== "string") return text;
  return stripEmojiChars(text)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n\s*\n\s*\n/g, "\n\n")
    .trim();
}

// Tag extractor to extract and strip [[WIDGET:...]] from LLM responses
export function extractWidgetTag(text) {
  if (!text || typeof text !== "string") {
    return { tag: null, cleanText: text };
  }
  const tagRegex = /\[\[WIDGET:\s*([A-Za-z0-9_]+)\s*\]\]/i;
  const match = text.match(tagRegex);
  if (!match) {
    return { tag: null, cleanText: text };
  }

  const rawTag = match[1].toUpperCase();
  const cleanText = text.replace(tagRegex, "").trim();
  let tag = null;

  if (rawTag === "COLOR_SWATCH" || rawTag === "COLOR_SWATCH_WIDGET") {
    tag = "COLOR_SWATCH_WIDGET";
  } else if (rawTag === "LOGO_CLEARSPACE" || rawTag === "LOGO_CLEARSPACE_WIDGET") {
    tag = "LOGO_CLEARSPACE_WIDGET";
  } else if (rawTag === "PRODUCT_GLOSSARY" || rawTag === "PRODUCT_GLOSSARY_WIDGET") {
    tag = "PRODUCT_GLOSSARY_WIDGET";
  } else if (rawTag === "APPROVAL_PIC" || rawTag === "APPROVAL_PIC_WIDGET") {
    tag = "APPROVAL_PIC_WIDGET";
  }

  return { tag, cleanText };
}

// Splits text into word-aligned pieces of roughly `size` characters, for
// replaying an already-complete answer as a stream.
export function chunkForReplay(text, size = 40) {
  const words = text.match(/\s*\S+\s*/g) || (text ? [text] : []);
  const chunks = [];
  let current = "";
  for (const w of words) {
    current += w;
    if (current.length >= size) {
      chunks.push(current);
      current = "";
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compileKeywordRegex(keywords) {
  const pattern = keywords.map(escapeRe).join("|");
  return new RegExp(`(?<![a-z0-9])(?:${pattern})(?:s|nya|mu|ku)?(?![a-z0-9])`, "i");
}

const OFF_TOPIC_RE = compileKeywordRegex([
  "resep", "masak", "cooking", "recipe", "coding", "python", "javascript",
  "belajar java", "coding java", "bahasa java", "pemrograman", "c++", "html", "css",
  "pacaran", "jodoh", "dating", "politik", "presiden", "pemilu",
  "game", "dota", "mobile legend", "mlbb", "valorant",
  "pr matematika", "tugas fisika", "tugas kimia", "crypto", "bitcoin",
]);

const COLOR_RE = compileKeywordRegex([
  "warna", "hex", "color", "colour", "palet", "palette", "rgb", "swatch",
  "kontras", "contrast", "biru aiesec", "kode hex", "kode warna",
]);

const LOGO_RE = compileKeywordRegex([
  "logo", "clearspace", "clear space", "lambang", "aturan logo",
  "ukuran logo", "proporsi logo", "distorsi", "stretch", "squish",
  "margin logo", "larangan logo", "dos and donts", "do's",
]);

const PRODUCT_RE = compileKeywordRegex([
  "produk", "product", "nama produk", "gv", "gta", "gte", "afl",
  "global volunteer", "global talent", "global teacher", "aiesec future leaders",
  "singkatan", "penulisan produk", "istilah produk", "glossary", "linter",
]);

const APPROVAL_RE = compileKeywordRegex([
  "approval", "approve", "sop", "alur", "flow", "escalation", "eskalasi",
  "pic", "lcvp", "marketing manager", "graphic designer", "parahyangan",
  "parahyangan essence", "takedown", "publish", "posting", "jadwal post",
  "feed", "reels", "template chat", "pengajuan konten", "konten approval", "kontak pic",
]);

const FALLBACK_COLOR_RE = compileKeywordRegex(["warna", "hex", "color", "palet"]);
const FALLBACK_LOGO_RE = compileKeywordRegex([
  "logo", "clearspace", "clear space", "lambang", "aset", "asset",
  "drive", "font", "download", "lato", "raleway",
]);
const FALLBACK_PRODUCT_RE = compileKeywordRegex([
  "produk", "gv", "gta", "gte", "afl", "talent", "volunteer", "teacher",
]);
const FALLBACK_APPROVAL_RE = compileKeywordRegex([
  "approval", "sop", "alur", "publish", "posting", "pic", "lcvp",
]);
const FALLBACK_TONE_RE = compileKeywordRegex(["tone", "caption", "voice", "gaya bahasa"]);

// Deterministic intent sniffer safety net for user questions
export function resolveWidgetIntent(userMessage = "") {
  const query = userMessage || "";

  // Hard Boundary Guardrails: If query is out-of-scope, force widget: null
  if (OFF_TOPIC_RE.test(query)) return null;

  if (COLOR_RE.test(query)) return "COLOR_SWATCH_WIDGET";
  if (LOGO_RE.test(query)) return "LOGO_CLEARSPACE_WIDGET";
  if (PRODUCT_RE.test(query)) return "PRODUCT_GLOSSARY_WIDGET";
  if (APPROVAL_RE.test(query)) return "APPROVAL_PIC_WIDGET";

  return null;
}

// Build structured widget payload sourced strictly from brand-data.js.
// `params` carries per-widget options (e.g. { module } for quizzes) and is
// echoed in the payload so the browser can rebuild the widget from history.
export function buildWidgetPayload(widgetType, params = null) {
  if (!widgetType) return null;
  switch (widgetType) {
    case "QUIZ_WIDGET": {
      const quiz = getQuiz(params?.module);
      return quiz ? { type: "QUIZ_WIDGET", params: { module: quiz.module.id }, data: quiz } : null;
    }
    case "DESIGN_REVIEW_WIDGET": {
      const review = sanitizeReviewParams(params);
      return review ? { type: "DESIGN_REVIEW_WIDGET", params: review, data: review } : null;
    }
    case "CONTENT_DRAFT_WIDGET": {
      const draft = sanitizeDraftParams(params);
      if (!draft) return null;
      return {
        type: "CONTENT_DRAFT_WIDGET",
        params: draft,
        data: { ...draft, channelLabel: CHANNELS[draft.channel].label, approvalTemplate: fillApprovalTemplate(draft) },
      };
    }
    case "APPROVAL_SEND_WIDGET": {
      const req = sanitizeApprovalParams(params);
      return req ? { type: "APPROVAL_SEND_WIDGET", params: req, data: { ...req, picLabel: PICS[req.pic].label } } : null;
    }
    case "AGENT_ACTION_WIDGET": {
      const act = sanitizeActionWidgetParams(params);
      return act ? { type: "AGENT_ACTION_WIDGET", params: act, data: act } : null;
    }
    case "MY_CTA_WIDGET": {
      const list = sanitizeMyCtaWidgetParams(params);
      return list ? { type: "MY_CTA_WIDGET", params: list, data: list } : null;
    }
    case "ONBOARDING_JOURNEY_WIDGET":
      return { type: "ONBOARDING_JOURNEY_WIDGET", params: null, data: { modules: MODULES } };
    case "COLOR_SWATCH_WIDGET":
      return {
        type: "COLOR_SWATCH_WIDGET",
        data: {
          colors: BRAND_COLORS,
        },
      };
    case "LOGO_CLEARSPACE_WIDGET":
      return {
        type: "LOGO_CLEARSPACE_WIDGET",
        data: {
          guidelines: LOGO_GUIDELINES,
        },
      };
    case "PRODUCT_GLOSSARY_WIDGET":
      return {
        type: "PRODUCT_GLOSSARY_WIDGET",
        data: {
          products: PRODUCT_TERMS,
        },
      };
    case "APPROVAL_PIC_WIDGET":
      return {
        type: "APPROVAL_PIC_WIDGET",
        data: {
          steps: APPROVAL_WORKFLOW_STEPS,
          contacts: ESCALATION_CONTACTS,
          template: APPROVAL_REQUEST_TEMPLATE,
        },
      };
    default:
      return null;
  }
}

// Fallback response generator based on authentic AIESEC in Bandung Brand Guidelines
export function getFallbackResponse(query) {
  const q = query || "";

  // Off-topic guardrail check
  if (OFF_TOPIC_RE.test(q)) {
    return {
      text: `Let's stay focused! As the AIESEC in Bandung Marketing Buddy, I am here specifically to help with branding, visual design, product naming, and marketing content for AIESEC in Bandung.\n\nHave a question about our visual guidelines, HEX color palette, or content SOPs? Ask away!`,
      source: "Bandung Marketing Buddy Guardrails",
      isGuardrail: true,
    };
  }

  // 1. Color Palette / Hex Codes
  if (FALLBACK_COLOR_RE.test(q)) {
    return {
      text: `Here are all 10 official AIESEC BlueBook 2022 / AIDN 2025 colors to use across every AIESEC in Bandung visual asset:\n\n| Color Name | HEX Code | RGB Code | Primary Usage |\n| :--- | :--- | :--- | :--- |\n| **AIESEC Blue** | \`#037EF3\` | 3, 126, 243 | Primary brand identity color & AIESEC Member assets. |\n| **Bright Red (GV)** | \`#F85A40\` | 248, 90, 64 | Official Global Volunteer (GV) program color. |\n| **Strong Cyan (GTa)** | \`#0CB9C1\` | 12, 185, 193 | Official Global Talent (GTa) program color. |\n| **Carrot Orange (GTe)** | \`#F48924\` | 244, 137, 36 | Official Global Teacher (GTe) program color. |\n| **AIESEC Yellow** | \`#FFC845\` | 255, 200, 69 | Official warm highlight & energetic accent. |\n| **AIESEC Green** | \`#00C16E\` | 0, 193, 110 | Official secondary brand color & growth accent. |\n| **AIESEC Purple** | \`#7552CC\` | 117, 82, 204 | Official secondary brand color for complementary accents. |\n| **AIESEC Dark Grey** | \`#52565E\` | 82, 86, 94 | Primary neutral dark color for body text & high-contrast surfaces. |\n| **AIESEC Light Grey** | \`#CACCD1\` | 202, 204, 209 | Neutral dividers, borders, and subtle UI chrome. |\n| **AIESEC Off-White** | \`#F3F4F7\` | 243, 244, 247 | Clean light neutral surface for feeds, cards, & booklets. |\n\n**Minerva's Tip:** For AIDN EwA initiatives, use the official gradient palettes (e.g., AFL \`#FFC602 -> #FFAB40\`, Local Volunteer \`#EE8421 -> #BF6612\`). Use the contrast checker below to verify readability before submitting!`,
      source: "AIESEC BlueBook 2022 & AIDN BRAND GUIDELINES 2025",
    };
  }

  // 2. Logo Rules & Brand Assets Repository
  if (FALLBACK_LOGO_RE.test(q)) {
    return {
      text: `Here are the core AIESEC logo rules and where to download official master brand assets:\n\n1. **Master Brand Assets Google Drive:**\n   Download all master logos (SVG/transparent PNG), official fonts (**Lato** & **Raleway**), **AIESEC Human** assets, and campaign kits at [Google Drive Brand Assets AIESEC Indonesia](https://drive.google.com/drive/folders/1u-084cyMwLEqBNTs5S8jriyQdiEPquoD).\n\n2. **Logo Clearspace (BlueBook 2022):**\n   - **The AIESEC Logo:** \`1/7 L\` on the left/right and \`1 W\` on the top/bottom.\n   - **The AIESEC Human:** \`1/3 L\` on the left/right and \`1/4 W\` on the top/bottom.\n3. **Original Proportions:** NEVER stretch, flip, rotate, or distort the logo. Always hold \`Shift\` while resizing.\n4. **Four Official Variants Only:** AIESEC Blue (\`#037EF3\`), Solid White (for dark or photo backgrounds), Solid Black, or Blue-White. Never place entity names like "AIESEC in Bandung" inside the logo box.\n5. **No Alteration:** Never change the logo font, add drop shadows, change opacity, or crop the mark.\n\nReview the full BlueBook 2022 Do's & Don'ts in the card below!`,
      source: "AIESEC BlueBook 2022 & AIDN National Brand Assets Repository",
    };
  }

  // 3. Products (GV, GTa, GTe, Member, AFL, LV)
  if (FALLBACK_PRODUCT_RE.test(q)) {
    return {
      text: `Here are the official AIESEC product naming rules to avoid common copywriting mistakes:\n\n- **Global Volunteer (GV):** International social volunteering program (6-8 weeks) aligned with the SDGs. Color: Bright Red (\`#F85A40\`), with \`Powered by AIESEC\` logo.\n- **Global Talent (GTa):** International professional business/engineering program (6-78 weeks). Abbreviate as **GTa** (lowercase 'a', never GT). Color: Strong Cyan (\`#0CB9C1\`).\n- **Global Teacher (GTe):** International professional teaching experience (9-78 weeks). Abbreviate as **GTe** (lowercase 'e', never GT). Color: Carrot Orange (\`#F48924\`).\n- **AIESEC Member:** Informal youth leadership membership (3 / 6 / 12+ months). Refer to members as **AIESECers**; color: AIESEC Blue (\`#037EF3\`).\n- **AIESEC Future Leaders (AFL):** National 2-month EwA youth development initiative. Color: \`#FFC602 -> #FFAB40\`; **do not** use \`Powered by AIESEC\` logo.\n- **Local Volunteer (LV):** National 6-8 week EwA local SDG initiative. Color: \`#EE8421 -> #BF6612\`; **do not** use \`Powered by AIESEC\` logo.\n\n**Avoid:** Writing "AIESEC Volunteer" or "AIESEC Internship" — always use the official names **Global Volunteer** or **Global Talent**.\n\nUse the naming linter below to inspect rules and copy official boilerplates!`,
      source: "AIESEC BlueBook 2022 & AIDN Brand Guidelines 2025",
    };
  }

  // 4. Approval Flow & SOP
  if (FALLBACK_APPROVAL_RE.test(q)) {
    return {
      text: `To make sure your feeds and reels meet brand standards, follow the AIESEC in Bandung content approval workflow:\n\n1. **Drafting:** Complete visual copy and layout in Figma/Canva using official templates, Lato/Raleway fonts, and BlueBook colors.\n2. **Peer Review:** Cross-check with marketing teammates for typos, BlueBook clearspace (\`1/7 L, 1 W\`), no personal contacts/flags, and official product names.\n3. **LC Filtering (TL Brand Management):** Internal LC AiB review by the Team Leader of Brand Management against Parahyangan Essence and BlueBook.\n4. **National Brand Filtering (BSC / NST Brand Manager):** Mandatory national review by the Brand Sub-Committee (BSC) / NST Brand Manager (Mon-Sat, 07:00-18:00 WIB) via Content Worksheet.\n5. **Final Sign-off & Publishing (LCVP):** Final approval from LCVP Brand & Marketing before publishing and uploading proof to the Content Worksheet.\n\nExplore the interactive stepper, PIC contacts, and ready-to-send WhatsApp template below!`,
      source: "Parahyangan Essence v24.1 & Brand Policy 2025",
    };
  }

  // 5. Tone of Voice
  if (FALLBACK_TONE_RE.test(q)) {
    return {
      text: `AIESEC in Bandung's Tone of Voice rests on 3 core pillars that keep our audience engaged and inspired:\n\n- **Empowering & Optimistic:** Inspire youth leadership energy without sounding preachy.\n- **Approachable & Relatable:** Smart, warm, youth-friendly voice that resonates naturally with Bandung students.\n- **Action-Oriented (Clear CTA):** Always end with a clear call to action, such as *"Save your seat now at s.AIESEC.or.id/..."* or *"Share your take in the comments!"*.\n\nAvoid stiff, overly bureaucratic phrasing!`,
      source: "AIDN Brand Guidelines - Section Voice & Personality",
    };
  }

  // 6. Generic Onboarding
  return {
    text: `Welcome! Great question!\n\nFor every Brand & Marketing asset and campaign at AIESEC in Bandung, stick to **3 core foundations**:\n1. Anchor your visual identity with **AIESEC Blue (\`#037EF3\`)**.\n2. Preserve logo proportions and official product names (**Global Volunteer, Global Talent, Global Teacher**).\n3. Pass through the Team Leader of Brand Management review workflow before publishing.\n\nTo get more specific guidance, try asking about the **HEX color palette**, **logo rules**, or **product naming standards**!`,
    source: "Parahyangan Essence & AIDN Brand Guidelines 2025",
  };
}
