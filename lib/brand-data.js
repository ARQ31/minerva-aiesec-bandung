// Verified AIESEC Brand Data sourced from:
// - AIESEC BlueBook 2022 (p. 17-25, 36, 45, 52, 56)
// - AIDN Brand Guidelines [Latest Update 2025] (slides 3-8, 35-36, 54-55)
// - Brand Policy 2025 [Last Update, June] (articles 1.1.1, 5.9, 6.6.2, 9)
// - Parahyangan Essence AIESEC in Bandung [Version 24.1] (p. 4-8, 22-23, 28, 34)

export const BRAND_COLORS = [
  {
    name: "AIESEC Blue",
    hex: "#037EF3",
    rgb: "3, 126, 243",
    cmyk: "98, 48, 0, 4",
    description: "Primary AIESEC brand identity and AIESEC Member color. Bright and energetic; default color when in doubt.",
    tag: "Primary",
    recommendedText: "white",
    contrastNotes: "White text 4.0:1 (AA Large/Bold) or Black text 5.3:1 (AA Pass).",
    contrastRating: {
      white: "4.0:1 (AA Large)",
      black: "5.3:1 (AA Pass)",
      best: "white",
    },
  },
  {
    name: "Bright Red (GV)",
    hex: "#F85A40",
    rgb: "248, 90, 64",
    cmyk: "0, 64, 74, 3",
    description: "Primary brand color for Global Volunteer (GV) per AIESEC BlueBook 2022 p. 52.",
    tag: "GV Program",
    recommendedText: "black",
    contrastNotes: "Black text 6.5:1 (AA Pass) or White text for large bold headings (3.2:1 AA Large).",
    contrastRating: {
      white: "3.2:1 (AA Large)",
      black: "6.5:1 (AA Pass)",
      best: "black",
    },
  },
  {
    name: "Strong Cyan (GTa)",
    hex: "#0CB9C1",
    rgb: "12, 185, 193",
    cmyk: "94, 4, 0, 24",
    description: "Primary brand color for Global Talent (GTa) per AIESEC BlueBook 2022 p. 36.",
    tag: "GTa Program",
    recommendedText: "black",
    contrastNotes: "Best with Black text (8.7:1 AAA Pass). Avoid white text for body copy (2.4:1 Fail).",
    contrastRating: {
      white: "2.4:1 (Fail)",
      black: "8.7:1 (AAA Pass)",
      best: "black",
    },
  },
  {
    name: "Carrot Orange (GTe)",
    hex: "#F48924",
    rgb: "244, 137, 36",
    cmyk: "0, 44, 85, 4",
    description: "Primary brand color for Global Teacher (GTe) per AIESEC BlueBook 2022 p. 45.",
    tag: "GTe Program",
    recommendedText: "black",
    contrastNotes: "Best with Black text (8.5:1 AAA Pass). Avoid white text for small copy (2.5:1 Fail).",
    contrastRating: {
      white: "2.5:1 (Fail)",
      black: "8.5:1 (AAA Pass)",
      best: "black",
    },
  },
  {
    name: "AIESEC Yellow",
    hex: "#FFC845",
    rgb: "255, 200, 69",
    cmyk: "0, 24, 84, 0",
    description: "Complementary accent color from the 10-color BlueBook palette for energetic highlights and callouts.",
    tag: "Accent",
    recommendedText: "black",
    contrastNotes: "Best with Black text (13.6:1 AAA Pass) or Dark Grey #52565E (4.8:1 AA Pass). Never use white text.",
    contrastRating: {
      white: "1.5:1 (Fail)",
      black: "13.6:1 (AAA Pass)",
      best: "black",
    },
  },
  {
    name: "AIESEC Green",
    hex: "#00C16E",
    rgb: "0, 193, 110",
    cmyk: "100, 0, 86, 0",
    description: "Complementary color from the 10-color BlueBook palette for growth, sustainability, and positive cues.",
    tag: "Secondary",
    recommendedText: "black",
    contrastNotes: "Best with Black text (8.9:1 AAA Pass). Avoid white text for body copy (2.4:1 Fail).",
    contrastRating: {
      white: "2.4:1 (Fail)",
      black: "8.9:1 (AAA Pass)",
      best: "black",
    },
  },
  {
    name: "AIESEC Purple",
    hex: "#7552CC",
    rgb: "117, 82, 204",
    cmyk: "43, 60, 0, 20",
    description: "Complementary color from the 10-color BlueBook palette for creative campaigns and dimensional accents.",
    tag: "Secondary",
    recommendedText: "white",
    contrastNotes: "Best with White text (5.5:1 AA Pass) or Black for large headings (3.8:1 AA Large).",
    contrastRating: {
      white: "5.5:1 (AA Pass)",
      black: "3.8:1 (AA Large)",
      best: "white",
    },
  },
  {
    name: "AIESEC Dark Grey",
    hex: "#52565E",
    rgb: "82, 86, 94",
    cmyk: "69, 58, 49, 27",
    description: "Official dark neutral from BlueBook p. 24 for legible body text, subheads, and dark containers.",
    tag: "Neutral Dark",
    recommendedText: "white",
    contrastNotes: "Best with White text (7.4:1 AAA Pass). Also passes AA/AAA on light neutral #F3F4F7 (6.7:1).",
    contrastRating: {
      white: "7.4:1 (AAA Pass)",
      black: "2.9:1 (Fail)",
      best: "white",
    },
  },
  {
    name: "AIESEC Light Grey",
    hex: "#CACCD1",
    rgb: "202, 204, 209",
    cmyk: "20, 14, 12, 0",
    description: "Official mid-light neutral from BlueBook p. 24 for dividers, subtle frames, and secondary surfaces.",
    tag: "Neutral",
    recommendedText: "black",
    contrastNotes: "Best with Black text (13.1:1 AAA Pass) or Dark Grey #52565E (4.6:1 AA Pass).",
    contrastRating: {
      white: "1.6:1 (Fail)",
      black: "13.1:1 (AAA Pass)",
      best: "black",
    },
  },
  {
    name: "AIESEC Off-White",
    hex: "#F3F4F7",
    rgb: "243, 244, 247",
    cmyk: "3, 2, 1, 0",
    description: "Official light neutral surface from BlueBook p. 24 for feeds, cards, and clean document backgrounds.",
    tag: "Neutral Light",
    recommendedText: "black",
    contrastNotes: "Best with Black text (19.1:1 AAA Pass) or Dark Grey #52565E (6.7:1 AA Pass).",
    contrastRating: {
      white: "1.1:1 (Fail)",
      black: "19.1:1 (AAA Pass)",
      best: "black",
    },
  },
];

