// Shared HTTP helpers: streaming byte-capped body readers and fetch with timeout.

export async function readTextBody(request, maxBytes) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  if (!request.body) return { ok: false };

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false };
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, size, text: new TextDecoder("utf-8").decode(bytes) };
}

export async function readJsonBody(request, maxBytes) {
  const raw = await readTextBody(request, maxBytes);
  if (!raw.ok) return raw;
  try {
    return { ok: true, size: raw.size, body: JSON.parse(raw.text) };
  } catch {
    return { ok: false };
  }
}

export async function fetchWithTimeout(url, init = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const outerSignal = init?.signal;
  if (outerSignal?.aborted) {
    controller.abort(outerSignal.reason);
  }
  const onOuterAbort = () => controller.abort(outerSignal?.reason);
  outerSignal?.addEventListener("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener("abort", onOuterAbort);
  }
}

export function isSameOriginRequest(request, appUrl = null, { requireHeaderInProd = false } = {}) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) {
    return false;
  }
  const allowedOrigins = new Set([new URL(request.url).origin]);
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {}
  }
  const origin = request.headers.get("origin");
  if (origin) return allowedOrigins.has(origin);
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  if (fetchSite === "same-origin") return true;
  return !(requireHeaderInProd && process.env.NODE_ENV === "production");
}
