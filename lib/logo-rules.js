// Logo Do's and Don'ts sourced from AIESEC BlueBook 2022.
//
// How to add example images (1:1 square ratio):
//   1. Place image files inside public/brand/
//   2. Set the `image` field to its path, e.g., image: "/brand/logo-do-1.png"
//   3. (Optional) set `imageAlt` for accessible description
// While `image` is empty, cards render a placeholder showing `suggestedFile`.

export const LOGO_RULE_GROUPS = [
  { id: "aiesec-logo", label: "The AIESEC Logo", source: "AIESEC BlueBook 2022" },
  { id: "human-logo", label: "The AIESEC Human", source: "AIESEC BlueBook 2022" },
];

export const LOGO_RULES = [
  // ---------------------------------------------------------------
  // THE AIESEC LOGO - DO (p. 18)
  // ---------------------------------------------------------------
  {
    id: "logo-do-1",
    group: "aiesec-logo",
    type: "do",
    title: "Use horizontal orientation",
    description:
      "The AIESEC Logo may only be used horizontally. It represents how AIESEC empowers young people to discover and develop their potential toward a clearer, stronger future.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-do-1.png",
  },
  {
    id: "logo-do-2",
    group: "aiesec-logo",
    type: "do",
    title: "Choose one of the four official color variants",
    description:
      "Use one of the four official color variants depending on whichever reads most clearly against your background or design.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-do-2.png",
  },
  {
    id: "logo-do-3",
    group: "aiesec-logo",
    type: "do",
    title: "Maintain safe clearspace",
    description:
      "Leave at least 1/7 Logo Length of clearspace on the left and right sides, and 1 Logo Width above and below. The logo must never be altered and must always follow the guidelines.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-do-3.png",
  },

  // ---------------------------------------------------------------
  // THE AIESEC LOGO - DON'T (p. 19) - 8 rules
  // ---------------------------------------------------------------
  {
    id: "logo-dont-1",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not change the font",
    description: "Never replace the official logo typeface with any other font.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-1.png",
  },
  {
    id: "logo-dont-2",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not change official colors",
    description: "Never recolor the logo outside the four official color variants.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-2.png",
  },
  {
    id: "logo-dont-3",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not squish or skew",
    description: "Never stretch, flatten, or slant the proportions of the logo.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-3.png",
  },
  {
    id: "logo-dont-4",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not rotate the logo",
    description: "Never rotate the logo in any direction.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-4.png",
  },
  {
    id: "logo-dont-5",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not place on busy backgrounds",
    description: "Never place the logo over cluttered or highly detailed backgrounds.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-5.png",
  },
  {
    id: "logo-dont-6",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not invade logo clearspace",
    description: "Never place any text, graphics, or badges inside the logo's clearspace zone.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-6.png",
  },
  {
    id: "logo-dont-7",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not alter opacity",
    description: "Never reduce or modify the logo's opacity below 100%.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-7.png",
  },
  {
    id: "logo-dont-8",
    group: "aiesec-logo",
    type: "dont",
    title: "Do not add drop shadows",
    description: "Never apply shadow effects to the logo.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "logo-dont-8.png",
  },

  // ---------------------------------------------------------------
  // THE AIESEC HUMAN - DO (p. 21-22)
  // ---------------------------------------------------------------
  {
    id: "human-do-1",
    group: "human-logo",
    type: "do",
    title: "Use only white or blue on flat backgrounds",
    description:
      "The AIESEC Human must only appear in white or blue on a flat-colored background. It reminds us of our purpose: looking to the future and constantly moving forward.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-do-1.png",
  },
  {
    id: "human-do-2",
    group: "human-logo",
    type: "do",
    title: "Adapt background color for campaigns",
    description:
      "The background color may change to represent specific dates or campaigns aligned with AIESEC's purpose, as long as the Human remains white or blue.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-do-2.png",
  },
  {
    id: "human-do-3",
    group: "human-logo",
    type: "do",
    title: "Maintain safe clearspace",
    description:
      "Leave at least 1/3 Logo Length on the left and right sides, and 1/4 Logo Width above and below. The blue guide marks the minimum perimeter space.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-do-3.png",
  },
  {
    id: "human-do-4",
    group: "human-logo",
    type: "do",
    title: "Use as a compact icon",
    description:
      "Always use the AIESEC Human as the icon for profile pictures, favicons, or any touchpoint requiring a compact mark.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-do-4.png",
  },
  {
    id: "human-do-5",
    group: "human-logo",
    type: "do",
    title: "Use as a watermark",
    description:
      "Watermarks keep our content recognizable while keeping layouts clean and simple. Watermark templates are available in AIESEC BlueBook 2022.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-do-5.png",
  },

  // ---------------------------------------------------------------
  // THE AIESEC HUMAN - DON'T (p. 23) - 7 rules
  // ---------------------------------------------------------------
  {
    id: "human-dont-1",
    group: "human-logo",
    type: "dont",
    title: "Do not change official colors",
    description: "Never alter official colors. The AIESEC Human may only be white or blue.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-1.png",
  },
  {
    id: "human-dont-2",
    group: "human-logo",
    type: "dont",
    title: "Do not squish or skew",
    description: "Never stretch, flatten, or slant the proportions.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-2.png",
  },
  {
    id: "human-dont-3",
    group: "human-logo",
    type: "dont",
    title: "Do not rotate the logo",
    description: "Never rotate the AIESEC Human in any direction.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-3.png",
  },
  {
    id: "human-dont-4",
    group: "human-logo",
    type: "dont",
    title: "Do not place on busy backgrounds",
    description: "Never place the mark over cluttered or highly detailed backgrounds.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-4.png",
  },
  {
    id: "human-dont-5",
    group: "human-logo",
    type: "dont",
    title: "Do not invade logo clearspace",
    description: "Never place any element inside the logo's safe clearspace.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-5.png",
  },
  {
    id: "human-dont-6",
    group: "human-logo",
    type: "dont",
    title: "Do not alter opacity",
    description: "Never lower or modify the logo's opacity from full.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-6.png",
  },
  {
    id: "human-dont-7",
    group: "human-logo",
    type: "dont",
    title: "Do not add drop shadows",
    description: "Never apply shadow effects to the mark.",
    source: "AIESEC BlueBook 2022",
    image: "",
    imageAlt: "",
    suggestedFile: "human-dont-7.png",
  },
];
