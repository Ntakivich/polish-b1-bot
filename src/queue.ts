import { send } from '@vercel/queue';
import type { Update } from 'grammy/types';

// Work that has to happen later than one function call can wait (300 s): Vercel Queues
// holds the job and calls api/queue.ts when its time comes.

export const TOPIC = 'later';

export type Job =
  /** An answer the models could not check: try once more. `target` is the task it answered. */
  | { type: 'answer'; update: Update; target: { day: string; taskId: string; viaReply: boolean } | null; noteId: number | null }
  /** A day whose lesson (or parts not delivered yet) is still missing. */
  | { type: 'day'; day: string };

/** Schedules a job. False if there is no queue (local development) or it did not accept the job. */
export async function enqueue(job: Job, delaySeconds: number, idempotencyKey: string): Promise<boolean> {
  if (!process.env.VERCEL) return false;
  try {
    await send(TOPIC, job, { delaySeconds, idempotencyKey });
    return true;
  } catch (error) {
    console.error(`queueing ${idempotencyKey} failed`, error);
    return false;
  }
}
