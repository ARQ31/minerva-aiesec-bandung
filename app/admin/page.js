// /admin: feedback & usage dashboard for the Brand & Marketing team.
// Server component: the session cookie is checked here, data never reaches
// the browser unless the visitor is an allowed admin.
import { cookies } from "next/headers";
import Link from "next/link";
import { DownloadSimple } from "@phosphor-icons/react/ssr";
import { getAuthConfig, readSession, readUserSession, SESSION_COOKIE } from "../../lib/admin-auth";
import { getStore } from "../../lib/store";
import { computeStats } from "../../lib/admin-stats";
import { PortalShell, NoticeCard } from "../../components/portal-shell";
import { AdminDashboard } from "../../components/admin-dashboard";
import { LearningReview } from "../../components/learning-review";
import { KbManager } from "../../components/kb-manager";
import { FeatureSettings } from "../../components/feature-settings";
import { getLearningStore } from "../../lib/learning/store";
import { getKbUploadStore } from "../../lib/kb/upload-store";
import { isImageUploadEnabled } from "../../lib/app-settings";
import { learningOkText, learningErrorText } from "../../lib/learning/messages";
import { toggleImageUploadAction } from "./settings-actions";
import {
  approveLessonAction,
  rejectLessonAction,
  disableLessonAction,
  enableLessonAction,
  editApproveLessonAction,
  processNowAction,
  toggleCaptureAction,
} from "./learning-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Minerva Admin", robots: { index: false, follow: false } };

const ALLOWED_DAYS = [7, 30, 90];

const ERRORS = {
  not_allowed: "This Google account is not on the admin list.",
  not_admin: "This account is not an admin. Members can open /cta, Team Leaders can open /mentor.",
  unverified_email: "Google email is not verified.",
  invalid_state: "Sign-in session expired. Please try again.",
  token_exchange_failed: "Google sign-in failed. Please try again.",
  google_unreachable: "Could not reach Google. Please try again.",
  missing_code: "Sign-in cancelled.",
};

function AdminRangeHeader({ days }) {
  return (
    <div className="admin-head-tools">
      <div className="portal-segmented" role="group" aria-label="Analytics time range">
        {ALLOWED_DAYS.map((d) => (
          <Link
            key={d}
            href={`/admin?days=${d}`}
            scroll={false}
            className={`portal-seg-btn${d === days ? " is-active" : ""}`}
            aria-current={d === days ? "page" : undefined}
          >
            {d} days
          </Link>
        ))}
      </div>
      <a className="portal-btn portal-btn-secondary" href={`/api/admin/export?days=${days}`}>
        <DownloadSimple size={15} weight="bold" aria-hidden="true" />
        <span>Export CSV</span>
      </a>
    </div>
  );
}

