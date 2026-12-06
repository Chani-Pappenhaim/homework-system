import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    course: { findUnique: vi.fn(), findMany: vi.fn() },
    group: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    submission: { findMany: vi.fn() },
  },
}));
vi.mock('../../src/services/roster.service', () => ({ loadRoster: vi.fn() }));

import ExcelJS from 'exceljs';
import { prisma } from '../../src/config/prisma';
import { loadRoster } from '../../src/services/roster.service';
import { exportCourseSummary, exportGradesSummary, reportScopeLabel } from '../../src/services/grades-summary.service';

const p = prisma as any;
const roster = loadRoster as any;

const GROUP = { name: 'קבוצה א', seminar: 'סמינר', year: 'תשפ״ז' };

function course(lessons: { topic: string; assignments: { id: string; title: string; optional?: boolean }[] }[]) {
  return {
    name: 'ריאקט', groupId: 'g1', group: GROUP,
    lessons: lessons.map((l) => ({ ...l, assignments: l.assignments.map((a) => ({ optional: false, ...a })) })),
  };
}

const student = (id: string, name: string) => ({ id, name, email: `${id}@x.com`, source: 'group', excluded: false });
const submission = (studentId: string, assignmentId: string, grade: { submissionScore?: number | null; contentScore?: number | null } | null, isLate = false) => ({
  studentId, assignmentId, isLate, student: { id: studentId, name: studentId, email: `${studentId}@x.com` },
  grade: grade && { submissionScore: grade.submissionScore ?? null, contentScore: grade.contentScore ?? null },
});

async function read(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  return wb;
}
const values = (sheet: ExcelJS.Worksheet, row: number) => (sheet.getRow(row).values as unknown[]).slice(1);

beforeEach(() => vi.clearAllMocks());

