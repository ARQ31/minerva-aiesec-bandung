"use server";

// Unauthenticated POST-only server action for one-click email unsubscribe links.
// Re-verifies the signed token and disables weekly digest without revealing PII.
import { redirect } from "next/navigation";
import { unsubscribeDigestByToken } from "../../../lib/cta/service";

export async function unsubscribeDigestAction(formData) {
  const token = String(formData.get("token") || "");
  let res;
  try {
    res = await unsubscribeDigestByToken(token);
  } catch (err) {
    console.warn("[Digest] unsubscribe failed:", err.message);
    redirect("/mentor/digest?status=error");
  }
  if (!res.ok) {
    redirect("/mentor/digest?status=invalid");
  }
  redirect("/mentor/digest?status=done");
}
