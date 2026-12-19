// Points the Telegram bot at the deployed app. Run after deploying:
//   node --env-file=.env.local scripts/telegram-set-webhook.mjs https://your-app.vercel.app
// Uses TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from the env file.
const base = (process.argv[2] || process.env.APP_URL || "").replace(/\/+$/, "");
const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";

if (!token) throw new Error("TELEGRAM_BOT_TOKEN missing");
if (secret.length < 16) throw new Error("TELEGRAM_WEBHOOK_SECRET must be 16+ characters ([A-Za-z0-9_-])");
if (!base.startsWith("https://")) throw new Error("Pass the public https URL of the app (Telegram requires https)");

const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: `${base}/api/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  }),
});
const data = await res.json();
console.log(data.ok ? `Webhook set to ${base}/api/telegram/webhook` : `Failed: ${data.description}`);