// Official AIDN Initiatives gradient palettes (AIDN Brand Guidelines 2025, slide 7)
export const AIDN_INITIATIVE_COLORS = [
  { name: "AIESEC Future Leaders (AFL)", from: "#FFC602", to: "#FFAB40", category: "EwA Initiative" },
  { name: "Local Project", from: "#F75940", to: "#CC4125", category: "EwA Initiative" },
  { name: "Youth Today", from: "#F29702", to: "#FFC602", category: "EwA Initiative" },
  { name: "Impact Circle", from: "#037EF3", to: "#52565E", category: "EwA Initiative" },
  { name: "Local Volunteer (LV)", from: "#EE8421", to: "#BF6612", category: "EwA Initiative" },
];

// Local Bandung color standards (Parahyangan Essence v24.1, p. 23)
export const BANDUNG_LOCAL_COLORS = [
  { name: "Organizational Branding", primary: "#037EF3", secondary: "#FFFFFF", note: "AIESEC Blue and White only." },
  { name: "Loud & Proud", primary: "#0B5394", secondary: "#CC0000", note: "Monthly national Loud & Proud submissions." },
];

export const PRODUCT_TERMS = [
  {
    code: "GV",
    name: "Global Volunteer",
    definition: "International volunteer social projects abroad (6-8 weeks) with NGOs and educational institutions aligned with the SDGs.",
    rule: "Always capitalize initial letters; pair with Bright Red #F85A40 and include Powered by AIESEC logo.",
    officialNaming: "Global Volunteer (GV)",
    commonMistakes: [
      "Global Volunteering",
      "AIESEC Volunteer",
      "GV Volunteer",
      "Relawan AIESEC",
    ],
    boilerplate: "Global Volunteer (GV) is a 6-8 week international volunteer social project abroad with NGOs and educational institutions, aligned with the Sustainable Development Goals (SDGs) to develop youth leadership.",
  },
  {
    code: "GTa",
    name: "Global Talent",
    definition: "International professional program for business and engineering abroad (6-78 weeks) at MNCs, SMEs, startups, NGOs, and incubators.",
    rule: "Official abbreviation is GTa (lowercase 'a', never GT); pair with Strong Cyan #0CB9C1 and Powered by AIESEC logo.",
    officialNaming: "Global Talent (GTa)",
    commonMistakes: [
      "GT (missing lowercase 'a')",
      "Global Talents",
      "AIESEC Internship",
      "GTA (uppercase 'A')",
    ],
    boilerplate: "Global Talent (GTa) is a 6-78 week international professional program for business and engineering connecting youth with MNCs, SMEs, and startups worldwide.",
  },
  {
    code: "GTe",
    name: "Global Teacher",
    definition: "International professional teaching experience abroad (9-78 weeks) at educational institutions.",
    rule: "Official abbreviation is GTe (lowercase 'e', never GT); pair with Carrot Orange #F48924 and Powered by AIESEC logo.",
    officialNaming: "Global Teacher (GTe)",
    commonMistakes: [
      "GT (missing lowercase 'e')",
      "Global Teaching",
      "AIESEC Teacher",
      "GTE (uppercase 'E')",
    ],
    boilerplate: "Global Teacher (GTe) is a 9-78 week professional teaching experience abroad at educational institutions to develop youth leadership and pedagogical impact.",
  },
  {
    code: "Member",
    name: "AIESEC Member",
    definition: "Informal youth leadership membership experience (Short-Term 3 months, Medium-Term 6 months, Long-Term 12+ months).",
    rule: "Refer to members as AIESECers and use AIESEC Blue #037EF3; write AIESEC in all caps in written copy.",
    officialNaming: "AIESEC Member",
    commonMistakes: [
      "aiesec member (lowercase in formal copy)",
      "AIESEC Bandung (missing 'in')",
      "Staff AIESEC",
    ],
    boilerplate: "AIESEC Member is an informal youth leadership experience (3, 6, or 12+ months) delivering practical, measurable leadership development within a global youth network.",
  },
  {
    code: "AFL",
    name: "AIESEC Future Leaders",
    definition: "National EwA youth development initiative (2-month program) of skill-development sessions introducing leadership development.",
    rule: "EwA initiative: use AFL logo without 'Powered by AIESEC' (AIDN 2025 slide 9) and AFL gradient #FFC602 to #FFAB40.",
    officialNaming: "AIESEC Future Leaders (AFL)",
    commonMistakes: [
      "Future Leader AIESEC",
      "AFL with Powered by AIESEC logo",
      "AFL (without full name on first mention)",
    ],
    boilerplate: "AIESEC Future Leaders (AFL) is a 2-month youth development initiative program by AIESEC in Indonesia providing skill-development sessions to prepare youth for future leadership roles.",
  },
  {
    code: "LV",
    name: "Local Volunteer",
    definition: "National EwA development initiative (6-8 weeks) connecting Indonesian youth with global citizens and local SDG projects.",
    rule: "EwA initiative: use LV logo without 'Powered by AIESEC' (AIDN 2025 slide 9) and LV gradient #EE8421 to #BF6612.",
    officialNaming: "Local Volunteer (LV)",
    commonMistakes: [
      "Local Volunteering",
      "LV with Powered by AIESEC logo",
      "Volunteer Lokal AIESEC",
    ],
    boilerplate: "Local Volunteer (LV) is a 6-8 week development initiative program connecting youth with global citizens and introducing leadership development through local impact.",
  },
];

