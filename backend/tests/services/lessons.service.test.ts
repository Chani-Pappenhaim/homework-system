import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => {
  const prisma: Record<string, any> = {
    // Both forms: a list of queries, or a callback handed the client itself.
    $transaction: vi.fn((arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg))),
    lesson: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    course: { findUnique: vi.fn() },
    lessonAccess: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
    lessonFile: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), count: vi.fn().mockResolvedValue(0) },
    courseFile: { count: vi.fn().mockResolvedValue(0) },
    submission: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    lessonProgress: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    lessonFileView: { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn() },
    assignment: { create: vi.fn() },
  };
  return { prisma };
});
const { uploadMock, destroyMock, assertLessonAccessMock, assertCourseAccessMock } = vi.hoisted(() => ({
  uploadMock: vi.fn(),
  destroyMock: vi.fn(),
  assertLessonAccessMock: vi.fn(),
  assertCourseAccessMock: vi.fn(),
}));
// Keep the real toFileDTO so the BigInt conversion stays covered.
vi.mock('../../src/utils/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/utils/storage')>()),
  uploadBuffer: uploadMock,
  destroyByUrl: destroyMock,
}));
const { confirmMock, discardMock } = vi.hoisted(() => ({ confirmMock: vi.fn(), discardMock: vi.fn() }));
vi.mock('../../src/services/pending-uploads.service', () => ({ confirmUpload: confirmMock, discardPendingUpload: discardMock }));
vi.mock('../../src/services/access.service', () => ({
  assertLessonAccess: assertLessonAccessMock,
  getCourseReach: assertCourseAccessMock,
}));

import { prisma } from '../../src/config/prisma';
import {
  getLessons,
  getLessonById,
  createLesson,
  updateLesson,
  reorderLessons,
  grantLessonAccess,
  revokeLessonAccess,
  getLessonAccess,
  uploadLessonFile,
  deleteLessonFile,
  deleteLesson,
  markLessonFileViewed,
  setLessonFileRequired,
  setLessonProgress,
  setLessonFileHidden,
  copyLesson,
} from '../../src/services/lessons.service';

const p = prisma as any;
beforeEach(() => {
  vi.clearAllMocks();
  assertLessonAccessMock.mockResolvedValue(undefined);
  assertCourseAccessMock.mockResolvedValue(undefined);
  p.lessonProgress.findUnique.mockResolvedValue(null);
});

describe('lessons.service.getLessons', () => {
  it('adds hidden:false filter for non-admins', async () => {
    p.lesson.findMany.mockResolvedValue([]);
    await getLessons('c1', 's1', 'STUDENT');
    expect(p.lesson.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { courseId: 'c1', hidden: false },
    }));
  });
  it('does NOT filter hidden for admins', async () => {
    p.lesson.findMany.mockResolvedValue([]);
    await getLessons('c1', 'admin', 'ADMIN');
    expect(p.lesson.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { courseId: 'c1' },
    }));
  });
  it("counts only the assignments a student may see, and all of them for the teacher", async () => {
    p.lesson.findMany.mockResolvedValue([]);
    await getLessons('c1', 's1', 'STUDENT');
    expect(p.lesson.findMany.mock.calls[0][0].include._count.select.assignments).toEqual({ where: { hidden: false } });
    await getLessons('c1', 'admin', 'ADMIN');
    expect(p.lesson.findMany.mock.calls[1][0].include._count.select.assignments).toEqual({ where: {} });
  });
  it('lists only the granted lessons for a student let into single lessons', async () => {
    assertCourseAccessMock.mockResolvedValue({ kind: 'lessons', lessonIds: new Set(['l2']) });
    p.lesson.findMany.mockResolvedValue([]);
    await getLessons('c1', 's1', 'STUDENT');
    expect(p.lesson.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { courseId: 'c1', hidden: false, id: { in: ['l2'] } },
    }));
  });
  it('maps assignmentCount from _count', async () => {
    p.lesson.findMany.mockResolvedValue([
      { id: 'l1', topic: 'T', lessonDate: null, hidden: false, order: 1, githubUrl: null, githubUrls: [], _count: { assignments: 2 } },
    ]);
    const r = await getLessons('c1', 'admin', 'ADMIN');
    expect(r[0].assignmentCount).toBe(2);
  });
});

