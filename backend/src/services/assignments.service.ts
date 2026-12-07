import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { assertLessonAccess } from './access.service';
import { cellText } from '../utils/excel';
import { submissionFileLink } from '../utils/storage';
import { releaseFileUrls, submissionFileUrls } from './file-refs.service';
import { automaticScore, type SubmissionRule } from '../utils/grading';
import { getLatePolicy } from './settings.service';
import { AI_REFERENCE_FILES_INCLUDE, assignmentForViewer, assignmentsVisibleTo } from '../utils/assignment-view';
import ExcelJS from 'exceljs';
import { awaitingReview, teacherChecked } from '../utils/grade-status';

export async function getAssignments(lessonId: string, userId: string, role: string) {
  await assertLessonAccess(userId, role, lessonId);
  const assignments = await prisma.assignment.findMany({
    where: { lessonId, ...assignmentsVisibleTo(role) }, orderBy: { createdAt: 'asc' }, include: AI_REFERENCE_FILES_INCLUDE,
  });
  return assignments.map((a) => assignmentForViewer(a, role));
}

/**
 * The description is where the teacher writes what is expected and how it is
 * graded, so an assignment without one is not a usable assignment.
 */
function requireText(value: unknown, field: 'title' | 'description'): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    const label = field === 'title' ? 'כותרת המטלה' : 'תיאור המטלה';
    throw new AppError(`Assignment ${field} is required`, `${label} הוא שדה חובה`, 400);
  }
  return text;
}

function parseDeadline(deadline: unknown): Date {
  const date = new Date(deadline as string);
  if (typeof deadline !== 'string' || Number.isNaN(date.getTime())) {
    throw new AppError('Invalid deadline', 'תאריך ההגשה אינו תקין', 400);
  }
  return date;
}

// A minute of slack, so a deadline picked as "now" survives the trip to the server.
const PAST_DEADLINE_GRACE_MS = 60_000;

function rejectPastDeadline(deadline: Date) {
  if (deadline.getTime() < Date.now() - PAST_DEADLINE_GRACE_MS) {
    throw new AppError('Deadline is in the past', 'המועד האחרון כבר עבר - יש לבחור תאריך עתידי', 400);
  }
}

/** `null` clears the deadline, a string sets it, `undefined` leaves it as it is. */
function deadlineField(deadline: string | null | undefined) {
  if (deadline === undefined) return {};
  if (deadline === null || deadline === '') return { deadline: null };
  return { deadline: parseDeadline(deadline) };
}

// Fields a teacher may set on an assignment; anything else in the request body
// (lessonId, id, counters) is ignored rather than written through.
const EDITABLE_FIELDS = [
  'allowedTypes', 'allowGithub', 'allowFile', 'requireBoth', 'requirements', 'aiInstructions', 'aiReviewEnabled', 'aiReviewLarge', 'aiReviewTarget',
  'aiGitFromTag', 'aiGitToTag', 'hidden', 'optional',
] as const;

// Visibility flags the teacher switches on and off; written only as true/false.
const FLAG_FIELDS = { hidden: 'מוסתרת', optional: 'רשות', requireBoth: 'חובת הגשה של קישור וגם קובץ' } as const;

function flagField(key: keyof typeof FLAG_FIELDS, value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new AppError(`${key} must be true or false`, `ההגדרה "${FLAG_FIELDS[key]}" אינה תקינה`, 400);
  }
  return value;
}

// What a git tag may be called here: it travels in GitHub URLs as is, so no
// slashes or spaces. Students type the same name in `git tag`.
const GIT_TAG = /^[A-Za-z0-9._-]{1,100}$/;

function gitTagField(value: unknown): string | null {
  if (value === null) return null;
  const tag = typeof value === 'string' ? value.trim() : '';
  if (!tag && typeof value === 'string') return null;
  if (!GIT_TAG.test(tag)) {
    throw new AppError(
      'Invalid git tag name',
      'שם תגית יכול להכיל רק אותיות באנגלית, ספרות, נקודה, מקף וקו תחתון (למשל lesson3)',
      400
    );
  }
  return tag;
}

const AI_REVIEW_TARGETS = ['ALL', 'GITHUB', 'FILE'] as const;

function aiReviewTargetField(value: unknown): string {
  if (typeof value !== 'string' || !(AI_REVIEW_TARGETS as readonly string[]).includes(value)) {
    throw new AppError('Invalid AI review target', 'הבחירה של מה ה-AI בודק אינה תקינה', 400);
  }
  return value;
}