export const LOGO_GUIDELINES = {
  clearspaceRatio: "AIESEC Logo: 1/7 L (left/right), 1 W (top/bottom) | AIESEC Human: 1/3 L (left/right), 1/4 W (top/bottom)",
  driveLink: "https://drive.google.com/drive/folders/1u-084cyMwLEqBNTs5S8jriyQdiEPquoD",
  dos: [
    "Maintain BlueBook clearspace: 1/7 Logo Length (left & right) and 1 Logo Width (top & bottom) for The AIESEC Logo; 1/3 L and 1/4 W for The AIESEC Human.",
    "Use The AIESEC Logo horizontally in one of its four official color variants, whichever reads most clearly on your background.",
    "Use The AIESEC Human only in white or blue on a flat-colored background, as compact icons (favicons/avatars) or clean watermarks.",
    "Endorse ELD program logos (GV, GTa, GTe) with Powered by AIESEC, and use EwA logos (AFL, LV, Local Project) without Powered by AIESEC (AIDN 2025 slide 9).",
    "Download master vector files (SVG / PNG) and official Lato & Raleway fonts from the Master Brand Assets Google Drive.",
  ],
  donts: [
    {
      id: "stretched",
      title: "Aspect Ratio Distortion / Squish or Skew",
      badge: "Strictly Forbidden",
      description: "Never stretch, flatten, slant, or rotate the AIESEC Logo or AIESEC Human in any direction (BlueBook p. 19 & 23).",
    },
    {
      id: "crowded",
      title: "Clearspace Violation",
      badge: "Restricted Zone",
      description: "Never place headlines, badges, or other elements inside the logo clearspace boundary (BlueBook p. 19 & 23).",
    },
    {
      id: "low_contrast",
      title: "Cluttered Background or Low Opacity",
      badge: "Low Readability",
      description: "Never place the logo on busy/cluttered backgrounds or lower its opacity below 100% (BlueBook p. 19 & 23).",
    },
    {
      id: "color_alteration",
      title: "Color, Font, or Shadow Modification",
      badge: "Off-Guideline",
      description: "Never change the logo font, recolor outside official variants, add drop shadows, or use outdated 'AIESEC in XXX' logos (AIDN 2025 slide 17).",
    },
  ],
};

