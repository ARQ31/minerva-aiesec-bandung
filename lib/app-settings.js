// Runtime feature toggles stored in public.app_settings (Supabase PostgREST).
// Reuses the existing app_settings table created by supabase/schema-learning.sql.
import { createPostgrest, supabaseEnv } from "./store/postgrest";

const enc = encodeURIComponent;
const SETTING_TTL_MS = 60 * 1000;
export const IMAGE_UPLOAD_SETTING_KEY = "image_upload_enabled";

export function createAppSettingsStore(call) {
  let imageUploadCache = { value: null, expiresAt: 0 };

  return {
    async isImageUploadEnabled(now = Date.now()) {
      if (imageUploadCache.value !== null && now < imageUploadCache.expiresAt) {
        return imageUploadCache.value;
      }
      try {
        const rows = await call(
          `app_settings?select=value&key=eq.${enc(IMAGE_UPLOAD_SETTING_KEY)}&limit=1`
        );
        const val = rows?.[0]?.value === true;
        imageUploadCache = { value: val, expiresAt: now + SETTING_TTL_MS };
        return val;
      } catch (err) {
        console.warn("[Settings] isImageUploadEnabled failed:", err.message);
        return false;
      }
    },

    async setImageUploadEnabled(enabled) {
      const next = Boolean(enabled);
      await call("app_settings?on_conflict=key", {
        method: "POST",
        body: {
          key: IMAGE_UPLOAD_SETTING_KEY,
          value: next,
          updated_at: new Date().toISOString(),
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      imageUploadCache = { value: next, expiresAt: Date.now() + SETTING_TTL_MS };
      return next;
    },
  };
}

let cachedKey = null;
let cachedStore = null;

export function getAppSettingsStore(env = process.env) {
  const cfg = supabaseEnv(env);
  if (!cfg) return null;
  const key = `${cfg.url}\0${cfg.serviceKey}`;
  if (cachedStore && cachedKey === key) return cachedStore;
  cachedKey = key;
  cachedStore = createAppSettingsStore(createPostgrest(cfg));
  return cachedStore;
}

export async function isImageUploadEnabled(now = Date.now()) {
  const store = getAppSettingsStore();
  if (!store) return false;
  return store.isImageUploadEnabled(now);
}

export async function setImageUploadEnabled(enabled) {
  const store = getAppSettingsStore();
  if (!store) throw new Error("Supabase is not configured.");
  return store.setImageUploadEnabled(enabled);
}
