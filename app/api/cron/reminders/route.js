import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runReminders } from "../../../../lib/cta/service";

export const maxDuration = 60;

// Called once a day by Vercel Cron (vercel.json). Vercel sends
// "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set.
export async function GET(request) {
  const secret = process.env.CRON_SECRET || "";
  const got = Buffer.from(request.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || got.length !== want.length || !timingSafeEqual(got, want)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runReminders();
    console.log(`[Cron] reminders: ${JSON.stringify(result)}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.warn("[Cron] reminders failed:", err.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
