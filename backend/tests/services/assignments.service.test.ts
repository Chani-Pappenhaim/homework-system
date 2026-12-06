import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    assignment: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    course: { findUnique: vi.fn() },
    lesson: { findMany: vi.fn() },
    submission: { findMany: vi.fn(), update: vi.fn() },
    grade: { update: vi.fn() },
    lessonFile: { count: vi.fn() },
    appSettings: { findUnique: vi.fn() },
  },
}));

const { assertLessonAccessMock } = vi.hoisted(() => ({ assertLessonAccessMock: vi.fn() }));
vi.mock('../../src/services/access.service', () => ({ assertLessonAccess: assertLessonAccessMock }));
const { releaseMock, submittedUrlsMock } = vi.hoisted(() => ({ releaseMock: vi.fn(), submittedUrlsMock: vi.fn() }));
vi.mock('../../src/services/file-refs.service', () => ({ releaseFileUrls: releaseMock, submissionFileUrls: submittedUrlsMock }));

import ExcelJS from 'exceljs';
import { prisma } from '../../src/config/prisma';
import {
  createAssignment,
  updateAssignment,
  getAssignments,
  getAssignmentSubmissions,
  importAssignments,
  buildAssignmentsTemplate,
  deleteAssignment,
} from '../../src/services/assignments.service';

const p = prisma as any;
beforeEach(() => {
  vi.clearAllMocks();
  assertLessonAccessMock.mockResolvedValue(undefined);
});

async function xlsxBuffer(rows: string[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('S');
  sheet.addRow(['lessonId', 'title', 'description', 'deadline', 'allowedTypes']);
  rows.forEach((r) => sheet.addRow(r));
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

describe('assignments.service.getAssignments / deleteAssignment', () => {
  it('getAssignments queries by lessonId ordered by createdAt', async () => {
    p.assignment.findMany.mockResolvedValue([{ id: 'a1' }]);
    const r = await getAssignments('l1', 's1', 'STUDENT');
    expect(p.assignment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { lessonId: 'l1', hidden: false }, orderBy: { createdAt: 'asc' } }));
    expect(r).toEqual([{ id: 'a1' }]);
  });
  it('getAssignments hides the AI prompt and the files the AI relies on from a student, and shows them to the teacher', async () => {
    const row = { id: 'a1', aiInstructions: 'strict', aiReferenceFiles: [{ id: 'f1' }] };
    p.assignment.findMany.mockResolvedValue([row]);
    expect(await getAssignments('l1', 's1', 'STUDENT')).toEqual([{ id: 'a1' }]);
    p.assignment.findMany.mockResolvedValue([row]);
    expect(await getAssignments('l1', 't1', 'ADMIN')).toEqual([{ id: 'a1', aiInstructions: 'strict', aiReferenceFileIds: ['f1'] }]);
  });
  it('deleteAssignment deletes by id, then releases the files submitted to it', async () => {
    submittedUrlsMock.mockResolvedValue(['https://cdn/sub.pdf']);
    p.assignment.delete.mockResolvedValue({});
    await deleteAssignment('a1');
    expect(submittedUrlsMock).toHaveBeenCalledWith({ assignmentId: 'a1' });
    expect(p.assignment.delete).toHaveBeenCalledWith({ where: { id: 'a1' } });
    expect(releaseMock).toHaveBeenCalledWith(['https://cdn/sub.pdf']);
  });
});