describe('exportCourseSummary', () => {
  it('lays out a row per student and a column per assignment, in course order, with a sheet per score', async () => {
    p.course.findUnique.mockResolvedValue(course([
      { topic: 'שיעור 1', assignments: [{ id: 'a1', title: 'תרגיל 1' }] },
      { topic: 'שיעור 2', assignments: [{ id: 'a2', title: 'תרגיל 2' }, { id: 'a3', title: 'תרגיל 3' }] },
    ]));
    roster.mockResolvedValue([student('s1', 'אביגיל'), student('s2', 'בתיה')]);
    p.submission.findMany.mockResolvedValue([
      submission('s1', 'a1', { submissionScore: 100, contentScore: 90 }),
      submission('s1', 'a2', { submissionScore: 96, contentScore: null }, true),
      submission('s2', 'a1', null),
    ]);

    const { buffer, label } = await exportCourseSummary('c1', {});
    expect(label).toBe('ריאקט סמינר קבוצה א תשפ״ז');

    const wb = await read(buffer);
    expect(wb.worksheets.map((s) => s.name)).toEqual(['ציון הגשה', 'ציון תוכן']);
    const [submitted, content] = wb.worksheets;

    expect(values(submitted, 1)).toEqual(['שם התלמידה', 'מייל', 'תרגיל 1', 'תרגיל 2', 'תרגיל 3', 'אחוז הגשה']);
    expect(values(submitted, 2).slice(0, 5)).toEqual(['אביגיל', 's1@x.com', 100, 96, undefined]);
    expect(values(content, 2).slice(0, 5)).toEqual(['אביגיל', 's1@x.com', 90, 'לא נבדק', undefined]);
    // Handed in without a grade yet.
    expect(values(submitted, 3).slice(2, 3)).toEqual(['הוגש']);

    // Two of three, and one of three.
    expect(submitted.getRow(2).getCell(6).value).toBeCloseTo(2 / 3);
    expect(submitted.getRow(3).getCell(6).value).toBeCloseTo(1 / 3);
    expect(submitted.getColumn(6).numFmt).toBe('0%');
  });

  it('marks a late submission red on both sheets', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 't', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([submission('s1', 'a1', { submissionScore: 90, contentScore: 80 }, true)]);

    const wb = await read((await exportCourseSummary('c1', {})).buffer);
    for (const sheet of wb.worksheets) {
      const cell = sheet.getRow(2).getCell(3);
      expect((cell.fill as any).fgColor.argb).toBe('FFFFC7CE');
      expect(cell.font.color?.argb).toBe('FF9C0006');
    }
  });

  it('leaves optional assignments out of the share, and names them as optional', async () => {
    p.course.findUnique.mockResolvedValue(course([
      { topic: 't', assignments: [{ id: 'a1', title: 'חובה' }, { id: 'a2', title: 'בונוס', optional: true }] },
    ]));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([submission('s1', 'a1', { submissionScore: 100 })]);

    const sheet = (await read((await exportCourseSummary('c1', {})).buffer)).worksheets[0];
    expect(values(sheet, 1)).toEqual(['שם התלמידה', 'מייל', 'חובה', 'בונוס (רשות)', 'אחוז הגשה']);
    expect(sheet.getRow(2).getCell(5).value).toBe(1);
  });

  it('tells apart two assignments with the same title by their lesson', async () => {
    p.course.findUnique.mockResolvedValue(course([
      { topic: 'שיעור 1', assignments: [{ id: 'a1', title: 'תרגיל' }] },
      { topic: 'שיעור 2', assignments: [{ id: 'a2', title: 'תרגיל' }] },
    ]));
    roster.mockResolvedValue([]);
    p.submission.findMany.mockResolvedValue([]);

    const sheet = (await read((await exportCourseSummary('c1', {})).buffer)).worksheets[0];
    expect(values(sheet, 1).slice(2, 4)).toEqual(['תרגיל · שיעור 1', 'תרגיל · שיעור 2']);
  });

  it('adds a student who handed something in but is no longer on the roster', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 't', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([submission('zz', 'a1', { submissionScore: 100 })]);

    const sheet = (await read((await exportCourseSummary('c1', {})).buffer)).worksheets[0];
    expect(sheet.getRow(3).getCell(1).value).toBe('zz');
  });

  it('keeps only the chosen student', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 't', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([student('s1', 'אביגיל'), student('s2', 'בתיה')]);
    p.submission.findMany.mockResolvedValue([]);

    const sheet = (await read((await exportCourseSummary('c1', { studentId: 's2' })).buffer)).worksheets[0];
    expect(sheet.getRow(2).getCell(1).value).toBe('בתיה');
    expect(sheet.getRow(3).getCell(1).value).toBeNull();
    expect(p.submission.findMany.mock.calls[0][0].where.studentId).toBe('s2');
  });

  it('with a date range, asks only for visible assignments due in those days', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 't', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([]);
    p.submission.findMany.mockResolvedValue([]);

    await exportCourseSummary('c1', { from: '2026-10-01', to: '2026-10-31' });
    const where = p.course.findUnique.mock.calls[0][0].select.lessons.select.assignments.where;
    expect(where.hidden).toBe(false);
    expect(where.deadline).toEqual({ gte: new Date('2026-10-01T00:00:00Z'), lt: new Date('2026-11-01T00:00:00Z') });
  });

  it('says so when the course has no assignments to show', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 't', assignments: [] }]));
    await expect(exportCourseSummary('c1', {})).rejects.toMatchObject({ status: 404 });
    p.course.findUnique.mockResolvedValue(null);
    await expect(exportCourseSummary('c1', {})).rejects.toMatchObject({ status: 404 });
  });
});

describe('reportScopeLabel', () => {
  it('names the course with its group, and the student when there is one', async () => {
    p.course.findUnique.mockResolvedValue({ name: 'ריאקט', group: GROUP });
    p.user.findUnique.mockResolvedValue({ name: 'אביגיל' });
    expect(await reportScopeLabel({ courseId: 'c1', studentId: 's1' })).toBe('ריאקט סמינר קבוצה א תשפ״ז אביגיל');
  });

  it('names the group alone when no course is chosen, and nothing when nothing is', async () => {
    p.group.findUnique.mockResolvedValue(GROUP);
    expect(await reportScopeLabel({ groupId: 'g1' })).toBe('סמינר קבוצה א תשפ״ז');
    expect(await reportScopeLabel({})).toBe('');
  });
});