describe('lessons.service.getLessonById', () => {
  it('returns null when missing', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    expect(await getLessonById('l1', 'admin', 'ADMIN')).toBeNull();
  });
  it('lists the assignments in the order they were added', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    await getLessonById('l1', 'admin', 'ADMIN');
    expect(p.lesson.findUnique.mock.calls[0][0].include.assignments.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
  });
  it('checks access for every student read and propagates the refusal', async () => {
    p.lesson.findUnique.mockResolvedValue({ id: 'l1', hidden: false, files: [], assignments: [] });
    assertLessonAccessMock.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    await expect(getLessonById('l1', 's1', 'STUDENT')).rejects.toMatchObject({ status: 403 });
    expect(assertLessonAccessMock).toHaveBeenCalledWith('s1', 'STUDENT', 'l1');
  });
  it('returns lesson with stringified file sizes', async () => {
    p.lesson.findUnique.mockResolvedValue({
      id: 'l1', hidden: false, assignments: [], githubUrl: null, githubUrls: [], quiz: null,
      files: [{ id: 'f1', sizeBytes: 1234n }],
    });
    const r: any = await getLessonById('l1', 's1', 'STUDENT');
    expect(r.files[0].sizeBytes).toBe('1234');
  });

  it('tells a student a quiz exists only once it is published', async () => {
    const lesson = {
      id: 'l1', hidden: false, assignments: [], files: [], githubUrl: null, githubUrls: [],
    };
    p.lesson.findUnique.mockResolvedValue({ ...lesson, quiz: { published: false } });
    const asStudent: any = await getLessonById('l1', 's1', 'STUDENT');
    // A draft must be indistinguishable from no quiz at all.
    expect(asStudent.quiz).toEqual({ exists: false, published: false });

    p.lesson.findUnique.mockResolvedValue({ ...lesson, quiz: { published: true } });
    const published: any = await getLessonById('l1', 's1', 'STUDENT');
    expect(published.quiz).toEqual({ exists: true, published: true });
  });

  it('tells the teacher a draft exists so she can go on editing it', async () => {
    p.lesson.findUnique.mockResolvedValue({
      id: 'l1', hidden: false, assignments: [], files: [], githubUrl: null, githubUrls: [],
      quiz: { published: false },
    });
    const r: any = await getLessonById('l1', 'admin', 'ADMIN');
    expect(r.quiz).toEqual({ exists: true, published: false });
  });
});

describe('lessons.service.reorderLessons', () => {
  it('issues one update per lesson with its new order', async () => {
    p.lesson.findMany.mockResolvedValue([{ courseId: 'c1' }, { courseId: 'c1' }]);
    p.lesson.update.mockResolvedValue({});
    await reorderLessons([{ id: 'l1', order: 2 }, { id: 'l2', order: 1 }]);
    expect(p.lesson.update).toHaveBeenCalledTimes(2);
    expect(p.lesson.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { order: 2 } });
    expect(p.lesson.update).toHaveBeenCalledWith({ where: { id: 'l2' }, data: { order: 1 } });
    expect(p.$transaction).toHaveBeenCalledTimes(1);
  });

  it('refuses to mix lessons of different courses', async () => {
    p.lesson.findMany.mockResolvedValue([{ courseId: 'c1' }, { courseId: 'c2' }]);
    await expect(reorderLessons([{ id: 'l1', order: 0 }, { id: 'l9', order: 1 }])).rejects.toMatchObject({ status: 400 });
    expect(p.lesson.update).not.toHaveBeenCalled();
  });

  it('is a 404 when a lesson is missing and a 400 for a malformed body', async () => {
    p.lesson.findMany.mockResolvedValue([{ courseId: 'c1' }]);
    await expect(reorderLessons([{ id: 'l1', order: 0 }, { id: 'gone', order: 1 }])).rejects.toMatchObject({ status: 404 });
    await expect(reorderLessons(undefined as any)).rejects.toMatchObject({ status: 400 });
    await expect(reorderLessons([{ id: 'l1', order: 'x' as any }])).rejects.toMatchObject({ status: 400 });
  });
});