describe('assignments.service.importAssignments', () => {
  it('imports valid rows and reports missing-field errors', async () => {
    p.assignment.create.mockResolvedValue({});
    const buf = await xlsxBuffer([
      ['l1', 'Task A', 'desc', '', 'js,ts'],
      ['', 'No lesson', '', '', ''],
    ]);
    const r = await importAssignments(buf);
    expect(r.imported).toBe(1);
    expect(r.errors.some((e) => e.includes('חסר מזהה שיעור או כותרת'))).toBe(true);
    expect(p.assignment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lessonId: 'l1', title: 'Task A', allowedTypes: ['js', 'ts'] }),
    }));
  });

  it('records a per-row error when create throws', async () => {
    p.assignment.create.mockRejectedValue(new Error('db'));
    const buf = await xlsxBuffer([['l1', 'Task A', 'desc', '', '']]);
    const r = await importAssignments(buf);
    expect(r.imported).toBe(0);
    expect(r.errors.some((e) => e.includes('יצירת המטלה נכשלה'))).toBe(true);
  });

  it('refuses a row whose deadline already passed or is not a date, and keeps a future one', async () => {
    p.assignment.create.mockResolvedValue({});
    const ahead = new Date(Date.now() + 86_400_000).toISOString();
    const buf = await xlsxBuffer([
      ['l1', 'Past', 'desc', '2020-01-01T10:00:00Z', ''],
      ['l1', 'Garbage', 'desc', 'not a date', ''],
      ['l1', 'Ahead', 'desc', ahead, ''],
    ]);
    const r = await importAssignments(buf);
    expect(r.imported).toBe(1);
    expect(r.errors).toEqual(['שורה 2: מועד ההגשה כבר עבר', 'שורה 3: מועד ההגשה אינו תקין']);
    expect(p.assignment.create).toHaveBeenCalledTimes(1);
    expect(p.assignment.create.mock.calls[0][0].data).toMatchObject({ title: 'Ahead', deadline: new Date(ahead) });
  });

  it('skips a row with no description', async () => {
    const buf = await xlsxBuffer([['l1', 'Task A', '', '', '']]);
    const r = await importAssignments(buf);
    expect(r.imported).toBe(0);
    expect(r.errors.some((e) => e.includes('חסר תיאור'))).toBe(true);
    expect(p.assignment.create).not.toHaveBeenCalled();
  });
});

describe('assignments.service.createAssignment', () => {
  it('passes aiInstructions and requirements through, converting deadline to Date', async () => {
    p.assignment.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await createAssignment('l1', {
      title: 'Task', description: 'grading notes', deadline: '2099-05-01T00:00:00.000Z',
      aiInstructions: 'be strict', requirements: [{ id: 'r1', text: 'do X' }],
      allowGithub: true, allowFile: false, aiReviewEnabled: false,
    });
    expect(r.lessonId).toBe('l1');
    expect(r.aiInstructions).toBe('be strict');
    expect(r.aiReviewEnabled).toBe(false);
    expect(r.requirements).toEqual([{ id: 'r1', text: 'do X' }]);
    expect(r.deadline).toBeInstanceOf(Date);
  });

  it('omits deadline entirely when not provided', async () => {
    p.assignment.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await createAssignment('l1', { title: 'No deadline', description: 'd' });
    expect(r).not.toHaveProperty('deadline');
  });

  it('rejects a missing or blank description', async () => {
    await expect(createAssignment('l1', { title: 'T' } as never)).rejects.toMatchObject({ status: 400 });
    await expect(createAssignment('l1', { title: 'T', description: '  ' })).rejects.toMatchObject({ status: 400 });
    expect(p.assignment.create).not.toHaveBeenCalled();
  });
});

