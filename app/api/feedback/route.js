import { NextResponse } from "next/server";
import { getStore } from "../../../lib/store";
import { rateLimit, getClientIp } from "../../../lib/rate-limit";
import { readJsonBody, isSameOriginRequest } from "../../../lib/http";
import { SESSION_COOKIE, readCookie } from "../../../lib/admin-auth";
import { getViewer } from "../../../lib/cta/service";
import { captureThumbsCorrection } from "../../../lib/learning/capture";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_CHARS = 2000;

// POST { logId, rating: 1 | -1, comment? } -> saves feedback for one answer.
export async function POST(request) {
  if (!isSameOriginRequest(request, process.env.APP_URL, { requireHeaderInProd: true })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const limit = await rateLimit(`fb:${getClientIp(request)}`, { limit: 30 });
  if (!limit.ok) {
    return NextResponse.json({ error: "Too much feedback right now. Please wait a moment." }, { status: 429 });
  }

  const parsed = await readJsonBody(request, MAX_BODY_CHARS);
  if (parsed.tooLarge) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object" || Array.isArray(parsed.body)) {
    return NextResponse.json({ error: "Invalid format." }, { status: 400 });
  }
  const body = parsed.body;

  const { logId, rating, comment } = body || {};
  if (typeof logId !== "string" || !UUID.test(logId) || (rating !== 1 && rating !== -1)) {
    return NextResponse.json({ error: "Invalid feedback data." }, { status: 400 });
  }
  if (comment !== undefined && comment !== null && typeof comment !== "string") {
    return NextResponse.json({ error: "Invalid comment." }, { status: 400 });
  }

  const store = getStore();
  if (store.name === "disabled") return NextResponse.json({ ok: false, disabled: true });

  try {
    const cleanComment = comment ? comment.trim().slice(0, 500) : null;
    await store.saveFeedback({ logId, rating, comment: cleanComment });
    if (rating === -1 && cleanComment && cleanComment.length >= 5) {
      const sessionCookie = readCookie(request, SESSION_COOKIE);
      if (sessionCookie) {
        getViewer(sessionCookie)
          .then((viewer) => {
            if (viewer?.email) {
              captureThumbsCorrection({ viewer, logId, rating, comment: cleanComment }).catch((e) =>
                console.warn("[Learning] thumbs capture failed:", e.message)
              );
            }
          })
          .catch((e) => console.warn("[Learning] thumbs viewer lookup failed:", e.message));
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.warn("[Feedback] save failed:", err.message);
    return NextResponse.json({ error: "Failed to save feedback." }, { status: 502 });
  }
}