describe('lessons.service lesson access', () => {
  it('grantLessonAccess throws 409 when it already exists', async () => {
    p.lessonAccess.findUnique.mockResolvedValue({ id: 'la1' });
    await expect(grantLessonAccess('l1', 's1')).rejects.toMatchObject({ status: 409 });
    expect(p.lessonAccess.create).not.toHaveBeenCalled();
  });
  it('grantLessonAccess creates the record when new', async () => {
    p.lessonAccess.findUnique.mockResolvedValue(null);
    p.lessonAccess.create.mockResolvedValue({});
    await grantLessonAccess('l1', 's1');
    expect(p.lessonAccess.create).toHaveBeenCalledWith({ data: { studentId: 's1', lessonId: 'l1' } });
  });
  it('revokeLessonAccess deletes the composite record', async () => {
    p.lessonAccess.delete.mockResolvedValue({});
    await revokeLessonAccess('l1', 's1');
    expect(p.lessonAccess.delete).toHaveBeenCalledWith({
      where: { studentId_lessonId: { studentId: 's1', lessonId: 'l1' } },
    });
  });

  it('getLessonAccess returns the mapped students', async () => {
    p.lessonAccess.findMany.mockResolvedValue([{ student: { id: 's1', name: 'A', email: 'a@x.com' } }]);
    const r = await getLessonAccess('l1');
    expect(r).toEqual([{ id: 's1', name: 'A', email: 'a@x.com' }]);
  });
});

