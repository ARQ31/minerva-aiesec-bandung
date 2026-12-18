import { Lato, JetBrains_Mono, Instrument_Serif } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const lato = Lato({
  weight: ["300", "400", "700", "900"],
  subsets: ["latin"],
  variable: "--font-lato",
  display: "swap",
});

const raleway = localFont({
  src: "./fonts/raleway-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-raleway",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  weight: ["400"],
  style: ["italic", "normal"],
  subsets: ["latin"],
  variable: "--font-instrument-serif",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata = {
  title: "Minerva · AI Onboarding Buddy & Brand Assistant, AIESEC in Bandung",
  description:
    "Interactive AI Onboarding Buddy for the Brand & Marketing team and members at AIESEC in Bandung. Visual guidelines, HEX color palette, logo rules, and content SOPs.",
  keywords: [
    "AIESEC",
    "AIESEC in Bandung",
    "Brand Marketing",
    "Marketing Onboarding",
    "Brand Guidelines",
    "AI Buddy",
    "Minerva",
  ],
  authors: [{ name: "Ariq Marwan Permana | Team Member of Brand Management 2026-2027" }],
  verification: {
    google: "JqAcW5WDOQmHItjopcu5LTYKdYMM2WtOS4RpWAtY73M",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${lato.variable} ${raleway.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('aiesec_buddy_theme')||'light';document.documentElement.setAttribute('data-theme',t)}catch(e){}",
          }}
        />
        <link rel="icon" href="/favicon.ico" sizes="any" />
      </head>
      <body>{children}</body>
    </html>
  );
}