export const APPROVAL_WORKFLOW_STEPS = [
  {
    step: 1,
    title: "Drafting & Visual Layout",
    shortTitle: "Drafting",
    role: "Content Creator",
    description: "Complete visual copy and layout in Figma/Canva using official templates, 10-color BlueBook palette, and official fonts.",
    checklist: [
      "Uses official BlueBook 10-color palette (#037EF3, #52565E, #FFC845, product colors)",
      "Logo clearspace maintained (1/7 L & 1 W for AIESEC Logo; 1/3 L & 1/4 W for Human)",
      "Official fonts: Lato (brand/body, Lato Light for sub-messages) & Raleway (programs/Bandung titles)",
    ],
  },
  {
    step: 2,
    title: "Peer Review & Brand Hygiene",
    shortTitle: "Peer Review",
    role: "Buddy / Fellow Member",
    description: "Cross-check with marketing teammates to catch typos, verify official product names, and confirm no personal contacts or flags appear.",
    checklist: [
      "Accurate product naming (GV, GTa, GTe, AIESEC Member, AFL, LV)",
      "No personal contacts (WA/LINE/personal email) or country flags on visuals (Brand Policy 6.4.3 & AIDN slide 18)",
      "Official s.AIESEC.or.id link / active CTA (no bit.ly)",
    ],
  },
  {
    step: 3,
    title: "LC Filtering (TL Brand Management)",
    shortTitle: "LC Filtering",
    role: "Team Leader of Brand Management",
    description: "Internal LC AIESEC in Bandung Brand Filtering to check BlueBook, AIDN, and Parahyangan Essence compliance before national submission.",
    checklist: [
      "Tone of voice: Empowering, youth-led, non-partisan & inclusive (BlueBook p. 13)",
      "Only one logo positioning (bookmark OR horizontal, never both; AIDN slide 10-12)",
      "Logged in Marketing Coordination Tools Content Worksheet",
    ],
  },
  {
    step: 4,
    title: "National Brand Filtering (BSC)",
    shortTitle: "National BSC",
    role: "Brand Sub-Committee (BSC) / NST Brand Manager",
    description: "Mandatory national brand filtering by NST Brand Manager / BSC (Mon-Sat, 07:00-18:00 WIB) for all external content before publishing.",
    checklist: [
      "Passed National Brand Filtering in Content Worksheet (Brand Policy 5.9 & AIDN slide 54-55)",
      "Compliant with BlueBook 2022, AIDN Brand Guidelines 2025, and Brand Policy 2025",
      "Proof of publication link prepared for quarterly Brand Audit",
    ],
  },
  {
    step: 5,
    title: "Final Sign-off & Scheduling",
    shortTitle: "Publishing",
    role: "LCVP Brand & Marketing",
    description: "Final local green light by LCVP Brand & Marketing, publishing on official LC Instagram, and submitting publication proof.",
    checklist: [
      "Final campaign & partnership material sign-off",
      "Reels / carousel cover thumbnail ready (4:5 centered focal square; AIDN slide 22)",
      "Official hashtag #AIESECinBandung included & proof uploaded to Content Worksheet",
    ],
  },
];