describe('lessons.service create / update / markdown', () => {
  it('createLesson converts lessonDate string into a Date', async () => {
    p.lesson.findMany.mockResolvedValue([]);
    p.lesson.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await createLesson('c1', { topic: 'T', lessonDate: '2026-03-01T00:00:00.000Z' });
    expect(r.courseId).toBe('c1');
    expect(r.lessonDate).toBeInstanceOf(Date);
  });
  it('createLesson omits lessonDate when not given', async () => {
    p.lesson.findMany.mockResolvedValue([]);
    p.lesson.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await createLesson('c1', { topic: 'T' });
    expect(r).not.toHaveProperty('lessonDate');
  });
  describe('where createLesson puts the new lesson', () => {
    const existing = [
      { id: 'a', order: 0, lessonDate: new Date('2026-10-01T00:00:00Z') },
      { id: 'b', order: 1, lessonDate: null },
      { id: 'c', order: 2, lessonDate: new Date('2026-10-20T00:00:00Z') },
    ];
    beforeEach(() => {
      p.lesson.create.mockImplementation(({ data }: any) => Promise.resolve(data));
      p.lesson.update.mockImplementation(({ where, data }: any) => Promise.resolve({ id: where.id, ...data }));
    });

    it('before the first lesson dated after it, moving the later ones down', async () => {
      p.lesson.findMany.mockResolvedValue(existing);
      const r: any = await createLesson('c1', { topic: 'T', lessonDate: '2026-10-15' });
      expect(r.order).toBe(2);
      expect(p.lesson.update.mock.calls.map(([a]: any) => [a.where.id, a.data.order])).toEqual([['c', 3]]);
    });

    it('at the end when it has no date', async () => {
      p.lesson.findMany.mockResolvedValue(existing);
      const r: any = await createLesson('c1', { topic: 'T' });
      expect(r.order).toBe(3);
      expect(p.lesson.update).not.toHaveBeenCalled();
    });

    it('at the end when no lesson is later', async () => {
      p.lesson.findMany.mockResolvedValue(existing);
      const r: any = await createLesson('c1', { topic: 'T', lessonDate: '2026-11-01' });
      expect(r.order).toBe(3);
    });

    it('settles lessons that all still sit at order 0', async () => {
      p.lesson.findMany.mockResolvedValue(existing.map((l) => ({ ...l, order: 0 })));
      const r: any = await createLesson('c1', { topic: 'T' });
      expect(r.order).toBe(3);
      expect(p.lesson.update.mock.calls.map(([a]: any) => [a.where.id, a.data.order])).toEqual([['b', 1], ['c', 2]]);
    });
  });
  it('updateLesson delegates to prisma.lesson.update', async () => {
    p.lesson.update.mockResolvedValue({ id: 'l1' });
    await updateLesson('l1', { topic: 'New' });
    expect(p.lesson.update).toHaveBeenCalledWith({ where: { id: 'l1' }, data: { topic: 'New' } });
  });
  it('updateLesson stores the date as a Date, clears it with null and rejects garbage', async () => {
    p.lesson.update.mockResolvedValue({});
    await updateLesson('l1', { lessonDate: '2026-05-01' });
    expect(p.lesson.update.mock.calls[0][0].data.lessonDate).toBeInstanceOf(Date);
    await updateLesson('l1', { lessonDate: null });
    expect(p.lesson.update.mock.calls[1][0].data.lessonDate).toBeNull();
    await expect(updateLesson('l1', { lessonDate: 'soon' })).rejects.toMatchObject({ status: 400 });
  });
  it('updateLesson ignores fields outside the editable set and rejects an empty topic', async () => {
    p.lesson.update.mockResolvedValue({});
    await updateLesson('l1', { hidden: true, courseId: 'other', order: 4 } as any);
    expect(p.lesson.update.mock.calls[0][0].data).toEqual({ hidden: true });
    await expect(updateLesson('l1', { topic: '  ' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('lessons.service file upload/delete', () => {
  it('uploadLessonFile uploads a buffer, stores the real Cloudinary url in the DB row, and returns a download-link DTO', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 99, resourceType: 'image', publicId: 'p' });
    p.lessonFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadLessonFile('l1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' }, undefined, 'u1');
    expect(p.lessonFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ lessonId: 'l1', name: 'x.pdf', url: 'https://cdn/x.pdf' }) });
    expect(r).toMatchObject({ lessonId: 'l1', name: 'x.pdf', extension: 'pdf' });
    expect(r.url).toMatch(/^\/files\/download\//);
  });

  it('uploadLessonFile stores an already-uploaded url without calling Cloudinary again', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    const url = 'https://res.cloudinary.com/our-cloud/image/upload/v1/lessons/x.pdf';
    p.lessonFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadLessonFile('l1', { url, bytes: 99, originalName: 'x.pdf' }, undefined, 'u1');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(p.lessonFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ lessonId: 'l1', name: 'x.pdf', url }) });
    expect(r).toMatchObject({ lessonId: 'l1', name: 'x.pdf', extension: 'pdf' });
    expect(r.url).toMatch(/^\/files\/download\//);
    // Registered, so it is no longer a pending upload the sweep would remove.
    expect(confirmMock).toHaveBeenCalledWith(url);
  });

  it('uploadLessonFile accepts the types that used to be turned away elsewhere (wmv, docx, zip, heic)', async () => {
    p.lessonFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    uploadMock.mockResolvedValue({ url: 'https://res.cloudinary.com/x/raw/upload/v1/lessons/f', bytes: 5 });
    for (const originalName of ['סרטון.wmv', 'סיכום.docx', 'חומרים.zip', 'תמונה.heic']) {
      await expect(uploadLessonFile('l1', { buffer: Buffer.from('x'), mimeType: 'application/octet-stream', originalName }, undefined, 'u1')).resolves.toBeDefined();
    }
  });

  it('uploadLessonFile refuses a type it does not take, naming the file, and stores nothing', async () => {
    const err: any = await uploadLessonFile('l1', { buffer: Buffer.from('x'), mimeType: 'application/x-msdownload', originalName: 'setup.exe' }, undefined, 'u1').catch((e) => e);
    expect(err).toMatchObject({ status: 400 });
    expect(err.clientMessage).toContain('setup.exe');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(p.lessonFile.create).not.toHaveBeenCalled();
  });

  it('uploadLessonFile releases a directly uploaded file it then refuses', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    const url = 'https://res.cloudinary.com/our-cloud/raw/upload/v1/lessons/setup.exe';
    await expect(uploadLessonFile('l1', { url, bytes: 10, originalName: 'setup.exe' }, undefined, 'u1')).rejects.toMatchObject({ status: 400 });
    expect(discardMock).toHaveBeenCalledWith(url, 'u1');
    expect(p.lessonFile.create).not.toHaveBeenCalled();
  });

  it('uploadLessonFile refuses an uploaded url outside our own storage', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    await expect(uploadLessonFile('l1', { url: 'https://evil.example/x.pdf', bytes: 1, originalName: 'x.pdf' }, undefined, 'u1'))
      .rejects.toMatchObject({ status: 400 });
    expect(p.lessonFile.create).not.toHaveBeenCalled();
    expect(discardMock).not.toHaveBeenCalled();
  });

  it('uploadLessonFile removes the uploaded file when saving it fails', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    const url = 'https://res.cloudinary.com/our-cloud/raw/upload/v1/lessons/x.zip';
    p.lessonFile.create.mockRejectedValueOnce(new Error('db down'));
    await expect(uploadLessonFile('l1', { url, bytes: 1, originalName: 'x.zip' }, undefined, 'u1')).rejects.toThrow('db down');
    expect(discardMock).toHaveBeenCalledWith(url, 'u1');

    uploadMock.mockResolvedValue({ url: 'https://cdn/y.pdf', bytes: 1, resourceType: 'image', publicId: 'p' });
    destroyMock.mockResolvedValue(undefined);
    p.lessonFile.create.mockRejectedValueOnce(new Error('db down'));
    await expect(uploadLessonFile('l1', { buffer: Buffer.from('y'), mimeType: 'application/pdf', originalName: 'y.pdf' }, undefined, 'u1'))
      .rejects.toThrow('db down');
    expect(destroyMock).toHaveBeenCalledWith('https://cdn/y.pdf');
  });

  it('uploadLessonFile uses the given display name over the original filename', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 99, resourceType: 'image', publicId: 'p' });
    p.lessonFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadLessonFile('l1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' }, 'תרגיל בית');
    expect(r.name).toBe('תרגיל בית');
  });

  it('uploadLessonFile stringifies sizeBytes so the response cannot throw on BigInt', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 99, resourceType: 'image', publicId: 'p' });
    p.lessonFile.create.mockResolvedValue({ id: 'f1', lessonId: 'l1', name: 'x.pdf', url: 'https://cdn/x.pdf', sizeBytes: 99n });
    const r: any = await uploadLessonFile('l1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' });
    expect(r.sizeBytes).toBe('99');
    expect(() => JSON.stringify(r)).not.toThrow();
  });
  it('deleteLessonFile throws 404 when file missing', async () => {
    p.lessonFile.findUnique.mockResolvedValue(null);
    await expect(deleteLessonFile('l1', 'f1')).rejects.toMatchObject({ status: 404 });
  });
  it('deleteLessonFile deletes the row, then the asset once nothing references it', async () => {
    p.lessonFile.findUnique.mockResolvedValue({ id: 'f1', url: 'https://res.cloudinary.com/demo/upload/v1/lessons/abc.pdf' });
    destroyMock.mockResolvedValue({});
    p.lessonFile.delete.mockResolvedValue({});
    await deleteLessonFile('l1', 'f1');
    expect(p.lessonFile.delete).toHaveBeenCalledWith({ where: { id: 'f1' } });
    expect(destroyMock).toHaveBeenCalledWith('https://res.cloudinary.com/demo/upload/v1/lessons/abc.pdf');
  });
  it('deleteLessonFile keeps the asset while a copied lesson still references it', async () => {
    p.lessonFile.findUnique.mockResolvedValue({ id: 'f1', url: 'https://cdn/shared.pdf' });
    p.lessonFile.delete.mockResolvedValue({});
    p.lessonFile.count.mockResolvedValueOnce(1);
    await deleteLessonFile('l1', 'f1');
    expect(destroyMock).not.toHaveBeenCalled();
  });
});

