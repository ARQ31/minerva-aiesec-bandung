// Unauthenticated unsubscribe confirmation page for weekly mentor digests.
// Never mutates state on GET (email scanners prefetch links). Displays no PII.
import Link from "next/link";
import { verifyUnsubscribeToken } from "../../../lib/cta/service";
import { PortalShell, NoticeCard } from "../../../components/portal-shell";
import { ActionButton } from "../../../components/action-button";
import { unsubscribeDigestAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Weekly Digest Preferences",
  robots: { index: false, follow: false },
};

export default async function MentorDigestUnsubscribePage({ searchParams }) {
  const params = await searchParams;
  const status = String(params?.status || "");
  const token = String(params?.t || "");

  let content;
  if (status === "done") {
    content = (
      <NoticeCard title="Unsubscribed from weekly digest">
        <p>You will no longer receive weekly CTA summary emails. You can re-enable them anytime on the Team Leader Workspace.</p>
        <p style={{ marginTop: 14 }}>
          <Link href="/mentor" className="portal-btn portal-btn-primary">
            Open Team Leader Workspace
          </Link>
        </p>
      </NoticeCard>
    );
  } else if (status === "error") {
    content = (
      <NoticeCard title="Unable to update preferences">
        <p>Something went wrong while updating your digest preference. Please try again later or manage it in the Team Leader Workspace.</p>
      </NoticeCard>
    );
  } else {
    const valid = status !== "invalid" && Boolean(verifyUnsubscribeToken(token));
    if (!valid) {
      content = (
        <NoticeCard title="Invalid or expired link">
          <p>This unsubscribe link is invalid or has expired. You can manage your weekly digest preference anytime at /mentor.</p>
          <p style={{ marginTop: 14 }}>
            <Link href="/mentor" className="portal-btn portal-btn-secondary">
              Go to Team Leader Workspace
            </Link>
          </p>
        </NoticeCard>
      );
    } else {
      content = (
        <NoticeCard title="Unsubscribe from weekly digest?">
          <p>Confirm below to stop receiving Minerva weekly CTA summary emails on Sunday evenings.</p>
          <form action={unsubscribeDigestAction} style={{ marginTop: 16 }}>
            <input type="hidden" name="token" value={token} />
            <ActionButton
              label="Unsubscribe"
              pendingLabel="Updating..."
              className="portal-btn portal-btn-primary"
            />
          </form>
        </NoticeCard>
      );
    }
  }

  return (
    <PortalShell
      title="Weekly Digest Preferences"
      subtitle="Manage your Minerva weekly Team Leader email digest."
      links={[
        { href: "/", label: "Chat" },
        { href: "/mentor", label: "Mentor" },
      ]}
    >
      {content}
    </PortalShell>
  );
}
