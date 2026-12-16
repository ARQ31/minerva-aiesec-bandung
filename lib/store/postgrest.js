// Minimal Supabase PostgREST client (server only: uses the service role key).

export function createPostgrest({ url, serviceKey, timeoutMs = 8000 }) {
  // Accept the project URL with or without a trailing "/rest/v1" (a common
  // copy-paste from the Supabase API page).
  const projectUrl = url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const base = `${projectUrl}/rest/v1`;
  const key = serviceKey.trim();

  return async function call(path, { method = "GET", body, prefer, headers = {} } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}/${path}`, {
        method,
        headers: {
          apikey: key,
          // Legacy service_role keys are JWTs and go in Authorization too.
          // New-style secret keys (sb_secret_...) only go in the apikey header.
          ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
          "Content-Type": "application/json",
          ...(prefer ? { Prefer: prefer } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`);
        err.status = res.status;
        try {
          err.code = JSON.parse(text).code;
        } catch {}
        throw err;
      }
      return text ? JSON.parse(text) : null;
    } finally {
      clearTimeout(timer);
    }
  };
}

export function supabaseEnv(env = process.env) {
  return env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ? { url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY }
    : null;
}
