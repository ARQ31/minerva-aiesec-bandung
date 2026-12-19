// LOCAL TESTING ONLY. Telegram can't reach localhost, so this polls the bot
// and forwards each update to the local webhook route.
//   1. npm run dev
//   2. node --env-file=.env.local scripts/telegram-poll.mjs
// Stops working while a webhook is set (Telegram allows only one mode). To go
// back to polling, the script removes the webhook only if you pass --reset.
const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
const local = (process.env.LOCAL_URL || "http://localhost:3000").replace(/\/+$/, "");
if (!token) throw new Error("TELEGRAM_BOT_TOKEN missing");

const tg = async (method, body = {}) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
};

if (process.argv.includes("--reset")) {
  await tg("deleteWebhook", { drop_pending_updates: false });
  console.log("Webhook removed (polling mode).");
}

let offset = 0;
console.log(`Polling Telegram, forwarding to ${local}/api/telegram/webhook (Ctrl+C to stop)`);
while (true) {
  const data = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "callback_query"] });
  if (!data.ok) {
    console.error(`getUpdates failed: ${data.description}. If a webhook is set, run with --reset.`);
    process.exit(1);
  }
  for (const update of data.result) {
    offset = update.update_id + 1;
    const res = await fetch(`${local}/api/telegram/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify(update),
    }).catch((err) => ({ status: `error: ${err.message}` }));
    console.log(`update ${update.update_id} -> ${res.status}`);
  }
}