describe('exportGradesSummary', () => {
  const twoCourses = () => {
    p.course.findMany.mockResolvedValue([{ id: 'c1', name: 'ריאקט' }, { id: 'c2', name: 'ג׳אווה' }]);
    p.course.findUnique.mockImplementation(async ({ where }: any) => ({
      ...course([{ topic: 'שיעור 1', assignments: [{ id: `a-${where.id}`, title: 'תרגיל' }] }]),
      name: where.id === 'c1' ? 'ריאקט' : 'ג׳אווה',
    }));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([]);
  };

  it('with a chosen course behaves like the single-course summary', async () => {
    p.course.findUnique.mockResolvedValue(course([{ topic: 'ש', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([]);
    const { buffer } = await exportGradesSummary({ courseId: 'c1' });
    expect((await read(buffer)).worksheets.map((w) => w.name)).toEqual(['ציון הגשה', 'ציון תוכן']);
    expect(p.course.findMany).not.toHaveBeenCalled();
  });

  it('without a course gives each of her courses its own pair of sheets', async () => {
    twoCourses();
    p.user.findUnique.mockImplementation(async ({ select }: any) =>
      select.studentGroups ? { studentGroups: [{ groupId: 'g1' }], courseAccess: [{ courseId: 'c2' }] } : { name: 'אביגיל' });
    const { buffer, label } = await exportGradesSummary({ studentId: 's1' });
    expect((await read(buffer)).worksheets.map((w) => w.name)).toEqual([
      'ריאקט - ציון הגשה', 'ריאקט - ציון תוכן', 'ג׳אווה - ציון הגשה', 'ג׳אווה - ציון תוכן',
    ]);
    expect(p.course.findMany.mock.calls[0][0].where).toEqual({
      OR: [{ groupId: { in: ['g1'] } }, { id: { in: ['c2'] } }],
    });
    expect(label).toBe('אביגיל');
  });

  it('limits the courses to the chosen group', async () => {
    twoCourses();
    p.group.findUnique.mockResolvedValue(GROUP);
    await exportGradesSummary({ groupId: 'g1' });
    expect(p.course.findMany.mock.calls[0][0].where).toEqual({ groupId: 'g1' });
  });

  it('with nothing chosen covers every course', async () => {
    twoCourses();
    await exportGradesSummary({});
    expect(p.course.findMany.mock.calls[0][0].where).toEqual({});
  });

  it('skips a course with no assignments and one she has no part in', async () => {
    twoCourses();
    p.user.findUnique.mockImplementation(async ({ select }: any) =>
      select.studentGroups ? { studentGroups: [], courseAccess: [] } : { name: 'אביגיל' });
    p.course.findUnique.mockImplementation(async ({ where }: any) => where.id === 'c1'
      ? course([{ topic: 'ש', assignments: [] }])
      : { ...course([{ topic: 'ש', assignments: [{ id: 'a9', title: 'תרגיל' }] }]), name: 'ג׳אווה' });
    // Course 2 has assignments but she is neither on its roster nor has she handed anything in.
    roster.mockResolvedValue([student('other', 'אחרת')]);
    await expect(exportGradesSummary({ studentId: 's1' })).rejects.toMatchObject({ status: 404 });
  });

  it('keeps sheet names valid and unique even for long or repeated course names', async () => {
    p.course.findMany.mockResolvedValue([
      { id: 'c1', name: 'קורס עם שם ארוך מאוד מאוד שעובר את המגבלה של אקסל' },
      { id: 'c2', name: 'קורס עם שם ארוך מאוד מאוד שעובר את המגבלה של אקסל' },
    ]);
    p.course.findUnique.mockImplementation(async () => course([{ topic: 'ש', assignments: [{ id: 'a1', title: 'תרגיל' }] }]));
    roster.mockResolvedValue([student('s1', 'אביגיל')]);
    p.submission.findMany.mockResolvedValue([]);
    const { buffer } = await exportGradesSummary({});
    const names = (await read(buffer)).worksheets.map((w) => w.name);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names.every((n) => n.length <= 31)).toBe(true);
  });

  it('says so when no course in scope has anything to show', async () => {
    p.course.findMany.mockResolvedValue([]);
    await expect(exportGradesSummary({})).rejects.toMatchObject({ status: 404 });
  });
});
