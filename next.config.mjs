const isDev = process.env.NODE_ENV !== "production";

function devAllowedOrigins() {
  if (!isDev || !process.env.APP_URL) return undefined;
  try {
    const { hostname } = new URL(process.env.APP_URL);
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return [hostname];
    }
  } catch {}
  return undefined;
}

function supabaseOrigin() {
  const raw = String(process.env.SUPABASE_URL || "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw.replace(/\/rest\/v1\/?$/, ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : "";
  } catch {
    return "";
  }
}

const sbOrigin = supabaseOrigin();

// Content Security Policy. Next.js needs inline scripts (and eval in dev for
// hot reload). External resources: Google Fonts and the Supabase origin (direct PDF uploads).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  `connect-src 'self'${sbOrigin ? ` ${sbOrigin}` : ""}${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  ...(isDev
    ? []
    : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const allowedDevOrigins = devAllowedOrigins();

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || (isDev ? ".next-dev" : ".next"),
  ...(allowedDevOrigins ? { allowedDevOrigins } : {}),
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  serverExternalPackages: ["@napi-rs/canvas", "unpdf"],
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
