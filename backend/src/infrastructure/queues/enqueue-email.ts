import { emailQueue } from './queues';
import type { EmailJobMap } from './job-types';

// Adds an email job without ever failing the caller: a queue outage must not
// roll back the business action that triggered the notification. `delay` holds
// the email back that many milliseconds; with `debounceId`, a job still waiting
// under that key is replaced, so only the last of a quick series goes out.
export async function enqueueEmail<T extends keyof EmailJobMap>(
  jobName: T,
  data: EmailJobMap[T],
  options?: { delay?: number; debounceId?: string },
): Promise<void> {
  try {
    const { debounceId, delay } = options ?? {};
    await emailQueue.add(jobName, data, {
      ...(delay ? { delay } : {}),
      // One pending job per key: a new one replaces it and restarts its wait.
      ...(debounceId ? { deduplication: { id: debounceId, ttl: delay || 1, extend: true, replace: true } } : {}),
    });
  } catch (err) {
    console.error(`Failed to enqueue ${jobName} email:`, err);
  }
}