export const APPROVAL_REQUEST_TEMPLATE = `Hello [TL Brand Management / LCVP Name]! Submitting a content draft for review & approval:

Content Details:
- Content Title: [Content / Campaign Title]
- Product / Initiative: [GV / GTa / GTe / AFL / Brand Awareness]
- Channel: [Instagram Feeds / Reels / Carousel / Story / TikTok]
- Scheduled Publish: [Publish Date & Time]
- Asset & Draft Link: [Google Drive / Figma Link]

Brand Hygiene Checklist:
[x] Color palette matches official AIESEC BlueBook / AIDN HEX codes
[x] Logo clearspace (1/7 L, 1 W) & original proportions preserved (no stretching/shadow)
[x] Official fonts (Lato / Raleway) & product naming verified (GV / GTa / GTe / AFL / LV)
[x] No personal contacts or flags; compliant tone of voice & caption

Looking forward to your feedback and guidance. Thank you!`;

export const STARTER_QUESTIONS = [
  {
    title: "Color Palette & HEX Codes",
    prompt: "Can you share the official AIESEC color palette, HEX codes, and contrast combination rules?",
    category: "Visual Identity",
  },
  {
    title: "Logo Usage Rules",
    prompt: "What are the official AIESEC logo usage rules and clearspace requirements?",
    category: "Branding",
  },
  {
    title: "Product Naming Standards",
    prompt: "What are the official naming rules for AIESEC products like GV, GTa, and GTe?",
    category: "Copywriting",
  },
  {
    title: "Content Approval Workflow",
    prompt: "What is the social media content approval workflow and SOP before publishing?",
    category: "Workflow",
  },
  {
    title: "Tone of Voice & Captions",
    prompt: "What are the AIESEC in Bandung Tone of Voice guidelines for writing Instagram captions?",
    category: "Social Media",
  },
  {
    title: "New Member Day-One Checklist",
    prompt: "As a new Brand & Marketing member at AIESEC in Bandung, what should I prepare in my first week?",
    category: "Onboarding",
  },
];

export const ESCALATION_CONTACTS = [
  {
    role: "Team Leader of Brand Management",
    entity: "AIESEC in Bandung (Local Filtering)",
    responsibility: "Internal LC AiB content & visual filtering against Parahyangan Essence and BlueBook before proposing to national filtering.",
  },
  {
    role: "Brand Sub-Committee (BSC) / NST Brand Manager",
    entity: "AIESEC in Indonesia (National Filtering)",
    responsibility: "Mandatory National Brand Filtering (Mon-Sat, 07:00-18:00 WIB) via Content Worksheet, Brand Policy enforcement, and quarterly Brand Audits.",
  },
  {
    role: "LCVP Brand & Marketing",
    entity: "AIESEC in Bandung (Final Sign-off)",
    responsibility: "Final local branding approval, partnership sign-off, strategy alignment, and critical guideline escalation.",
  },
];
