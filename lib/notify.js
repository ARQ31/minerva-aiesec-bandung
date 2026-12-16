// Notifier: sends a message to a newie via Telegram, Gmail REST API, or both.
import { getTelegramConfig, sendTelegramMessage } from "./telegram";
import { getGmailConfig, sendGmailMessage } from "./gmail";
import { normalizeChannel } from "./cta/logic";

// messageOrPayload can be a Telegram HTML string or { html, emailSubject, emailHtml, channel }.
// Returns { sent: true, channel, channels? } or { sent: false, reason }.
export async function notifyNewie(newie, messageOrPayload, env = process.env) {
  const payload =
    typeof messageOrPayload === "string"
      ? { html: messageOrPayload, channel: "telegram" }
      : messageOrPayload || {};

  const channel = normalizeChannel(payload.channel);
  const wantTg = channel === "telegram" || channel === "both";
  const wantEmail = channel === "gmail" || channel === "both";

  const tg = wantTg ? getTelegramConfig(env) : null;
  const gmail = wantEmail ? getGmailConfig(env) : null;

  const tasks = [];
  if (wantTg && tg && newie?.telegram_chat_id) {
    tasks.push(
      sendTelegramMessage(tg, newie.telegram_chat_id, payload.html || "").then(
        () => ({ channel: "telegram", ok: true }),
        (err) => {
          console.warn("[Notify] Telegram send failed:", err.message);
          return { channel: "telegram", ok: false, reason: "telegram_error" };
        }
      )
    );
  }
  if (wantEmail && gmail && newie?.email && (payload.emailHtml || payload.html)) {
    tasks.push(
      sendGmailMessage(gmail, {
        to: newie.email,
        subject: payload.emailSubject || "[Minerva] Pengingat CTA",
        html: payload.emailHtml || payload.html,
      }).then(
        () => ({ channel: "gmail", ok: true }),
        (err) => {
          console.warn("[Notify] Gmail send failed:", err.message);
          return { channel: "gmail", ok: false, reason: "gmail_error" };
        }
      )
    );
  }

  const outcomes = await Promise.all(tasks);
  const sentChannels = outcomes.filter((o) => o.ok).map((o) => o.channel);
  const lastErrorReason = outcomes.find((o) => !o.ok)?.reason || null;

  if (sentChannels.length > 0) {
    return sentChannels.length > 1
      ? { sent: true, channel: sentChannels.join("+"), channels: sentChannels }
      : { sent: true, channel: sentChannels[0] };
  }

  if (lastErrorReason) return { sent: false, reason: lastErrorReason };
  if (wantTg && tg && !wantEmail) return { sent: false, reason: "not_connected" };
  if (wantTg && wantEmail && (tg || gmail)) return { sent: false, reason: "not_connected" };
  return { sent: false, reason: "no_channel" };
}
