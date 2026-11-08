import { prisma } from '../config/prisma';
import { AppError } from './errors';
import { groupDisplayName, groupNameSelect } from './group-name';
import type { DayRange } from './date-range';

const shownDay = (day: string) => day.split('-').reverse().join('.');

/** The range as words for a file name, e.g. "01.10.2026 עד 31.10.2026"; '' when open on both sides. */
export function dayRangeLabel({ from, to }: DayRange): string {
  if (from && to) return `${shownDay(from)} עד ${shownDay(to)}`;
  if (from) return `מ-${shownDay(from)}`;
  if (to) return `עד ${shownDay(to)}`;
  return '';
}

/**
 * A download's file name from its parts, e.g. ("נוכחות", "אנגלית", "סמינר א תשפ״ז")
 * → "נוכחות אנגלית סמינר א תשפ״ז.xlsx". Empty parts are dropped, and characters
 * Windows forbids in a file name become spaces.
 */
export function downloadFileName(parts: (string | null | undefined)[], extension: string): string {
  const base = parts
    .map((p) => (p ?? '').replace(/[\\/:*?"<>|\x00-\x1F]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 150)
    .trim();
  return `${base || 'download'}.${extension}`;
}

/** "<course> <group>" — the course's name with the group it is taught to. */
export async function courseLabel(courseId: string): Promise<string> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { name: true, group: { select: groupNameSelect } },
  });
  if (!course) throw new AppError('Course not found', 'הקורס לא נמצא', 404);
  return [course.name, groupDisplayName(course.group)].filter(Boolean).join(' ');
}

/** "<assignment> <course> <group>". */
export async function assignmentLabel(assignmentId: string): Promise<string> {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { title: true, lesson: { select: { course: { select: { name: true, group: { select: groupNameSelect } } } } } },
  });
  if (!assignment) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);
  const { course } = assignment.lesson;
  return [assignment.title, course.name, groupDisplayName(course.group)].filter(Boolean).join(' ');
}
