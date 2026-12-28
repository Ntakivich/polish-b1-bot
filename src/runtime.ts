import type { Update } from 'grammy/types';
import { createBot, retryAnswer } from './bot.js';
import { config } from './config.js';
import { claimUpdate } from './db.js';
import type { Job } from './queue.js';
import { planRetries, retryDay, runScheduledStage, type CronRun } from './stages.js';

// One bot instance per warm function instance.
let bot: ReturnType<typeof createBot> | undefined;
let ready: Promise<void> | undefined;

async function getBot() {
  bot ??= createBot();
  ready ??= bot.init().catch((error) => {
    ready = undefined;
    throw error;
  });
  await ready;
  return bot;
}

export async function processUpdate(update: Update) {
  if (!(await claimUpdate(update.update_id))) return; // Telegram redelivery
  await (await getBot()).handleUpdate(update);
}

/** Vercel allows 300 s per function; keep a margin for the last message. */
const BUDGET_MS = 270_000;

export async function handleCron(request: Request, run: CronRun): Promise<Response> {
  if (request.headers.get('authorization') !== `Bearer ${config.cronSecret}`) {
    return new Response('unauthorized', { status: 401 });
  }
  const started = Date.now();
  const report = await runScheduledStage((await getBot()).api, run, started + BUDGET_MS);
  await planRetries(report);
  console.log('cron done', { ...report, ms: Date.now() - started });
  return Response.json(report);
}

/** A job from the queue (see queue.ts). */
export async function processJob(job: Job): Promise<void> {
  const bot = await getBot();
  if (job.type === 'answer') await retryAnswer(bot, job);
  else await retryDay(bot.api, job.day, Date.now() + BUDGET_MS);
}