describe('lessons.service mandatory files', () => {
  describe('markLessonFileViewed', () => {
    it('propagates an access refusal without touching the DB', async () => {
      assertLessonAccessMock.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
      await expect(markLessonFileViewed('s1', 'STUDENT', 'l1', 'f1')).rejects.toMatchObject({ status: 403 });
      expect(p.lessonFileView.upsert).not.toHaveBeenCalled();
    });

    it('throws 404 when the file does not belong to the lesson', async () => {
      p.lessonFile.findUnique.mockResolvedValue(null);
      await expect(markLessonFileViewed('s1', 'STUDENT', 'l1', 'f1')).rejects.toMatchObject({ status: 404 });
      expect(p.lessonFileView.upsert).not.toHaveBeenCalled();
    });

    it('upserts the view record on the composite key', async () => {
      p.lessonFile.findUnique.mockResolvedValue({ id: 'f1', lessonId: 'l1' });
      p.lessonFileView.upsert.mockResolvedValue({});
      await markLessonFileViewed('s1', 'STUDENT', 'l1', 'f1');
      expect(p.lessonFileView.upsert).toHaveBeenCalledWith({
        where: { studentId_fileId: { studentId: 's1', fileId: 'f1' } },
        create: { studentId: 's1', fileId: 'f1' },
        update: {},
      });
    });
  });

  describe('setLessonFileRequired', () => {
    it('throws 404 when the file does not belong to the lesson', async () => {
      p.lessonFile.findUnique.mockResolvedValue(null);
      await expect(setLessonFileRequired('l1', 'f1', true)).rejects.toMatchObject({ status: 404 });
      expect(p.lessonFile.update).not.toHaveBeenCalled();
    });

    it('toggles the required flag', async () => {
      p.lessonFile.findUnique.mockResolvedValue({ id: 'f1', lessonId: 'l1' });
      p.lessonFile.update.mockResolvedValue({ id: 'f1', required: true });
      await setLessonFileRequired('l1', 'f1', true);
      expect(p.lessonFile.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { required: true } });
    });
  });

  describe('setLessonProgress gating on required files', () => {
    it('checks the student may open the lesson before recording anything', async () => {
      assertLessonAccessMock.mockRejectedValue(Object.assign(new Error('x'), { status: 403 }));
      await expect(setLessonProgress('s1', 'hidden', true)).rejects.toMatchObject({ status: 403 });
      await expect(setLessonProgress('s1', 'hidden', false)).rejects.toMatchObject({ status: 403 });
      expect(p.lessonProgress.upsert).not.toHaveBeenCalled();
      expect(p.lessonProgress.deleteMany).not.toHaveBeenCalled();
    });

    it('marks completion directly when the lesson has no required files', async () => {
      p.lessonFile.findMany.mockResolvedValue([]);
      p.lessonProgress.upsert.mockResolvedValue({});
      const r = await setLessonProgress('s1', 'l1', true);
      expect(p.lessonFileView.findMany).not.toHaveBeenCalled();
      expect(p.lessonProgress.upsert).toHaveBeenCalled();
      expect(r).toEqual({ lessonId: 'l1', completed: true });
    });

    it('blocks completion and names the unviewed required files', async () => {
      p.lessonFile.findMany.mockResolvedValue([{ id: 'f1', name: 'סרטון חובה' }, { id: 'f2', name: 'מסמך חובה' }]);
      p.lessonFileView.findMany.mockResolvedValue([{ fileId: 'f1' }]);
      await expect(setLessonProgress('s1', 'l1', true)).rejects.toMatchObject({
        status: 400,
        message: expect.stringContaining('מסמך חובה'),
      });
      expect(p.lessonProgress.upsert).not.toHaveBeenCalled();
    });

    it('allows completion once every required file has been viewed', async () => {
      p.lessonFile.findMany.mockResolvedValue([{ id: 'f1', name: 'סרטון חובה' }]);
      p.lessonFileView.findMany.mockResolvedValue([{ fileId: 'f1' }]);
      p.lessonProgress.upsert.mockResolvedValue({});
      await setLessonProgress('s1', 'l1', true);
      expect(p.lessonProgress.upsert).toHaveBeenCalledWith({
        where: { studentId_lessonId: { studentId: 's1', lessonId: 'l1' } },
        create: { studentId: 's1', lessonId: 'l1' },
        update: {},
      });
    });

    it('un-completing a lesson never checks required files', async () => {
      p.lessonProgress.deleteMany.mockResolvedValue({});
      await setLessonProgress('s1', 'l1', false);
      expect(p.lessonFile.findMany).not.toHaveBeenCalled();
      expect(p.lessonProgress.deleteMany).toHaveBeenCalledWith({ where: { studentId: 's1', lessonId: 'l1' } });
    });
  });
});