describe('assignments.service.updateAssignment', () => {
  it('updates fields and converts deadline', async () => {
    p.assignment.update.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await updateAssignment('a1', { title: 'New', deadline: '2099-01-01T00:00:00.000Z' });
    expect(r.title).toBe('New');
    expect(r.deadline).toBeInstanceOf(Date);
  });
  it('leaves deadline out when not supplied', async () => {
    p.assignment.update.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await updateAssignment('a1', { title: 'New' });
    expect(r).not.toHaveProperty('deadline');
  });
  it('clears the deadline when sent null', async () => {
    p.assignment.update.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await updateAssignment('a1', { deadline: null });
    expect(r.deadline).toBeNull();
  });
  it('rejects blanking the description', async () => {
    await expect(updateAssignment('a1', { description: '' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('assignments.service.getAssignmentSubmissions', () => {
  it('throws 404 when the assignment is missing', async () => {
    p.assignment.findUnique.mockResolvedValue(null);
    await expect(getAssignmentSubmissions('a1')).rejects.toMatchObject({ status: 404 });
  });
  it('returns assignment plus mapped submissions (grade null when absent)', async () => {
    p.assignment.findUnique.mockResolvedValue({ id: 'a1', title: 'T' });
    p.submission.findMany.mockResolvedValue([
      {
        id: 's1', studentId: 'st1', student: { name: 'A', email: 'a@x.com' },
        fileUrl: null, fileName: null, githubUrl: 'g', notes: null,
        submittedAt: new Date(), isLate: false,
        aiStatus: null, aiScore: null, aiApproved: false, aiCodeReview: null, aiVerbalReview: null,
        grade: null,
      },
    ]);
    const r = await getAssignmentSubmissions('a1');
    expect(r.assignment).toMatchObject({ id: 'a1' });
    expect(r.submissions[0]).toMatchObject({ id: 's1', studentName: 'A', grade: null });
  });
});

describe('assignments.service hardening', () => {
  it('hides the private AI instructions from a student', async () => {
    p.assignment.findMany.mockResolvedValue([{ id: 'a1', title: 'T', aiInstructions: 'secret' }]);
    const asStudent: any[] = await getAssignments('l1', 's1', 'STUDENT');
    expect(asStudent[0]).not.toHaveProperty('aiInstructions');
    const asTeacher: any[] = await getAssignments('l1', 't1', 'ADMIN');
    expect(asTeacher[0].aiInstructions).toBe('secret');
  });

  it('rejects an invalid deadline', async () => {
    await expect(updateAssignment('a1', { deadline: 'not a date' })).rejects.toMatchObject({ status: 400 });
    await expect(createAssignment('l1', { title: 'T', description: 'D', deadline: 'nope' })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a new assignment whose deadline already passed', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await expect(createAssignment('l1', { title: 'T', description: 'D', deadline: yesterday }))
      .rejects.toMatchObject({ status: 400, clientMessage: 'המועד האחרון כבר עבר - יש לבחור תאריך עתידי' });
    expect(p.assignment.create).not.toHaveBeenCalled();
  });

  it('accepts a deadline picked as "now", despite the time the request took', async () => {
    p.assignment.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const secondsAgo = new Date(Date.now() - 5000).toISOString();
    await expect(createAssignment('l1', { title: 'T', description: 'D', deadline: secondsAgo })).resolves.toBeTruthy();
  });

  it('rejects moving a deadline into the past', async () => {
    p.assignment.findUnique.mockResolvedValue({ deadline: new Date('2099-01-01') });
    await expect(updateAssignment('a1', { deadline: '2020-01-01T00:00:00.000Z' })).rejects.toMatchObject({ status: 400 });
    expect(p.assignment.update).not.toHaveBeenCalled();
  });

  it('still saves an assignment whose deadline already passed when the deadline is left as it is', async () => {
    const passed = new Date('2020-01-01T00:00:00.000Z');
    p.assignment.findUnique.mockResolvedValue({ deadline: passed });
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: passed });
    await updateAssignment('a1', { title: 'Renamed', description: 'D', deadline: passed.toISOString() });
    expect(p.assignment.update).toHaveBeenCalled();
    expect(p.submission.findMany).not.toHaveBeenCalled();
  });

  it('never lets the body move the assignment to another lesson', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null });
    await updateAssignment('a1', { title: 'T', lessonId: 'other' } as any);
    expect(p.assignment.update.mock.calls[0][0].data).not.toHaveProperty('lessonId');
  });

  it('turns AI review off and on', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null });
    await updateAssignment('a1', { aiReviewEnabled: false });
    expect(p.assignment.update.mock.calls[0][0].data).toEqual({ aiReviewEnabled: false });
  });

  it('saves the git tags of an exercise given in parts, trimmed, and clears an emptied one', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null });
    await updateAssignment('a1', { aiGitFromTag: ' lesson1 ', aiGitToTag: '' });
    expect(p.assignment.update.mock.calls[0][0].data).toEqual({ aiGitFromTag: 'lesson1', aiGitToTag: null });
  });

  it('refuses a tag name that cannot travel in a GitHub URL, and two identical tags', async () => {
    await expect(updateAssignment('a1', { aiGitToTag: 'שיעור 3' })).rejects.toMatchObject({ status: 400 });
    await expect(updateAssignment('a1', { aiGitToTag: 'a/b' })).rejects.toMatchObject({ status: 400 });
    await expect(updateAssignment('a1', { aiGitFromTag: 'lesson2', aiGitToTag: 'lesson2' }))
      .rejects.toMatchObject({ status: 400 });
    expect(p.assignment.update).not.toHaveBeenCalled();
  });

  it('clears the AI instructions when the box is emptied', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null });
    await updateAssignment('a1', { aiInstructions: '  ' });
    expect(p.assignment.update.mock.calls[0][0].data.aiInstructions).toBeNull();
  });

  it('recomputes lateness and the automatic score after the deadline moves', async () => {
    p.assignment.findUnique.mockResolvedValue({ deadline: new Date('2099-01-01') });
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: new Date('2099-03-01') });
    p.submission.findMany.mockResolvedValue([
      { id: 's1', submittedAt: new Date('2099-02-01'), isLate: true, checklist: null, grade: { gradedById: null } },
      { id: 's2', submittedAt: new Date('2099-02-01'), isLate: true, checklist: null, grade: { gradedById: 't1' } },
      { id: 's3', submittedAt: new Date('2099-04-01'), isLate: true, checklist: null, grade: null },
    ]);
    await updateAssignment('a1', { deadline: '2099-03-01' });
    expect(p.submission.update).toHaveBeenCalledTimes(2);
    expect(p.submission.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { isLate: false } });
    expect(p.grade.update).toHaveBeenCalledTimes(1);
    expect(p.grade.update).toHaveBeenCalledWith({ where: { submissionId: 's1' }, data: { submissionScore: 100 } });
  });

  it('rescores automatic scores when both parts become required, leaving lateness and her own grades alone', async () => {
    const before = { deadline: new Date('2099-01-01'), allowGithub: true, allowFile: true, requireBoth: false };
    p.assignment.findUnique.mockResolvedValue(before);
    p.assignment.update.mockResolvedValue({ id: 'a1', ...before, requireBoth: true });
    p.submission.findMany.mockResolvedValue([
      { id: 's1', submittedAt: new Date('2098-12-01'), isLate: false, checklist: null, githubUrl: 'g', fileUrl: null, grade: { gradedById: null, submissionScore: 100 } },
      { id: 's2', submittedAt: new Date('2098-12-01'), isLate: false, checklist: null, githubUrl: 'g', fileUrl: 'f', grade: { gradedById: null, submissionScore: 100 } },
      { id: 's3', submittedAt: new Date('2098-12-01'), isLate: false, checklist: null, githubUrl: 'g', fileUrl: null, grade: { gradedById: 't1', submissionScore: 90 } },
    ]);
    await updateAssignment('a1', { requireBoth: true });
    expect(p.submission.update).not.toHaveBeenCalled();
    expect(p.grade.update).toHaveBeenCalledTimes(1);
    expect(p.grade.update).toHaveBeenCalledWith({ where: { submissionId: 's1' }, data: { submissionScore: 50 } });
  });

  it('rejects a requireBoth that is not true or false', async () => {
    await expect(updateAssignment('a1', { requireBoth: 'yes' as any })).rejects.toMatchObject({ status: 400 });
  });

  it('recomputes the score of a submission that stays late, by the new number of days', async () => {
    p.appSettings.findUnique.mockResolvedValueOnce({ latePenaltyPerDay: 3, latePenaltyMax: 100 });
    p.assignment.findUnique.mockResolvedValue({ deadline: new Date('2099-01-10T12:00:00Z') });
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: new Date('2099-01-05T12:00:00Z') });
    p.submission.findMany.mockResolvedValue([
      { id: 's1', submittedAt: new Date('2099-01-11T12:00:00Z'), isLate: true, checklist: null, grade: { gradedById: null, submissionScore: 97 } },
    ]);
    await updateAssignment('a1', { deadline: '2099-01-05T12:00:00Z' });
    expect(p.submission.update).not.toHaveBeenCalled();
    // Six days late now, 3 points each.
    expect(p.grade.update).toHaveBeenCalledWith({ where: { submissionId: 's1' }, data: { submissionScore: 82 } });
  });
});

