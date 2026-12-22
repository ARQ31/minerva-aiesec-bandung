import Link from "next/link";
import { SupergraphicBackdrop } from "./supergraphic-backdrop";
import { PortalDockHeader } from "./portal-dock-header";
import { BrandThemeTrigger } from "./brand-theme-trigger";
import { MobileNavMenu } from "./mobile-nav-menu";

const NAV_LINKS = [
  { key: "chat", href: "/", label: "Chat", active: false },
  { key: "brand-kit", href: "/brand-kit", label: "Brand Kit", active: false },
  { key: "privacy", href: "/privacy", label: "Privacy", active: true },
];

export const PRIVACY_SECTIONS = [
  {
    id: "overview",
    heading: "1. Overview and Scope",
    paragraphs: [
      "Minerva (minerva-pi-wine.vercel.app) is an internal brand guideline, onboarding, and campaign workflow assistant built for members and Team Leaders of AIESEC in Bandung.",
      "This Privacy Policy explains what information Minerva processes when team members chat with the assistant or sign in with Google to use internal workspaces (/cta, /mentor, and /admin).",
    ],
  },
  {
    id: "google-signin",
    heading: "2. Google Sign-In Authentication",
    paragraphs: [
      "When signing in via Google OAuth (openid email scopes), Minerva receives only your verified email address to check internal allowlists and team records.",
      "Authorized sessions are stored as an HTTP-only, HMAC-signed session cookie (minerva_admin). Unrecognized or external Google accounts are denied access and are not granted workspaces.",
    ],
  },
  {
    id: "workspace-apis",
    heading: "3. Google Workspace APIs (Official Team Sender Account)",
    paragraphs: [
      "When enabled by team administrators, Minerva's official sender account uses restricted Google OAuth credentials strictly to automate internal workflows requested by authenticated Team Leaders and members:",
    ],
    items: [
      "Gmail (gmail.send): delivers task reminders, Team Leader review updates, and weekly Team Leader summaries.",
      "Google Calendar (calendar.events): creates or updates CTA deadline calendar slots and invites assigned members.",
      "Google Docs & Drive (drive.file, documents.readonly, and read-only Service Account folder viewer): generates Raw Material Google Docs briefs initiated by an authenticated team member and verifies uploaded deliverable files in Team Leader-linked CTA folders.",
    ],
  },
  {
    id: "storage-and-logs",
    heading: "4. Browser Storage, Logs, and Telegram",
    paragraphs: [
      "Chat history and personal onboarding progress live locally inside your browser (localStorage) and can be deleted anytime using the History drawer.",
      "Questions, feedback votes, and Team Leader-approved notes may be stored without arbitrary personal tracking cookies in Minerva's database solely to power quality analytics in /admin and improve guidance accuracy. Members who optionally link Telegram provide their Telegram chat identifier so Minerva can send CTA deadline notifications.",
    ],
  },
  {
    id: "data-use",
    heading: "5. Data Retention, Sharing, and Google API Compliance",
    paragraphs: [
      "Minerva never sells, rents, or shares personal information or Google Workspace data with third-party advertisers, data brokers, or unrelated external services.",
      "Minerva's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.",
    ],
  },
  {
    id: "contact",
    heading: "6. Contact and Data Removal Requests",
    paragraphs: [
      "You can clear local conversation history in your browser at any time, sign out to revoke your session cookie, or contact AIESEC in Bandung Brand & Marketing leadership at ariq.marwan2004@gmail.com to update or remove registered member records.",
    ],
  },
];

export function PrivacyPolicyView() {
  return (
    <div className="portal-root has-supergraphic">
      <a href="#privacy-main" className="skip-to-content">
        Skip to main content
      </a>

      <SupergraphicBackdrop className="is-admin" />

      <div className="portal-shell privacy-shell">
        <PortalDockHeader className="has-mobile-menu">
          <div className="portal-dock-left">
            <BrandThemeTrigger className="brand-wrapper portal-brand-link" />
          </div>

          <span className="island-divider" aria-hidden="true" />

          <div className="portal-dock-right">
            <nav className="portal-nav" aria-label="Privacy navigation">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  className={`portal-nav-link${item.active ? " is-active" : ""}`}
                  aria-current={item.active ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            <div className="portal-topbar-actions privacy-dock-actions">
              <MobileNavMenu items={NAV_LINKS} />
            </div>
          </div>
        </PortalDockHeader>

        <main id="privacy-main" className="privacy-stage">
          <header className="privacy-hero">
            <span className="portal-hero-kicker">AIESEC in Bandung</span>
            <h1 className="portal-hero-title">Privacy Policy</h1>
            <p className="portal-subtitle">
              Effective December 2026 · Internal brand and workflow assistant (minerva-pi-wine.vercel.app)
            </p>
          </header>

          <article className="privacy-card" aria-label="Privacy Policy details">
            {PRIVACY_SECTIONS.map((sec) => (
              <section key={sec.id} className="privacy-section">
                <h2 className="privacy-section-title">{sec.heading}</h2>
                {sec.paragraphs.map((text, idx) => (
                  <p key={`${sec.id}-p-${idx}`} className="privacy-copy">
                    {text}
                  </p>
                ))}
                {Array.isArray(sec.items) && (
                  <ul className="privacy-list">
                    {sec.items.map((item, idx) => (
                      <li key={`${sec.id}-li-${idx}`}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </article>
        </main>
      </div>
    </div>
  );
}
