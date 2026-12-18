import { NextResponse } from "next/server";
import { getAuthConfig, readSession, readCookie, SESSION_COOKIE } from "../../../../lib/admin-auth";
import { getStore } from "../../../../lib/store";
import { toCsv } from "../../../../lib/admin-stats";
import { rateLimit } from "../../../../lib/rate-limit";

// GET /api/admin/export?days=30 -> CSV of chat logs + feedback (admins only).
export async function GET(request) {
  const session = readSession(getAuthConfig(), readCookie(request, SESSION_COOKIE));
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = await rateLimit(`export:${session.email}`, { limit: 10 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Terlalu banyak permintaan export." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const days = Math.min(365, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 30));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  let logs;
  try {
    logs = await getStore().listLogs({ sinceIso, limit: 10000 });
  } catch (err) {
    console.warn("[Admin] export failed:", err.message);
    return NextResponse.json({ error: "Failed to fetch data." }, { status: 502 });
  }
  return new NextResponse(toCsv(logs), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="minerva-logs-${days}d.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