export default async function AdminPage({ searchParams }) {
  const params = await searchParams;
  const rawDays = Number(params?.days);
  const days = ALLOWED_DAYS.includes(rawDays) ? rawDays : 30;
  const cfg = getAuthConfig();

  const shell = (children, email, action) => (
    <PortalShell
      supergraphic
      title="Website Analytics"
      subtitle="Monitor daily interaction volume (WIB), AI pipeline health, and answer inspection."
      logoutNext="/"
      email={email}
      params={params}
      activeHref="/admin"
      headerAction={action}
      links={[
        { href: "/", label: "Chat" },
        { href: "/mentor", label: "Team Leader" },
        { href: "/admin", label: "Admin" },
      ]}
    >
      {children}
    </PortalShell>
  );

  if (!cfg) {
    return shell(
      <NoticeCard title="Admin sign-in not configured">
        <p>
          Set <code>GOOGLE_OAUTH_CLIENT_ID</code>, <code>GOOGLE_OAUTH_CLIENT_SECRET</code>, <code>ADMIN_EMAILS</code>,{" "}
          <code>ADMIN_SESSION_SECRET</code> (min. 32 characters), and <code>APP_URL</code> in <code>.env.local</code>. See README.
        </p>
      </NoticeCard>
    );
  }

  const cookieStore = await cookies();
  const cookieValue = cookieStore.get(SESSION_COOKIE)?.value;
  const session = readSession(cfg, cookieValue);
  if (!session) {
    // Signed in, but as a mentor or newie: say so instead of asking to sign in again.
    const error = ERRORS[readUserSession(cfg, cookieValue) ? "not_admin" : params?.error];
    return shell(
      <NoticeCard title="Sign in as admin">
        {error && <p className="portal-notice portal-err">{error}</p>}
        <p>This page is for the Brand &amp; Marketing team. Sign in with a registered admin Google account.</p>
        <a className="portal-btn portal-btn-primary" href="/api/auth/login">
          Sign in with Google
        </a>
      </NoticeCard>
    );
  }

  const store = getStore();
  if (store.name === "disabled") {
    return shell(
      <NoticeCard title="Storage not configured">
        <p>
          Set <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in <code>.env.local</code>, then run{" "}
          <code>supabase/schema.sql</code> in the Supabase SQL Editor.
        </p>
      </NoticeCard>,
      session.email
    );
  }

  let logs = [];
  let loadError = null;
  try {
    logs = await store.listLogs({ sinceIso: new Date(Date.now() - days * 86_400_000).toISOString() });
  } catch (err) {
    console.warn("[Admin] listLogs failed:", err.message);
    loadError = "Failed to load data from Supabase. Check your connection and tables.";
  }
  const s = computeStats(logs, { days });

  let pendingLessons = [];
  let approvedLessons = [];
  let inactiveLessons = [];
  let pendingCandidates = 0;
  let captureEnabled = true;
  let learningLoadError = null;
  const learningStore = getLearningStore();
  if (learningStore) {
    try {
      [pendingLessons, approvedLessons, inactiveLessons, pendingCandidates, captureEnabled] = await Promise.all([
        learningStore.listLessons(["pending_review"]),
        learningStore.listLessons(["approved"]),
        learningStore.listLessons(["rejected", "disabled"]),
        learningStore.countPendingCandidates(),
        learningStore.isCaptureEnabled(),
      ]);
    } catch (err) {
      console.warn("[Admin] learning data load failed:", err.message);
      learningLoadError =
        "Self-learning tables are not ready in Supabase yet. Run supabase/schema-learning.sql first.";
    }
  }

  let learningOk = learningOkText(params?.lok);
  if (params?.lok === "processed" && learningOk) {
    const lc = Number(params?.lc) || 0;
    const lm = Number(params?.lm) || 0;
    const ld = Number(params?.ld) || 0;
    learningOk = `${learningOk} (${lc} new, ${lm} merged, ${ld} discarded).`;
  }
  const learningErr = learningErrorText(params?.le);

  const [kbResult, imageUploadEnabled] = await Promise.all([
    (async () => {
      const kbStore = getKbUploadStore();
      if (!kbStore) return { docs: [], jobs: [], error: null };
      try {
        const [docs, jobs] = await Promise.all([kbStore.listDocuments(), kbStore.listJobs(20)]);
        return { docs, jobs, error: null };
      } catch (err) {
        console.warn("[Admin] KB data load failed:", err.message);
        return {
          docs: [],
          jobs: [],
          error: "Knowledge base upload tables are not ready in Supabase yet. Run supabase/schema-kb-upload.sql first.",
        };
      }
    })(),
    isImageUploadEnabled(),
  ]);
  const kbDocuments = kbResult.docs;
  const kbJobs = kbResult.jobs;
  const kbLoadError = kbResult.error;

  return shell(
    <>
      {loadError && (
        <p className="portal-notice portal-err" role="alert">
          {loadError}
        </p>
      )}
      <AdminDashboard stats={s} days={days} />
      <FeatureSettings
        imageUploadEnabled={imageUploadEnabled}
        toggleImageUploadAction={toggleImageUploadAction}
      />
      <KbManager initialDocuments={kbDocuments} initialJobs={kbJobs} loadError={kbLoadError} />
      <LearningReview
        pending={pendingLessons}
        approved={approvedLessons}
        inactive={inactiveLessons}
        pendingCandidates={pendingCandidates}
        captureEnabled={captureEnabled}
        noticeOk={learningOk}
        noticeErr={learningErr}
        loadError={learningLoadError}
        approveAction={approveLessonAction}
        rejectAction={rejectLessonAction}
        disableAction={disableLessonAction}
        enableAction={enableLessonAction}
        editApproveAction={editApproveLessonAction}
        processNowAction={processNowAction}
        toggleCaptureAction={toggleCaptureAction}
      />
    </>,
    session.email,
    <AdminRangeHeader days={days} />
  );
}
