import { enqueueEmail } from '../infrastructure/queues/enqueue-email';
import type { EmailJobMap } from '../infrastructure/queues/job-types';
import { getQuietHours } from './settings.service';
import { quietDelayMs } from '../utils/quiet-hours';

/**
 * Emails a student about something the teacher did (a reply, a message, a
 * published grade). During the teacher's quiet hours the email is held in the
 * queue, which keeps it across restarts, and goes out when they end. What the
 * student sees on the site is not delayed.
 */
export async function enqueueStudentEmail<T extends keyof EmailJobMap>(jobName: T, data: EmailJobMap[T]): Promise<void> {
  const delay = quietDelayMs(new Date(), await getQuietHours());
  await enqueueEmail(jobName, data, delay > 0 ? { delay } : undefined);
}

/** How long a grade email waits for further edits before it goes out. */
export const GRADE_UPDATE_DEBOUNCE_MS = 2 * 60 * 1000;

/**
 * Emails the student her feedback (and the content score, once published) for
 * one submission. Edits made while the email waits - two minutes, or until
 * quiet hours end - replace it, so she gets one email with the latest.
 */
export async function enqueueGradeUpdate(submissionId: string): Promise<void> {
  const delay = Math.max(GRADE_UPDATE_DEBOUNCE_MS, quietDelayMs(new Date(), await getQuietHours()));
  await enqueueEmail('grade-update', { submissionId }, { delay, debounceId: `grade-update:${submissionId}` });
}