describe('assignments.service - the lesson files the AI review relies on', () => {
  const base = { title: 'T', description: 'D' };

  it('links the picked files on create when they all belong to the lesson', async () => {
    p.lessonFile.count.mockResolvedValue(2);
    p.assignment.create.mockResolvedValue({ id: 'a1', aiInstructions: null, aiReferenceFiles: [{ id: 'f1' }, { id: 'f2' }] });
    const r = await createAssignment('l1', { ...base, aiReferenceFileIds: ['f1', 'f2', 'f1'] });
    expect(p.lessonFile.count).toHaveBeenCalledWith({ where: { id: { in: ['f1', 'f2'] }, lessonId: 'l1' } });
    expect(p.assignment.create.mock.calls[0][0].data.aiReferenceFiles).toEqual({ connect: [{ id: 'f1' }, { id: 'f2' }] });
    expect(r).toMatchObject({ aiReferenceFileIds: ['f1', 'f2'] });
  });

  it('refuses a file from another lesson', async () => {
    p.lessonFile.count.mockResolvedValue(1);
    await expect(createAssignment('l1', { ...base, aiReferenceFileIds: ['f1', 'other'] }))
      .rejects.toMatchObject({ status: 400 });
    expect(p.assignment.create).not.toHaveBeenCalled();
  });

  it('refuses a list that is not of ids', async () => {
    await expect(createAssignment('l1', { ...base, aiReferenceFileIds: 'f1' as any }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('replaces the choice on update, checked against the lesson the assignment belongs to', async () => {
    p.assignment.findUnique.mockResolvedValue({ deadline: null, lessonId: 'l9' });
    p.lessonFile.count.mockResolvedValue(1);
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null, aiReferenceFiles: [{ id: 'f3' }] });
    const r = await updateAssignment('a1', { aiReferenceFileIds: ['f3'] });
    expect(p.lessonFile.count).toHaveBeenCalledWith({ where: { id: { in: ['f3'] }, lessonId: 'l9' } });
    expect(p.assignment.update.mock.calls[0][0].data.aiReferenceFiles).toEqual({ set: [{ id: 'f3' }] });
    expect(r).toMatchObject({ aiReferenceFileIds: ['f3'] });
  });

  it('clears the choice with an empty list', async () => {
    p.assignment.findUnique.mockResolvedValue({ deadline: null, lessonId: 'l9' });
    p.assignment.update.mockResolvedValue({ id: 'a1', deadline: null, aiReferenceFiles: [] });
    await updateAssignment('a1', { aiReferenceFileIds: [] });
    expect(p.lessonFile.count).not.toHaveBeenCalled();
    expect(p.assignment.update.mock.calls[0][0].data.aiReferenceFiles).toEqual({ set: [] });
  });

  it('leaves the choice alone when the request does not mention it', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1', aiReferenceFiles: [] });
    await updateAssignment('a1', { title: 'New' });
    expect(p.assignment.findUnique).not.toHaveBeenCalled();
    expect(p.assignment.update.mock.calls[0][0].data).not.toHaveProperty('aiReferenceFiles');
  });

  it('answers 404 when the assignment is gone', async () => {
    p.assignment.findUnique.mockResolvedValue(null);
    await expect(updateAssignment('nope', { aiReferenceFileIds: [] })).rejects.toMatchObject({ status: 404 });
  });
});

describe('assignments.service - hidden and optional assignments', () => {
  it('lists a hidden assignment to the teacher only', async () => {
    p.assignment.findMany.mockResolvedValue([]);
    await getAssignments('l1', 't1', 'ADMIN');
    expect(p.assignment.findMany.mock.calls[0][0].where).toEqual({ lessonId: 'l1' });
    await getAssignments('l1', 's1', 'STUDENT');
    expect(p.assignment.findMany.mock.calls[1][0].where).toEqual({ lessonId: 'l1', hidden: false });
  });

  it('creates an assignment hidden and optional when asked', async () => {
    p.assignment.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    await createAssignment('l1', { title: 'T', description: 'D', hidden: true, optional: true });
    expect(p.assignment.create.mock.calls[0][0].data).toMatchObject({ hidden: true, optional: true });
  });

  it('leaves both flags to their defaults when not given', async () => {
    p.assignment.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    await createAssignment('l1', { title: 'T', description: 'D' });
    const data = p.assignment.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('hidden');
    expect(data).not.toHaveProperty('optional');
  });

  it('shows a hidden assignment again and makes an optional one mandatory', async () => {
    p.assignment.update.mockResolvedValue({ id: 'a1' });
    await updateAssignment('a1', { hidden: false, optional: false });
    expect(p.assignment.update.mock.calls[0][0].data).toEqual({ hidden: false, optional: false });
  });

  it('rejects a flag that is not true or false, without writing', async () => {
    await expect(updateAssignment('a1', { hidden: 'yes' as any })).rejects.toMatchObject({ status: 400, clientMessage: 'ההגדרה "מוסתרת" אינה תקינה' });
    await expect(createAssignment('l1', { title: 'T', description: 'D', optional: 1 as any }))
      .rejects.toMatchObject({ status: 400, clientMessage: 'ההגדרה "רשות" אינה תקינה' });
    expect(p.assignment.update).not.toHaveBeenCalled();
    expect(p.assignment.create).not.toHaveBeenCalled();
  });
});

describe('assignments.service.importAssignments - for one course', () => {
  beforeEach(() => {
    p.lesson.findMany.mockResolvedValue([
      { id: 'l1', assignments: [{ title: 'Existing' }] },
      { id: 'l2', assignments: [] },
    ]);
    p.assignment.create.mockResolvedValue({});
  });

  it('skips blank prefilled rows silently and imports the filled ones', async () => {
    const buf = await xlsxBuffer([['l1', '', '', '', ''], ['l2', 'Task', 'desc', '', '']]);
    const r = await importAssignments(buf, 'c1');
    expect(r).toEqual({ imported: 1, skipped: 1, errors: [] });
    expect(p.lesson.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { courseId: 'c1' } }));
  });

  it('refuses a lesson of another course', async () => {
    const r = await importAssignments(await xlsxBuffer([['other', 'Task', 'desc', '', '']]), 'c1');
    expect(r.imported).toBe(0);
    expect(r.errors).toEqual(['שורה 2: השיעור אינו שייך לקורס הזה']);
  });

  it('does not create a title the lesson already has, nor one repeated in the same sheet', async () => {
    const r = await importAssignments(await xlsxBuffer([
      ['l1', 'Existing', 'desc', '', ''],
      ['l2', 'New', 'desc', '', ''],
      ['l2', 'New', 'desc', '', ''],
    ]), 'c1');
    expect(r.imported).toBe(1);
    expect(r.errors).toEqual(['שורה 2: מטלה בשם הזה כבר קיימת בשיעור', 'שורה 4: מטלה בשם הזה כבר קיימת בשיעור']);
  });
});

describe('assignments.service.buildAssignmentsTemplate', () => {
  it('has a row per lesson with its id filled in, and round-trips through the import', async () => {
    p.course.findUnique.mockResolvedValue({ name: 'React' });
    p.lesson.findMany.mockResolvedValue([{ id: 'l1', topic: 'Hooks' }, { id: 'l2', topic: 'Context' }]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildAssignmentsTemplate('c1')) as any);
    const sheet = wb.worksheets[0];
    expect(sheet.getRow(2).getCell(1).value).toBe('l1');
    expect(sheet.getRow(3).getCell(6).value).toBe('Context');

    p.lesson.findMany.mockResolvedValue([{ id: 'l1', assignments: [] }, { id: 'l2', assignments: [] }]);
    const r = await importAssignments((await wb.xlsx.writeBuffer()) as Buffer, 'c1');
    expect(r).toEqual({ imported: 0, skipped: 2, errors: [] });
  });

  it('is a 404 for an unknown course', async () => {
    p.course.findUnique.mockResolvedValue(null);
    await expect(buildAssignmentsTemplate('x')).rejects.toMatchObject({ status: 404 });
  });
});
