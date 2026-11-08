import ExcelJS from 'exceljs';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { addReportSheet } from '../utils/excel';
import { dayRangeWhere, type DayRange } from '../utils/date-range';
import { groupDisplayName, groupNameSelect } from '../utils/group-name';
import { loadRoster } from './roster.service';

/** Excel's own "light red fill with dark red text", which marks a late submission. */
const LATE_FILL = 'FFFFC7CE';
const LATE_FONT = 'FF9C0006';

type SummaryFilters = { studentId?: string } & DayRange;

type Score = 'submissionScore' | 'contentScore';

const SHEETS: { name: string; score: Score; ungraded: string }[] = [
  { name: 'ציון הגשה', score: 'submissionScore', ungraded: 'הוגש' },
  { name: 'ציון תוכן', score: 'contentScore', ungraded: 'לא נבדק' },
];

/**
 * Names what a report covers, for its file name: the course and its group, or
 * the group alone, and the student when the report is about one.
 */
export async function reportScopeLabel(filters: { groupId?: string; courseId?: string; studentId?: string }): Promise<string> {
  const [course, group, student] = await Promise.all([
    filters.courseId
      ? prisma.course.findUnique({ where: { id: filters.courseId }, select: { name: true, group: { select: groupNameSelect } } })
      : null,
    filters.groupId && !filters.courseId
      ? prisma.group.findUnique({ where: { id: filters.groupId }, select: groupNameSelect })
      : null,
    filters.studentId ? prisma.user.findUnique({ where: { id: filters.studentId }, select: { name: true } }) : null,
  ]);
  const parts = course ? [course.name, groupDisplayName(course.group)] : [groupDisplayName(group)];
  return [...parts, student?.name].filter(Boolean).join(' ');
}

/**
 * A course's grades for Excel, laid out like the attendance export: a row per
 * student and a column per assignment, in the order they appear in the course,
 * with the share of mandatory assignments she handed in at the end. The first
 * sheet holds the submission score, the second the content score; a late
 * submission is red on both. With a date range, only the assignments due in
 * those days are included.
 */
export async function exportCourseSummary(courseId: string, filters: SummaryFilters): Promise<{ buffer: Buffer; label: string }> {
  const deadline = dayRangeWhere(filters);
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      name: true,
      groupId: true,
      group: { select: groupNameSelect },
      lessons: {
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        select: {
          topic: true,
          assignments: {
            where: { hidden: false, ...(deadline && { deadline }) },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, title: true, optional: true },
          },
        },
      },
    },
  });
  if (!course) throw new AppError('Course not found', 'הקורס לא נמצא', 404);

  const assignments = course.lessons.flatMap((l) => l.assignments.map((a) => ({ ...a, topic: l.topic })));
  if (!assignments.length) {
    throw new AppError('No assignments', deadline ? 'אין מטלות שמועד ההגשה שלהן בתאריכים שנבחרו' : 'אין עדיין מטלות בקורס הזה', 404);
  }

  const [roster, submissions] = await Promise.all([
    loadRoster(courseId, course.groupId),
    prisma.submission.findMany({
      where: { assignmentId: { in: assignments.map((a) => a.id) }, ...(filters.studentId && { studentId: filters.studentId }) },
      select: {
        assignmentId: true, studentId: true, isLate: true,
        student: { select: { id: true, name: true, email: true } },
        grade: { select: { submissionScore: true, contentScore: true } },
      },
    }),
  ]);

  // The course's students, and anyone else who handed something in (she may have left the group since).
  const students = new Map(roster.map((s) => [s.id, { id: s.id, name: s.name, email: s.email }]));
  for (const s of submissions) if (!students.has(s.studentId)) students.set(s.studentId, s.student);
  const rows = [...students.values()]
    .filter((s) => !filters.studentId || s.id === filters.studentId)
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));

  const byKey = new Map(submissions.map((s) => [`${s.studentId}:${s.assignmentId}`, s]));
  const titleCount = new Map<string, number>();
  for (const a of assignments) titleCount.set(a.title, (titleCount.get(a.title) ?? 0) + 1);
  const header = (a: (typeof assignments)[number]) => {
    const title = (titleCount.get(a.title) ?? 0) > 1 ? `${a.title} · ${a.topic}` : a.title;
    return a.optional ? `${title} (רשות)` : title;
  };
  const mandatory = assignments.filter((a) => !a.optional);

  const workbook = new ExcelJS.Workbook();
  for (const { name, score, ungraded } of SHEETS) {
    const sheet = addReportSheet(workbook, name, [
      { header: 'שם התלמידה', width: 22 },
      { header: 'מייל', width: 26 },
      ...assignments.map((a) => ({ header: header(a), width: 12 })),
      { header: 'אחוז הגשה', width: 11 },
    ]);
    sheet.getRow(1).alignment = { wrapText: true, vertical: 'top', horizontal: 'center' };

    for (const student of rows) {
      const cells = assignments.map((a) => byKey.get(`${student.id}:${a.id}`));
      const handedIn = mandatory.filter((a) => byKey.has(`${student.id}:${a.id}`)).length;
      const row = sheet.addRow([
        student.name, student.email,
        ...cells.map((s) => (s ? s.grade?.[score] ?? ungraded : null)),
        mandatory.length ? handedIn / mandatory.length : null,
      ]);
      cells.forEach((s, i) => {
        const cell = row.getCell(i + 3);
        cell.alignment = { horizontal: 'center' };
        if (!s?.isLate) return;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LATE_FILL } };
        cell.font = { color: { argb: LATE_FONT } };
        cell.note = 'הוגש באיחור';
      });
    }
    sheet.getColumn(assignments.length + 3).numFmt = '0%';

    sheet.addRow([]);
    for (const line of [
      'בצבע אדום - הגשה באיחור',
      'גיליון "ציון הגשה" - ציון ההגשה (אחרי הורדה על איחור). גיליון "ציון תוכן" - הציון על העבודה עצמה',
      'אחוז הגשה - מתוך מטלות החובה; מטלות רשות לא נספרות',
    ]) sheet.addRow([line]).getCell(1).font = { italic: true, color: { argb: 'FF6B7280' } };
  }

  const label = [course.name, groupDisplayName(course.group)].filter(Boolean).join(' ');
  return { buffer: (await workbook.xlsx.writeBuffer()) as unknown as Buffer, label };
}
