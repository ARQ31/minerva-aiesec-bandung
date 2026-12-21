"use server";

// Admin server action for global runtime feature toggles stored in public.app_settings.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "../../lib/admin-auth";
import { getViewer } from "../../lib/cta/service";
import { rateLimit } from "../../lib/rate-limit";
import { getAppSettingsStore } from "../../lib/app-settings";

export async function toggleImageUploadAction(formData) {
  const cookieStore = await cookies();
  const viewer = await getViewer(cookieStore.get(SESSION_COOKIE)?.value);
  if (!viewer?.isAdmin || !viewer?.email) {
    return { ok: false, error: "Only admins can update chat settings." };
  }
  const rl = await rateLimit(`admin_settings:${viewer.email}`, { limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    return { ok: false, error: "Too many requests. Please wait a moment." };
  }
  const store = getAppSettingsStore();
  if (!store) {
    return { ok: false, error: "Supabase is not configured yet." };
  }

  const next = String(formData.get("enabled") || "") === "1";
  try {
    await store.setImageUploadEnabled(next);
  } catch (err) {
    console.warn("[Settings] toggleImageUpload failed:", err.message);
    return {
      ok: false,
      error: "Failed to save setting. Make sure supabase/schema-learning.sql has been run.",
    };
  }
  revalidatePath("/admin");
  revalidatePath("/");
  return {
    ok: true,
    enabled: next,
    message: next
      ? "Design image upload enabled."
      : "Design image upload disabled. Button is hidden and uploads are blocked.",
  };
}