describe('lessons.service.deleteLesson', () => {
  it('throws 404 when the lesson is missing', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    await expect(deleteLesson('l1')).rejects.toMatchObject({ status: 404 });
    expect(p.lesson.delete).not.toHaveBeenCalled();
  });

  it('deletes the lesson, then destroys its now-unreferenced file assets', async () => {
    p.lesson.findUnique.mockResolvedValue({ id: 'l1', files: [{ url: 'https://cdn/a.pdf' }, { url: 'https://cdn/b.pdf' }] });
    destroyMock.mockResolvedValue({});
    p.lesson.delete.mockResolvedValue({});
    await deleteLesson('l1');
    expect(destroyMock).toHaveBeenCalledTimes(2);
    expect(p.lesson.delete).toHaveBeenCalledWith({ where: { id: 'l1' } });
  });

  it("also releases the students' submission files, which the cascade leaves behind", async () => {
    p.lesson.findUnique.mockResolvedValue({ id: 'l1', files: [] });
    p.submission.findMany.mockResolvedValueOnce([{ fileUrl: 'https://cdn/sub.mp4' }]);
    destroyMock.mockResolvedValue({});
    p.lesson.delete.mockResolvedValue({});
    await deleteLesson('l1');
    expect(p.submission.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ assignment: { lessonId: 'l1' } }) }));
    expect(destroyMock).toHaveBeenCalledWith('https://cdn/sub.mp4');
  });

  it('still deletes the lesson when a storage destroy fails', async () => {
    p.lesson.findUnique.mockResolvedValue({ id: 'l1', files: [{ url: 'https://cdn/a.pdf' }] });
    destroyMock.mockRejectedValue(new Error('cloudinary down'));
    p.lesson.delete.mockResolvedValue({});
    await deleteLesson('l1');
    expect(p.lesson.delete).toHaveBeenCalledWith({ where: { id: 'l1' } });
  });
});

