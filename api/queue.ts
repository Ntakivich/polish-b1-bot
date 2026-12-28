import { handleCallback } from '@vercel/queue';
import type { Job } from '../src/queue.js';
import { processJob } from '../src/runtime.js';

// Private: only Vercel Queues can call it (see the trigger in vercel.json).
export const POST = handleCallback<Job>((job) => processJob(job), {
  // Only a crash gets here (jobs plan their own next try).
  retry: (_error, { deliveryCount }) => (deliveryCount >= 3 ? { acknowledge: true } : { afterSeconds: 60 }),
});
