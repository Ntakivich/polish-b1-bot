// Runs a scheduled job by hand (same as the cron), e.g. `npm run stage -- morning`.
import { Api } from 'grammy';
import { config } from '../src/config.js';
import { STAGES } from '../src/db.js';
import { runScheduledStage, type CronRun } from '../src/stages.js';

const RUNS: CronRun[] = [...STAGES, 'catchup', 'prepare'];
const run = process.argv[2] as CronRun;
if (!RUNS.includes(run)) {
  console.error(`Usage: npm run stage -- ${RUNS.join('|')}`);
  process.exit(1);
}
console.log(await runScheduledStage(new Api(config.telegramToken), run, Date.now() + 270_000));