describe('lessons.service hidden files', () => {
  it('a student is never sent the hidden files', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    await getLessonById('l1', 's1', 'STUDENT').catch(() => {});
    expect(p.lesson.findUnique.mock.calls[0][0].include.files).toEqual({ where: { hidden: false } });
  });

  it('a student is never sent a hidden assignment, the teacher sees them all', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    await getLessonById('l1', 's1', 'STUDENT').catch(() => {});
    expect(p.lesson.findUnique.mock.calls[0][0].include.assignments.where).toEqual({ hidden: false });
    await getLessonById('l1', 'admin', 'ADMIN');
    expect(p.lesson.findUnique.mock.calls[1][0].include.assignments.where).toEqual({});
  });

  it('setLessonFileHidden flips the flag on a file of that lesson', async () => {
    p.lessonFile.findUnique.mockResolvedValue({ id: 'f1', lessonId: 'l1' });
    p.lessonFile.update.mockResolvedValue({ id: 'f1', name: 'a.pdf', url: 'https://x/a.pdf', sizeBytes: null, hidden: true });
    const r: any = await setLessonFileHidden('l1', 'f1', true, 'admin');
    expect(p.lessonFile.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { hidden: true } });
    expect(r.hidden).toBe(true);
  });

  it('setLessonFileHidden throws 404 for a file of another lesson', async () => {
    p.lessonFile.findUnique.mockResolvedValue(null);
    await expect(setLessonFileHidden('l1', 'f9', true, 'admin')).rejects.toMatchObject({ status: 404 });
  });
});