function editableFields(data: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of EDITABLE_FIELDS) if (data[key] !== undefined) out[key] = data[key];
  // An emptied instructions box clears the stored prompt.
  if (typeof out.aiInstructions === 'string' && !out.aiInstructions.trim()) out.aiInstructions = null;
  for (const key of ['aiGitFromTag', 'aiGitToTag'] as const) if (key in out) out[key] = gitTagField(out[key]);
  for (const key of ['hidden', 'optional', 'requireBoth'] as const) if (key in out) out[key] = flagField(key, out[key]);
  if ('aiReviewTarget' in out) out.aiReviewTarget = aiReviewTargetField(out.aiReviewTarget);
  if (out.aiGitFromTag && out.aiGitFromTag === out.aiGitToTag) {
    throw new AppError('Git tags are the same', 'תגית ההתחלה ותגית הסיום זהות - אין ביניהן שינויים לבדוק', 400);
  }
  return out;
}

/**
 * The lesson files the AI review should rely on, as a relation write: each must
 * belong to the assignment's own lesson. `undefined` leaves the choice as it is.
 */
async function aiReferenceFilesField(lessonId: string, ids: unknown, mode: 'connect' | 'set') {
  if (ids === undefined) return {};
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new AppError('aiReferenceFileIds must be a list of file ids', 'רשימת הקבצים לבדיקת ה-AI אינה תקינה', 400);
  }
  const unique = [...new Set(ids as string[])];
  const found = unique.length
    ? await prisma.lessonFile.count({ where: { id: { in: unique }, lessonId } })
    : 0;
  if (found !== unique.length) {
    throw new AppError('AI reference file is not in the assignment lesson', 'אחד הקבצים שנבחרו לבדיקת ה-AI אינו שייך לשיעור', 400);
  }
  return { aiReferenceFiles: { [mode]: unique.map((id) => ({ id })) } };
}

/**
 * After the deadline or the required submission parts change, each automatic
 * submission score follows. With `followDeadline`, each submission's lateness
 * follows the new date as well; a score the teacher set herself is left alone.
 */
async function recomputeAutoScores(
  assignmentId: string, deadline: Date | null, rule: SubmissionRule, followDeadline: boolean,
) {
  const submissions = await prisma.submission.findMany({
    where: { assignmentId },
    select: {
      id: true, submittedAt: true, isLate: true, checklist: true, githubUrl: true, fileUrl: true,
      grade: { select: { gradedById: true, submissionScore: true } },
    },
  });
  const policy = await getLatePolicy();
  for (const sub of submissions) {
    const isLate = followDeadline ? (deadline ? sub.submittedAt > deadline : false) : sub.isLate;
    if (isLate !== sub.isLate) await prisma.submission.update({ where: { id: sub.id }, data: { isLate } });
    if (sub.grade && !sub.grade.gradedById) {
      const submissionScore = automaticScore(rule, { ...sub, isLate }, deadline, policy);
      if (submissionScore !== sub.grade.submissionScore) {
        await prisma.grade.update({ where: { submissionId: sub.id }, data: { submissionScore } });
      }
    }
  }
}

export async function createAssignment(lessonId: string, data: {
  title: string; description: string; deadline?: string | null;
  allowedTypes?: string[]; allowGithub?: boolean; allowFile?: boolean; requireBoth?: boolean;
  requirements?: { id: string; text: string }[];
  aiInstructions?: string | null;
  aiReviewEnabled?: boolean;
  aiReviewLarge?: boolean;
  aiReviewTarget?: string;
  aiGitFromTag?: string | null;
  aiGitToTag?: string | null;
  hidden?: boolean;
  optional?: boolean;
  aiReferenceFileIds?: string[];
}) {
  const title = requireText(data.title, 'title');
  const description = requireText(data.description, 'description');
  const deadline = data.deadline ? parseDeadline(data.deadline) : undefined;
  if (deadline) rejectPastDeadline(deadline);
  const aiReferenceFiles = await aiReferenceFilesField(lessonId, data.aiReferenceFileIds, 'connect');
  const assignment = await prisma.assignment.create({
    data: {
      lessonId, ...editableFields(data), title, description,
      ...(deadline ? { deadline } : {}),
      ...aiReferenceFiles,
    },
    include: AI_REFERENCE_FILES_INCLUDE,
  });
  return assignmentForViewer(assignment, 'ADMIN');
}

