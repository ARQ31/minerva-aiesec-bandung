// /cta: a newie's CTAs from their mentor, plus Telegram reminders setup.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import { getViewer } from "../../lib/cta/service";
import { getCtaStore } from "../../lib/cta/store";
import { getTelegramConfig } from "../../lib/telegram";
import { PortalShell, SignInCard, NoticeCard } from "../../components/portal-shell";
import { CtaWorkspace } from "../../components/cta-workspace";
import { markDoneAction, reopenAction, unlinkTelegramAction, updateAltEmailsAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your CTAs · Minerva", robots: { index: false, follow: false } };

const SIGN_IN_ERRORS = {
  not_allowed: "This email is not registered by a Team Leader yet. Ask your Team Leader to add your Google email.",
  telegram: "Failed to prepare Telegram link. Please try again.",
};

export default async function CtaPage({ searchParams }) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const viewer = await getViewer(cookieStore.get(SESSION_COOKIE)?.value);

  const navLinks = [
    { href: "/", label: "Chat" },
    { href: "/cta", label: "CTA" },
    ...(viewer.isMentor ? [{ href: "/mentor", label: "Team Leader" }] : []),
    ...(viewer.isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  const shell = (children, email) => (
    <PortalShell
      title="Your CTAs"
      subtitle="Track tasks from your Team Leader, open resource links, and enable Telegram reminders."
      email={email}
      params={params}
      activeHref="/cta"
      logoutNext="/"
      links={navLinks}
    >
      {children}
    </PortalShell>
  );

  if (!viewer.cfg) {
    return shell(<NoticeCard title="Sign-in not configured">Ask an admin to configure Google sign-in settings.</NoticeCard>);
  }

  if (!viewer.email) {
    return shell(
      <>
        {SIGN_IN_ERRORS[params?.error] && (
          <p className="portal-notice portal-err" role="alert">
            {SIGN_IN_ERRORS[params.error]}
          </p>
        )}
        <SignInCard
          title="View CTAs from your Team Leader"
          text="Sign in with the Google account registered by your Team Leader to view CTAs and enable Telegram reminders."
          next="/cta"
        />
      </>
    );
  }

  if (viewer.isMentor && params?.preview !== "1") {
    redirect("/mentor");
  }

  const store = getCtaStore();

  // Mentors/admins not listed as newie get a helpful read-only preview of active CTAs.
  if (!viewer.newie) {
    if (viewer.isMentor && store) {
      let previewCtas = [];
      let loadError = null;
      try {
        previewCtas = await store.listCtas();
      } catch (err) {
        console.warn("[CTA] preview load failed:", err.message);
        loadError = "Failed to load CTAs. Please refresh.";
      }
      return shell(
        <>
          {loadError && (
            <p className="portal-notice portal-err" role="alert">
              {loadError}
            </p>
          )}
          <CtaWorkspace isPreview previewCtas={previewCtas} nowMs={Date.now()} />
        </>,
        viewer.email
      );
    }

    return shell(
      <NoticeCard title={viewer.isMentor ? "Signed in as mentor" : "Not registered yet"}>
        {viewer.isMentor ? (
          <p>
            Manage member CTAs in <a href="/mentor">/mentor</a>.
          </p>
        ) : (
          <p>Email {viewer.email} is not registered yet. Ask your Team Leader to add it.</p>
        )}
      </NoticeCard>,
      viewer.email
    );
  }

  const tg = getTelegramConfig();
  let assignments = [];
  let loadError = null;
    if (store) {
      try {
        // Only this probie's own Drive findings go to the browser (never the
        // other files in a shared CTA folder).
        assignments = (await store.listAssignmentsForNewie(viewer.newie.id)).map(({ drive_summary: s, ...a }) => ({
          ...a,
          drive_summary: s ? { files: s.files || [], freestyle: s.freestyle, typeMismatch: s.typeMismatch, confidence: s.confidence } : null,
        }));
      } catch (err) {
        console.warn("[CTA] load failed:", err.message);
        loadError = "Failed to load CTAs. Please refresh.";
      }
    } else {
      loadError = "Supabase is not configured yet.";
    }

    return shell(
      <>
      {params?.error === "telegram" && (
          <p className="portal-notice portal-err" role="alert">
            {SIGN_IN_ERRORS.telegram}
          </p>
        )}
      {loadError && (
          <p className="portal-notice portal-err" role="alert">
            {loadError}
          </p>
        )}
        <CtaWorkspace
          assignments={assignments}
          newie={viewer.newie}
          telegramEnabled={Boolean(tg)}
          nowMs={Date.now()}
          markDoneAction={markDoneAction}
          reopenAction={reopenAction}
          unlinkTelegramAction={unlinkTelegramAction}
          updateAltEmailsAction={updateAltEmailsAction}
        />
      </>,
      viewer.email
    );
  }
