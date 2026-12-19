import { NextResponse, after } from "next/server";
import { getTelegramConfig, verifyWebhookSecret } from "../../../../lib/telegram";
import { getTelegramChatStore } from "../../../../lib/telegram-chat-store";
import { handleTelegramUpdate } from "../../../../lib/cta/service";
import { readJsonBody } from "../../../../lib/http";

export const maxDuration = 60;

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

  // Deduplicate Telegram retries by update_id before running the handler.
  const chatStore = getTelegramChatStore();
  if (chatStore && Number.isFinite(update.update_id)) {
    try {
      const fresh = await chatStore.markUpdateSeen(update.update_id);
      if (!fresh) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    } catch (err) {
      console.warn("[Telegram] dedup check failed:", err.message);
    }
  }

  const runWork = async () => {
    try {
      await handleTelegramUpdate(update);
    } catch (err) {
      console.warn("[Telegram] update failed:", err.message);
    }
  };

  // Answer 200 right away so Telegram does not time out and retry while the
  // agent runs (up to maxDuration = 60s). Falls back to awaiting inline when
  // invoked outside a Next.js request context (e.g. unit tests).
  let scheduled = false;
  try {
    after(runWork);
    scheduled = true;
  } catch {
    scheduled = false;
  }
  if (!scheduled) {
    await runWork();
  }

  return NextResponse.json({ ok: true });
}
