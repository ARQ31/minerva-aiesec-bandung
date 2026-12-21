import { NextResponse } from "next/server";
import { SESSION_COOKIE, readCookie } from "../../../../lib/admin-auth";
import { getViewer } from "../../../../lib/cta/service";
import { rateLimit, getClientIp } from "../../../../lib/rate-limit";
import { isImageUploadEnabled } from "../../../../lib/app-settings";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const limit = await rateLimit(`me:${getClientIp(request)}`, { limit: 60 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Terlalu banyak permintaan." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }
  const cookieValue = readCookie(request, SESSION_COOKIE);
  const [viewer, imageUploadEnabled] = await Promise.all([
    getViewer(cookieValue),
    isImageUploadEnabled(),
  ]);
  return NextResponse.json(
    {
      authenticated: Boolean(viewer.email),
      email: viewer.email || null,
      isNewie: Boolean(viewer.newie),
      isMentor: Boolean(viewer.isMentor),
      isAdmin: Boolean(viewer.isAdmin),
      imageUploadEnabled: Boolean(imageUploadEnabled),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
