// Shared header + notices for the signed-in pages (/cta, /mentor, /admin).
import Link from "next/link";
import { formatOkNotice, errorText } from "../lib/cta/messages";
import { MinervaMonogramMark, MinervaWordmark } from "./minerva-logo";
import { PageRibbonBackdrop } from "./brand-ribbons";
import { SupergraphicBackdrop } from "./supergraphic-backdrop";
import { PortalDockHeader } from "./portal-dock-header";
import { PortalThemeToggle } from "./portal-theme-toggle";
import { PortalNoticeBar } from "./portal-notice-bar";
import { PortalNavProgress } from "./portal-nav-progress";

export function PortalShell({
  kicker,
  title,
  subtitle,
  email,
  links = [],
  activeHref,
  headerAction,
  params,
  logoutNext = "/",
  supergraphic = true,
  children,
}) {
  const okFull = formatOkNotice(params?.ok, params);
  const err = params?.e !== undefined ? errorText(params.e) : null;

  const routeKey = `${activeHref || ""}:${params?.days || ""}:${params?.ok || ""}:${params?.e || ""}:${params?.lok || ""}:${params?.le || ""}`;

  return (
    <div className={`portal-root${supergraphic ? " has-supergraphic" : ""}`}>
      <PortalNavProgress routeKey={routeKey} />
      {supergraphic ? (
        <SupergraphicBackdrop className="is-admin" />
      ) : (
        <>
          <div className="surface-dot-grid" aria-hidden="true" />
          <PageRibbonBackdrop variant="scroll" />
        </>
      )}

      <div className={`portal-shell${!email ? " is-gate" : ""}`}>
        <PortalDockHeader>
          <div className="portal-dock-left">
            <Link href="/" className="brand-wrapper portal-brand-link" aria-label="Minerva Home">
              <MinervaWordmark size="sm" showMark={false} />
            </Link>

            {email && (
              <>
                <span className="portal-brand-divider" aria-hidden="true">|</span>
                <span className="portal-account-pill" title={email}>
                  <span className="portal-account-dot" aria-hidden="true" />
                  <span className="portal-account-email">{email}</span>
                </span>
              </>
            )}
          </div>

          <span className="island-divider" aria-hidden="true" />

          <div className="portal-dock-right">
            {links.length > 0 && (
              <nav className="portal-nav" aria-label="Portal navigation">
                {links.map((l) => {
                  const isActive = activeHref && l.href === activeHref;
                  return (
                    <Link
                      key={l.href}
                      className={`portal-nav-link${isActive ? " is-active" : ""}`}
                      href={l.href}
                      aria-current={isActive ? "page" : undefined}
                    >
                      {l.label}
                    </Link>
                  );
                })}
              </nav>
            )}

            {links.length > 0 && <span className="portal-actions-divider" aria-hidden="true" />}

            <div className="portal-topbar-actions">
              <PortalThemeToggle />
              {email && (
                <form action={`/api/auth/logout?next=${encodeURIComponent(logoutNext)}`} method="post">
                  <button type="submit" className="portal-btn portal-btn-ghost portal-btn-sm">
                    Sign Out
                  </button>
                </form>
              )}
            </div>
          </div>
        </PortalDockHeader>

        <div className="portal-body-stage">
          <section className="portal-hero-head">
            <div>
              {kicker && <span className="portal-hero-kicker">{kicker}</span>}
              <h1 className="portal-hero-title">{title}</h1>
              {subtitle && <p className="portal-subtitle">{subtitle}</p>}
            </div>
            {headerAction && <div className="portal-head-action">{headerAction}</div>}
          </section>

          <PortalNoticeBar okMessage={okFull} errMessage={err} />

          <main className="portal-main">{children}</main>
        </div>
      </div>
    </div>
  );
}

export function SignInCard({ title, text, next }) {
  return (
    <div className="portal-gate-card">
      <div className="portal-gate-emblem-wrap">
        <MinervaMonogramMark size={76} className="portal-gate-emblem-svg" />
      </div>
      <h2 className="portal-gate-title">{title}</h2>
      <div className="portal-gate-body">
        <p>{text}</p>
        <a className="portal-btn portal-btn-primary" href={`/api/auth/login?next=${encodeURIComponent(next)}`}>
          Sign in with Google
        </a>
      </div>
    </div>
  );
}

export function NoticeCard({ title, children }) {
  return (
    <div className="portal-gate-card">
      <div className="portal-gate-emblem-wrap">
        <MinervaMonogramMark size={76} className="portal-gate-emblem-svg" />
      </div>
      <h2 className="portal-gate-title">{title}</h2>
      <div className="portal-gate-body">{children}</div>
    </div>
  );
}
