/**
 * Automatic submission score: starts at 100 and is docked for each day late
 * (as the teacher set it) and for each unchecked item in the submission
 * checklist, then scaled by the share of the required parts handed in.
 *
 * Shared by the submit flow and the teacher's grade-modal prefill so the two
 * never drift apart.
 */
export const UNCHECKED_PENALTY = 5;

export interface LatePolicy {
  /** Points off for each day late. */
  perDay: number;
  /** The most a submission can lose for lateness, however late. */
  max: number;
}

export const DEFAULT_LATE_POLICY: LatePolicy = { perDay: 2, max: 20 };

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ChecklistItem {
  id?: string;
  text?: string;
  checked?: boolean;
}

/**
 * How many days late a submission is, a started day counting as a whole one.
 * A submission marked late with no deadline passed (the teacher marked it so)
 * counts as one day.
 */
export function daysLate(isLate: boolean, submittedAt: Date, deadline: Date | null): number {
  if (!isLate) return 0;
  if (!deadline) return 1;
  return Math.max(1, Math.ceil((submittedAt.getTime() - deadline.getTime()) / DAY_MS));
}

/** What an assignment expects to be handed in: a repo link, a file, or (when both are required) each of them. */
export interface SubmissionRule {
  allowGithub: boolean;
  allowFile: boolean;
  requireBoth: boolean;
}

/** What a submission holds of the two parts. */
export interface SubmissionParts {
  githubUrl: string | null;
  fileUrl: string | null;
}

/** Both parts are required only when the assignment allows both of them. */
export function requiresBothParts(rule: SubmissionRule): boolean {
  return rule.requireBoth && rule.allowGithub && rule.allowFile;
}

/** The share of the required parts a submission holds: 1 unless both are required and one is missing. */
export function completenessShare(rule: SubmissionRule, parts: SubmissionParts): number {
  if (!requiresBothParts(rule)) return 1;
  return ((parts.githubUrl ? 1 : 0) + (parts.fileUrl ? 1 : 0)) / 2;
}

/** The automatic score, scaled down in proportion to the required parts that were not handed in. */
export function computeSubmissionScore(
  lateDays: number, checklist?: unknown, policy: LatePolicy = DEFAULT_LATE_POLICY, completeness = 1,
): number {
  const items: ChecklistItem[] = Array.isArray(checklist) ? checklist : [];
  const unchecked = items.filter((i) => i && i.checked === false).length;
  const latePenalty = Math.min(policy.max, lateDays * policy.perDay);
  return Math.round(Math.max(0, 100 - latePenalty - unchecked * UNCHECKED_PENALTY) * completeness);
}

/** The automatic submission score of a stored submission, under the assignment's rules and the current late policy. */
export function automaticScore(
  rule: SubmissionRule,
  submission: SubmissionParts & { isLate: boolean; submittedAt: Date; checklist?: unknown },
  deadline: Date | null,
  policy: LatePolicy,
): number {
  return computeSubmissionScore(
    daysLate(submission.isLate, submission.submittedAt, deadline), submission.checklist, policy, completenessShare(rule, submission),
  );
}
