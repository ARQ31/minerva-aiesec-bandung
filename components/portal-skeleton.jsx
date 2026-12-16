// Composed route skeleton matching PortalShell geometry (zero full-screen spinner, zero glow).
import { SupergraphicBackdrop } from "./supergraphic-backdrop";

export function PortalSkeleton({ variant = "cta", supergraphic = true }) {
  const kpiCount = variant === "admin" ? 5 : variant === "mentor" ? 4 : 2;
  return (
    <div className={`portal-root${supergraphic ? " has-supergraphic" : ""}`}>
      <div className="portal-progress-bar is-active" aria-hidden="true" />
      {supergraphic && <SupergraphicBackdrop className="is-admin" />}
      <div className="portal-shell" aria-busy="true" aria-label="Memuat halaman...">
        <div className="app-header portal-dock is-island portal-skel-dock">
          <span className="portal-skeleton portal-skel-brand" />
          <span className="portal-skeleton portal-skel-nav" />
        </div>

        <div className="portal-body-stage">
          <div className="portal-skel-hero">
            <span className="portal-skeleton portal-skel-title" />
            <span className="portal-skeleton portal-skel-sub" />
          </div>

          <div
            className={`portal-skel-grid${kpiCount === 2 ? " is-two" : ""}`}
            aria-hidden="true"
          >
            {Array.from({ length: kpiCount }).map((_, i) => (
              <div key={i} className="portal-skel-card">
                <span className="portal-skeleton portal-skel-line is-short" />
                <span className="portal-skeleton portal-skel-line is-num" />
              </div>
            ))}
          </div>

          <div className="portal-skel-panel" aria-hidden="true">
            <span className="portal-skeleton portal-skel-line is-med" />
            <div className="portal-skel-rows">
              <span className="portal-skeleton portal-skel-row" />
              <span className="portal-skeleton portal-skel-row" />
              <span className="portal-skeleton portal-skel-row" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
