import { NextResponse } from "next/server";
import { PICS, MAX_WA_TEXT, normalizeWaNumber, buildWaUrl } from "../../../lib/approval-request";
import { rateLimit, getClientIp } from "../../../lib/rate-limit";

// GET /api/wa?to=tl|lcvp&text=... -> redirect to WhatsApp with the message
// pre-filled. The PIC's number stays in server env (PIC_WHATSAPP_TL /
// PIC_WHATSAPP_LCVP) instead of the page source. Without a number, WhatsApp
// opens its contact picker. Nothing is sent until the newie presses Send.
export async function GET(request) {
  const limit = await rateLimit(`wa:${getClientIp(request)}`, { limit: 10 });
  if (!limit.ok) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });

  const url = new URL(request.url);
  const to = url.searchParams.get("to") || "tl";
  const text = url.searchParams.get("text") || "";
  if (!PICS[to] || !text.trim() || text.length > MAX_WA_TEXT) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const number = normalizeWaNumber(process.env[`PIC_WHATSAPP_${to.toUpperCase()}`]);
  const res = NextResponse.redirect(buildWaUrl({ number, text }), 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
