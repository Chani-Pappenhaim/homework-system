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

type CourseGrid = {
  course: { name: string; group: Parameters<typeof groupDisplayName>[0] };
  assignments: { id: string; title: string; optional: boolean; topic: string }[];
  rows: { id: string; name: string; email: string }[];
  byKey: Map<string, { isLate: boolean; grade: { submissionScore: number | null; contentScore: number | null } | null }>;
};

/** Thrown for a course that has nothing to show, so a multi-course report can skip it. */
class EmptyCourseError extends AppError {}

/** One course's students, assignments (those due in the date range) and submissions. */
async function loadCourseGrid(courseId: string, filters: SummaryFilters): Promise<CourseGrid> {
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
    throw new EmptyCourseError('No assignments', deadline ? 'אין מטלות שמועד ההגשה שלהן בתאריכים שנבחרו' : 'אין עדיין מטלות בקורס הזה', 404);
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

  return { course, assignments, rows, byKey: new Map(submissions.map((s) => [`${s.studentId}:${s.assignmentId}`, s])) };
}

/** Adds the course's two score sheets to the workbook; `sheetName` places the course's name in them when there are several. */
function addGridSheets(workbook: ExcelJS.Workbook, { assignments, rows, byKey }: CourseGrid, sheetName: (score: string) => string) {
  const titleCount = new Map<string, number>();
  for (const a of assignments) titleCount.set(a.title, (titleCount.get(a.title) ?? 0) + 1);
  const header = (a: (typeof assignments)[number]) => {
    const title = (titleCount.get(a.title) ?? 0) > 1 ? `${a.title} · ${a.topic}` : a.title;
    return a.optional ? `${title} (רשות)` : title;
  };
  const mandatory = assignments.filter((a) => !a.optional);

  for (const { name, score, ungraded } of SHEETS) {
    const sheet = addReportSheet(workbook, sheetName(name), [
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
}

const courseLabel = (course: CourseGrid['course']) => [course.name, groupDisplayName(course.group)].filter(Boolean).join(' ');

/**
 * A course's grades for Excel, laid out like the attendance export: a row per
 * student and a column per assignment, in the order they appear in the course,
 * with the share of mandatory assignments she handed in at the end. The first
 * sheet holds the submission score, the second the content score; a late
 * submission is red on both. With a date range, only the assignments due in
 * those days are included.
 */
export async function exportCourseSummary(courseId: string, filters: SummaryFilters): Promise<{ buffer: Buffer; label: string }> {
  const grid = await loadCourseGrid(courseId, filters);
  const workbook = new ExcelJS.Workbook();
  addGridSheets(workbook, grid, (score) => score);
  return { buffer: (await workbook.xlsx.writeBuffer()) as unknown as Buffer, label: courseLabel(grid.course) };
}

type ScopeFilters = SummaryFilters & { groupId?: string; courseId?: string };

/** The courses a report without a chosen course covers: the student's (within the chosen group), the group's, or all. */
async function coursesInScope({ groupId, studentId }: ScopeFilters): Promise<{ id: string; name: string }[]> {
  const memberships = studentId
    ? await prisma.user.findUnique({
        where: { id: studentId },
        select: { studentGroups: { select: { groupId: true } }, courseAccess: { select: { courseId: true } } },
      })
    : null;
  const mine = memberships && [
    { groupId: { in: memberships.studentGroups.map((g) => g.groupId) } },
    { id: { in: memberships.courseAccess.map((c) => c.courseId) } },
  ];
  return prisma.course.findMany({
    where: { ...(groupId && { groupId }), ...(mine && { OR: mine }) },
    orderBy: [{ name: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, name: true },
  });
}

const SHEET_NAME_MAX = 31;

/** An Excel sheet name: no forbidden characters, at most 31 long, and not one already used. */
function uniqueSheetName(wanted: string, used: Set<string>): string {
  const clean = wanted.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  let name = clean.slice(0, SHEET_NAME_MAX);
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = ` ${n}`;
    name = `${clean.slice(0, SHEET_NAME_MAX - suffix.length)}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

/**
 * The grades summary for whatever the filters select. A chosen course gives that
 * course's two sheets; with none chosen every course in scope (the student's,
 * the group's, or all) gets its own pair of sheets, skipping courses with no
 * assignments to show.
 */
export async function exportGradesSummary(filters: ScopeFilters): Promise<{ buffer: Buffer; label: string }> {
  if (filters.courseId) return exportCourseSummary(filters.courseId, filters);

  const workbook = new ExcelJS.Workbook();
  const usedNames = new Set<string>();
  const courses = await coursesInScope(filters);
  let added = 0;
  for (const { id, name } of courses) {
    let grid: CourseGrid;
    try {
      grid = await loadCourseGrid(id, filters);
    } catch (err) {
      if (err instanceof EmptyCourseError) continue;
      throw err;
    }
    // A student's own report leaves out courses she has no part in.
    if (filters.studentId && grid.rows.length === 0) continue;
    addGridSheets(workbook, grid, (score) => uniqueSheetName(`${name} - ${score}`, usedNames));
    added++;
  }
  if (!added) {
    throw new AppError('No assignments', 'אין מטלות להצגה בקורסים שנבחרו', 404);
  }
  return { buffer: (await workbook.xlsx.writeBuffer()) as unknown as Buffer, label: await reportScopeLabel(filters) };
}
