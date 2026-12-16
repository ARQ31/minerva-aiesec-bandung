import { NextResponse } from "next/server";
import { getTelegramConfig, verifyWebhookSecret } from "../../../../lib/telegram";
import { handleTelegramUpdate } from "../../../../lib/cta/service";
import { readJsonBody } from "../../../../lib/http";

// POST from Telegram (set with scripts/telegram-set-webhook.mjs). Rejected
// unless it carries our secret header, so nobody else can fake updates.
export async function POST(request) {
  const cfg = getTelegramConfig();
  if (!cfg || !verifyWebhookSecret(cfg, request.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = await readJsonBody(request, 20_000);
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object") {
    return NextResponse.json({ ok: true });
  }
  const update = parsed.body;
  try {
    await handleTelegramUpdate(update);
  } catch (err) {
    console.warn("[Telegram] update failed:", err.message);
  }
  // Always 200, or Telegram keeps retrying the same update.
  return NextResponse.json({ ok: true });
}