export async function updateAssignment(id: string, data: Partial<{
  title: string; description: string; deadline: string | null;
  allowedTypes: string[]; allowGithub: boolean; allowFile: boolean; requireBoth: boolean;
  requirements: { id: string; text: string }[];
  aiInstructions: string | null;
  aiReviewEnabled: boolean;
  aiReviewLarge: boolean;
  aiReviewTarget: string;
  aiGitFromTag: string | null;
  aiGitToTag: string | null;
  hidden: boolean;
  optional: boolean;
  aiReferenceFileIds: string[];
}>) {
  const fields: Record<string, unknown> = { ...editableFields(data), ...deadlineField(data.deadline) };
  if (data.title !== undefined) fields.title = requireText(data.title, 'title');
  if (data.description !== undefined) fields.description = requireText(data.description, 'description');

  const changesFiles = data.aiReferenceFileIds !== undefined;
  const changesSubmissionParts = ['allowGithub', 'allowFile', 'requireBoth'].some((key) => key in fields);
  const before = 'deadline' in fields || changesFiles || changesSubmissionParts
    ? await prisma.assignment.findUnique({
      where: { id }, select: { deadline: true, lessonId: true, allowGithub: true, allowFile: true, requireBoth: true },
    })
    : null;
  if (changesFiles) {
    if (!before) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);
    Object.assign(fields, await aiReferenceFilesField(before.lessonId, data.aiReferenceFileIds, 'set'));
  }
  // Only a deadline that is being changed has to be in the future: editing
  // other details of an assignment whose deadline already passed stays allowed.
  const nextDeadline = fields.deadline as Date | null | undefined;
  if (nextDeadline && nextDeadline.getTime() !== before?.deadline?.getTime()) rejectPastDeadline(nextDeadline);
  const assignment = await prisma.assignment.update({ where: { id }, data: fields, include: AI_REFERENCE_FILES_INCLUDE });
  const deadlineMoved = 'deadline' in fields && before != null && before.deadline?.getTime() !== assignment.deadline?.getTime();
  const partsChanged = before != null && (
    before.allowGithub !== assignment.allowGithub || before.allowFile !== assignment.allowFile || before.requireBoth !== assignment.requireBoth
  );
  if (deadlineMoved || partsChanged) await recomputeAutoScores(id, assignment.deadline, assignment, deadlineMoved);
  return assignmentForViewer(assignment, 'ADMIN');
}

// Submissions go with the assignment by cascade; their stored files are
// released afterwards, best-effort.
export async function deleteAssignment(id: string) {
  const submitted = await submissionFileUrls({ assignmentId: id });
  await prisma.assignment.delete({ where: { id } });
  await releaseFileUrls(submitted);
}

export const ASSIGNMENTS_IMPORT_HEADERS = ['מזהה שיעור', 'כותרת *', 'תיאור *', 'מועד הגשה', 'סוגי קבצים', 'שיעור (לעיון)'];

/** A sheet with a row per lesson of the course, its id already filled in, for the teacher to fill the assignments into. */
export async function buildAssignmentsTemplate(courseId: string): Promise<Buffer> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { name: true } });
  if (!course) throw new AppError('Course not found', 'הקורס לא נמצא', 404);
  const lessons = await prisma.lesson.findMany({
    where: { courseId }, orderBy: [{ order: 'asc' }, { createdAt: 'asc' }], select: { id: true, topic: true },
  });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('מטלות', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  sheet.addRow(ASSIGNMENTS_IMPORT_HEADERS);
  sheet.getRow(1).font = { bold: true };
  for (const l of lessons) sheet.addRow([l.id, '', '', '', '', l.topic]);
  [38, 28, 50, 20, 20, 30].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });

  const help = workbook.addWorksheet('הוראות', { views: [{ rightToLeft: true }] });
  for (const line of [
    `מטלות לקורס "${course.name}"`,
    'כל שורה מוכנה למטלה אחת בשיעור שמופיע בעמודה האחרונה. אין לשנות את עמודת "מזהה שיעור".',
    'כותרת ותיאור הם חובה. שורה שכל השדות בה ריקים - מדלגים עליה.',
    'לשיעור עם כמה מטלות: מעתיקים את השורה (כולל מזהה השיעור) וממלאים כותרת אחרת.',
    'מועד הגשה (אופציונלי): תאריך ושעה, למשל 2026-12-31 20:00. אי אפשר מועד שכבר עבר.',
    'סוגי קבצים (אופציונלי): סיומות מופרדות בפסיק, למשל pdf,zip. ריק = כל סוג.',
    'מטלה שכבר קיימת באותו שיעור עם אותה כותרת לא נוצרת שוב.',
  ]) help.addRow([line]);
  help.getRow(1).font = { bold: true };
  help.getColumn(1).width = 100;
  return workbook.xlsx.writeBuffer() as unknown as Promise<Buffer>;
}

