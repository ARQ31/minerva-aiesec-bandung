import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processCandidates } from "../../../../lib/learning/worker";
import { isSundayWib } from "../../../../lib/cta/digest";
import { sendWeeklyDigests, purgeOldDigestLogs } from "../../../../lib/cta/service";
import { getSharedState } from "../../../../lib/shared-state";
import { getTelegramChatStore } from "../../../../lib/telegram-chat-store";

export const maxDuration = 60;

// Called once a day by Vercel Cron (vercel.json, 19:00 WIB / 12:00 UTC).
// Runs self-learning every day, plus the weekly mentor digest on Sundays (WIB).
export async function GET(request) {
  const secret = process.env.CRON_SECRET || "";
  const got = Buffer.from(request.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || got.length !== want.length || !timingSafeEqual(got, want)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const now = Date.now();
    const result = await processCandidates();
    if (isSundayWib(now) || process.env.DIGEST_FORCE_DAY === "1") {
      try {
        result.digest = await sendWeeklyDigests(now);
      } catch (err) {
        console.warn("[Cron] digest failed:", err.message);
        result.digest = { failed: true };
      }
    }
    await purgeOldDigestLogs(now);
    try {
      await getSharedState().purge();
    } catch (err) {
      console.warn("[Cron] shared-state purge failed:", err.message);
    }
    try {
      await getTelegramChatStore()?.purge();
    } catch (err) {
      console.warn("[Cron] telegram-chat purge failed:", err.message);
    }
    console.log(`[Cron] learning: ${JSON.stringify(result)}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.warn("[Cron] learning failed:", err.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
