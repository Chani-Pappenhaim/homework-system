import type { AssignmentDTO } from '@/types';

export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'wmv', 'm4v'];

export function isVideoName(name: string | undefined | null): boolean {
  const ext = name?.split('.').pop()?.toLowerCase() ?? '';
  return VIDEO_EXTENSIONS.includes(ext);
}

/** What a stored submission is made of, as the student sees it: a repo link, a file, a video, or a combination. */
export function submissionMethodLabel(sub: { githubUrl?: string | null; fileUrl?: string | null; fileName?: string | null }): string {
  const parts: string[] = [];
  if (sub.githubUrl) parts.push('קישור GitHub');
  if (sub.fileUrl) parts.push(isVideoName(sub.fileName ?? sub.fileUrl) ? 'סרטון' : 'קובץ');
  return parts.length > 0 ? parts.join(' וגם ') : '-';
}

/** The ways an assignment accepts a submission; "and" when both are required, "or" when one is enough. */
export function allowedMethodsLabel(a: Pick<AssignmentDTO, 'allowGithub' | 'allowFile' | 'requireBoth'>): string {
  const methods = [a.allowFile && 'העלאת קובץ', a.allowGithub && 'קישור GitHub'].filter(Boolean);
  return methods.join(a.requireBoth ? ' וגם ' : ' או ') || '-';
}

/** The late penalty, in words: points per day and the most that can be lost. */
export function latePenaltyText(perDay: number, max: number): string {
  if (perDay <= 0 || max <= 0) return 'הגשה באיחור אפשרית ואינה מורידה נקודות.';
  return `הגשה באיחור אפשרית ומורידה ${perDay} נקודות לכל יום איחור, עד ${max} נקודות בסך הכול.`;
}
