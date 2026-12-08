// Runs a scheduled stage by hand (same as the cron), e.g. `npm run stage -- morning`.
import { Api } from 'grammy';
import { config } from '../src/config.js';
import { STAGES, type Stage } from '../src/db.js';
import { runScheduledStage } from '../src/stages.js';

const stage = process.argv[2] as Stage;
if (!STAGES.includes(stage)) {
  console.error(`Usage: npm run stage -- ${STAGES.join('|')}`);
  process.exit(1);
}
console.log(await runScheduledStage(new Api(config.telegramToken), stage, Date.now() + 270_000));
