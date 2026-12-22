// /mentor: register newies and assign CTAs. Mentors = MENTOR_EMAILS + admins.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import { getViewer, getWeeklyDigestPref } from "../../lib/cta/service";
import { getCtaStore } from "../../lib/cta/store";
import { getDriveConfig, getCtaDriveRoot } from "../../lib/drive";
import { getGmailConfig } from "../../lib/gmail";
import { PortalShell, SignInCard, NoticeCard } from "../../components/portal-shell";
import { MentorWorkspace } from "../../components/mentor-workspace";
import {
  addNewieAction,
  updateNewieAction,
  removeNewieAction,
  createCtaAction,
  updateCtaAction,
  deleteCtaAction,
  toggleAssignmentByMentorAction,
  nudgeCtaAction,
  reviewAssignmentAction,
  checkCtaNowAction,
  setWeeklyDigestAction,
  sendDigestPreviewAction,
} from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team Leader Workspace", robots: { index: false, follow: false } };

const SIGN_IN_ERRORS = { not_allowed: "This Google account is not registered as a Team Leader." };

export default async function MentorPage({ searchParams }) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const viewer = await getViewer(cookieStore.get(SESSION_COOKIE)?.value);
  const shell = (children, email) => (
    <PortalShell
      title="Team Leader Workspace"
      subtitle="Manage tasks, WIB deadlines, and member completion progress."
      logoutNext="/"
      email={email}
      params={params}
      activeHref="/mentor"
      links={[
        { href: "/", label: "Chat" },
        { href: "/mentor", label: "Team Leader" },
        ...(viewer.isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
      ]}
    >
      {children}
    </PortalShell>
  );

  if (!viewer.cfg) {
    return shell(<NoticeCard title="Sign-in not configured">Configure Google sign-in and MENTOR_EMAILS in .env.local (see README).</NoticeCard>);
  }
  if (!viewer.email) {
    return shell(
      <>
        {SIGN_IN_ERRORS[params?.error] && <p className="portal-notice portal-err">{SIGN_IN_ERRORS[params.error]}</p>}
        <SignInCard title="Sign in as Team Leader" text="This page is for Team Leaders assigning CTAs to team members." next="/mentor" />
      </>
    );
  }
  if (!viewer.isMentor) {
    return shell(
      <NoticeCard title="Not a Team Leader account">
        <p>This account is not registered as a mentor. {viewer.newie ? <>Your CTAs are on <a href="/cta">/cta</a>.</> : null}</p>
      </NoticeCard>,
      viewer.email
    );
  }

  const store = getCtaStore();
  if (!store) {
    return shell(<NoticeCard title="Supabase not configured">Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then run supabase/schema-cta.sql.</NoticeCard>, viewer.email);
  }

  let newies = [];
  let ctas = [];
  let weeklyDigestEnabled = true;
  let loadError = null;
  try {
    [newies, ctas, weeklyDigestEnabled] = await Promise.all([
      store.listNewies(),
      store.listCtas(),
      getWeeklyDigestPref(viewer),
    ]);
  } catch (err) {
    console.warn("[Mentor] load failed:", err.message);
    loadError = "Failed to load data. Make sure supabase/schema-cta.sql has been run.";
  }

  return shell(
    <>
      {loadError && (
        <p className="portal-notice portal-err" role="alert">
          {loadError}
        </p>
      )}
      <MentorWorkspace
        ctas={ctas}
        newies={newies}
        nowMs={Date.now()}
        createCtaAction={createCtaAction}
        updateCtaAction={updateCtaAction}
        deleteCtaAction={deleteCtaAction}
        addNewieAction={addNewieAction}
        updateNewieAction={updateNewieAction}
        removeNewieAction={removeNewieAction}
        toggleAssignmentByMentorAction={toggleAssignmentByMentorAction}
        nudgeCtaAction={nudgeCtaAction}
        reviewAssignmentAction={reviewAssignmentAction}
        checkCtaNowAction={checkCtaNowAction}
        setWeeklyDigestAction={setWeeklyDigestAction}
        sendDigestPreviewAction={sendDigestPreviewAction}
        weeklyDigestEnabled={weeklyDigestEnabled}
        gmailEnabled={Boolean(getGmailConfig())}
        driveEnabled={Boolean(getDriveConfig() && getCtaDriveRoot())}
      />
    </>,
    viewer.email
  );
}