/**
 * Creates assignments from a sheet (columns: lesson id, title, description, deadline, file types).
 * With a course, only that course's lessons are accepted, blank rows are skipped and a title the lesson already has is not created twice.
 */
export async function importAssignments(buffer: Buffer, courseId?: string) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  let lessonIds: Set<string> | null = null;
  const existing = new Set<string>();
  if (courseId) {
    const lessons = await prisma.lesson.findMany({
      where: { courseId }, select: { id: true, assignments: { select: { title: true } } },
    });
    lessonIds = new Set(lessons.map((l) => l.id));
    for (const l of lessons) for (const a of l.assignments) existing.add(`${l.id}|${a.title.trim()}`);
  }

  for (let i = 2; i <= (sheet.lastRow?.number ?? 1); i++) {
    const row = sheet.getRow(i);
    const lessonId = cellText(row.getCell(1)).trim();
    const title = cellText(row.getCell(2)).trim();
    const description = cellText(row.getCell(3)).trim() || undefined;
    const deadline = cellText(row.getCell(4)).trim() || undefined;
    const allowedTypesRaw = cellText(row.getCell(5)).trim();
    const allowedTypes = allowedTypesRaw ? allowedTypesRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];

    if (courseId && lessonId && !title && !description && !deadline && !allowedTypesRaw) { skipped++; continue; }
    if (!lessonId || !title) { errors.push(`שורה ${i}: חסר מזהה שיעור או כותרת`); continue; }
    if (lessonIds && !lessonIds.has(lessonId)) { errors.push(`שורה ${i}: השיעור אינו שייך לקורס הזה`); continue; }
    if (!description) { errors.push(`שורה ${i}: חסר תיאור`); continue; }
    const key = `${lessonId}|${title}`;
    if (courseId && existing.has(key)) { errors.push(`שורה ${i}: מטלה בשם הזה כבר קיימת בשיעור`); continue; }
    const deadlineDate = deadline ? new Date(deadline) : undefined;
    if (deadlineDate && Number.isNaN(deadlineDate.getTime())) { errors.push(`שורה ${i}: מועד ההגשה אינו תקין`); continue; }
    if (deadlineDate && deadlineDate.getTime() < Date.now() - PAST_DEADLINE_GRACE_MS) {
      errors.push(`שורה ${i}: מועד ההגשה כבר עבר`); continue;
    }

    try {
      await prisma.assignment.create({ data: { lessonId, title, description, deadline: deadlineDate, allowedTypes } });
      existing.add(key);
      imported++;
    } catch (err) {
      console.error('[assignments import] row failed', i, err);
      errors.push(`שורה ${i}: יצירת המטלה נכשלה (בדקו שמזהה השיעור נכון)`);
    }
  }
  return { imported, skipped, errors };
}

export async function getAssignmentSubmissions(assignmentId: string, userId: string) {
  const assignment = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!assignment) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);

  const submissions = await prisma.submission.findMany({
    where: { assignmentId },
    include: {
      student: { select: { id: true, name: true, email: true } },
      grade: true,
    },
    orderBy: { submittedAt: 'desc' },
  });

  return {
    assignment,
    submissions: submissions.map((s) => ({
      id: s.id, studentId: s.studentId,
      studentName: s.student.name, studentEmail: s.student.email,
      fileUrl: submissionFileLink(s, userId), fileName: s.fileName, githubUrl: s.githubUrl,
      notes: s.notes,
      submittedAt: s.submittedAt, isLate: s.isLate,
      // Late by the deadline, but the teacher cleared the mark.
      lateCancelled: !s.isLate && assignment.deadline != null && s.submittedAt > assignment.deadline,
      aiStatus: s.aiStatus, aiScore: s.aiScore, aiApproved: s.aiApproved,
      aiCodeReview: s.aiCodeReview, aiVerbalReview: s.aiVerbalReview, aiExtraAllowed: s.aiExtraAllowed, changesAllowed: s.changesAllowed, aiError: s.aiError,
      grade: s.grade ? {
        submissionScore: s.grade.submissionScore, contentScore: s.grade.contentScore,
        contentApproved: s.grade.contentApproved,
        feedback: s.grade.feedback,
        checklist: s.grade.checklist, gradedAt: s.grade.gradedAt,
      } : null,
      // One definition for the dashboard queue, the list and the grade panel.
      awaitingReview: awaitingReview(s.grade),
      teacherChecked: teacherChecked(s.grade),
    })),
  };
}
