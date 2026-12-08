// Usage: npm run set-webhook -- https://your-app.vercel.app
import { Api } from 'grammy';
import { ALLOWED_UPDATES, BOT_COMMANDS } from '../src/bot.js';
import { config } from '../src/config.js';

const base = process.argv[2]?.replace(/\/$/, '');
if (!base?.startsWith('https://')) {
  console.error('Usage: npm run set-webhook -- https://your-app.vercel.app');
  process.exit(1);
}
const api = new Api(config.telegramToken);
await api.setWebhook(`${base}/api/telegram`, {
  secret_token: config.webhookSecret,
  allowed_updates: [...ALLOWED_UPDATES],
  drop_pending_updates: true,
});
await api.setMyCommands(BOT_COMMANDS);
await api.setMyDescription(
  'Przygotowanie do państwowego egzaminu z języka polskiego B1: codziennie słowa i gramatyka, wiadomości ze świata, czytanie, słuchanie, pisanie i mówienie — z oceną jak na egzaminie.',
);
await api.setMyShortDescription('Codzienne przygotowanie do egzaminu B1 z polskiego.');
console.log('✅ webhook set:', await api.getWebhookInfo());