describe('lessons.service copyLesson', () => {
  const source = {
    id: 'l1', courseId: 'c1', topic: 'Hooks', lessonDate: new Date('2026-10-01'), contentMd: '# x',
    githubUrl: null, githubUrls: [], hidden: false, order: 2,
    files: [{ id: 'f1', name: 'a.pdf', url: 'https://cdn/a.pdf', sizeBytes: 10n, required: true, hidden: false }],
    assignments: [{
      id: 'a1', title: 'T', description: 'D', deadline: null, allowedTypes: ['zip'],
      allowGithub: true, allowFile: true, requirements: null, aiInstructions: 'ai', aiReviewEnabled: false,
      aiReferenceFiles: [],
    }],
    quiz: { id: 'q1', questions: [{ q: 1 }], published: true },
  };

  beforeEach(() => {
    p.lesson.findUnique.mockResolvedValue(source);
    p.course.findUnique.mockResolvedValue({ id: 'c1' });
    p.lesson.findFirst.mockResolvedValue({ order: 7 });
    p.lesson.create.mockImplementation(async ({ data }: any) => ({
      id: 'new', ...data, files: data.files.create.map((f: any, i: number) => ({ id: `copy-${i}`, ...f })),
    }));
  });

  it('duplicates within the course as a hidden lesson at the end, marked as a copy', async () => {
    await copyLesson('l1');
    const data = p.lesson.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ courseId: 'c1', topic: 'Hooks (עותק)', hidden: true, order: 8, contentMd: '# x' });
  });

  it('points the copy at the same stored files instead of uploading new ones', async () => {
    await copyLesson('l1');
    const data = p.lesson.create.mock.calls[0][0].data;
    expect(data.files.create).toEqual([
      { name: 'a.pdf', url: 'https://cdn/a.pdf', sizeBytes: 10n, required: true, hidden: false },
    ]);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('keeps an assignment hidden and optional in the copy', async () => {
    p.lesson.findUnique.mockResolvedValue({ ...source, assignments: [{ ...source.assignments[0], hidden: true, optional: true }] });
    await copyLesson('l1');
    expect(p.assignment.create.mock.calls[0][0].data).toMatchObject({ hidden: true, optional: true });
  });

  it('copies the assignments and the quiz, the quiz as an unpublished draft', async () => {
    await copyLesson('l1');
    const data = p.lesson.create.mock.calls[0][0].data;
    expect(p.assignment.create.mock.calls[0][0].data).toMatchObject({
      lessonId: 'new', title: 'T', description: 'D', allowedTypes: ['zip'], aiInstructions: 'ai', aiReviewEnabled: false,
    });
    expect(p.assignment.create.mock.calls[0][0].data).not.toHaveProperty('aiReferenceFiles');
    expect(data.quiz).toEqual({ create: { questions: [{ q: 1 }], published: false } });
  });

  it('drops a deadline that already passed and keeps one still ahead', async () => {
    const past = new Date(Date.now() - 86_400_000);
    const ahead = new Date(Date.now() + 86_400_000);
    p.lesson.findUnique.mockResolvedValue({
      ...source,
      assignments: [
        { ...source.assignments[0], id: 'a1', deadline: past },
        { ...source.assignments[0], id: 'a2', deadline: ahead },
        { ...source.assignments[0], id: 'a3', deadline: null },
      ],
    });
    const r = await copyLesson('l1');
    const created = p.assignment.create.mock.calls.map((c: any) => c[0].data);
    expect(created.map((a: any) => a.deadline)).toEqual([null, ahead, null]);
    expect(r.clearedDeadlines).toBe(1);
    expect(r.lesson).toMatchObject({ id: 'new' });
  });

  it('points each copied assignment at the copies of the files its AI review relied on', async () => {
    p.lesson.findUnique.mockResolvedValue({
      ...source,
      files: [
        source.files[0],
        { id: 'f2', name: 'b.pdf', url: 'https://cdn/b.pdf', sizeBytes: 5n, required: false, hidden: true },
      ],
      assignments: [{ ...source.assignments[0], aiReferenceFiles: [{ id: 'f2' }] }],
    });
    await copyLesson('l1');
    expect(p.assignment.create.mock.calls[0][0].data.aiReferenceFiles).toEqual({ connect: [{ id: 'copy-1' }] });
  });

  it('keeps the topic when copying to another course', async () => {
    p.course.findUnique.mockResolvedValue({ id: 'c2' });
    p.lesson.findFirst.mockResolvedValue(null);
    await copyLesson('l1', 'c2');
    const data = p.lesson.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ courseId: 'c2', topic: 'Hooks', order: 0 });
  });

  it('throws 404 for a missing lesson or target course', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    await expect(copyLesson('nope')).rejects.toMatchObject({ status: 404 });
    p.lesson.findUnique.mockResolvedValue(source);
    p.course.findUnique.mockResolvedValue(null);
    await expect(copyLesson('l1', 'nope')).rejects.toMatchObject({ status: 404 });
    expect(p.lesson.create).not.toHaveBeenCalled();
  });
});
