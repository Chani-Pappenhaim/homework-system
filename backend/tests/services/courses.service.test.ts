import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    course: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    studentGroup: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    lessonAccess: { findUnique: vi.fn() },
    courseFile: { findUnique: vi.fn(), delete: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn().mockResolvedValue(0) },
    courseAccess: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
    lessonFile: { count: vi.fn().mockResolvedValue(0) },
    submission: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    courseLink: { create: vi.fn(), delete: vi.fn() },
    lessonProgress: { findMany: vi.fn(), groupBy: vi.fn() },
  },
}));

const { uploadMock, destroyMock, assertCourseAccessMock } = vi.hoisted(() => ({
  uploadMock: vi.fn(),
  destroyMock: vi.fn(),
  assertCourseAccessMock: vi.fn(),
}));
// Keep the real toFileDTO — it is what converts BigInt sizes and must stay exercised.
vi.mock('../../src/utils/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/utils/storage')>()),
  uploadBuffer: uploadMock,
  destroyByUrl: destroyMock,
}));
const { confirmMock, discardMock } = vi.hoisted(() => ({ confirmMock: vi.fn(), discardMock: vi.fn() }));
vi.mock('../../src/services/pending-uploads.service', () => ({ confirmUpload: confirmMock, discardPendingUpload: discardMock }));
vi.mock('../../src/services/access.service', () => ({
  getCourseReach: assertCourseAccessMock,
}));

import { prisma } from '../../src/config/prisma';
import {
  getCoursesForUser,
  getCourseById,
  copyCourse,
  createCourse,
  updateCourse,
  addCourseLink,
  deleteCourseLink,
  uploadCourseFile,
  deleteCourseFile,
  deleteCourse,
  setCourseFileHidden,
  grantCourseAccess,
  grantCourseAccessByGroup,
  grantCourseAccessByEmails,
} from '../../src/services/courses.service';

const p = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  assertCourseAccessMock.mockResolvedValue(undefined);
  p.lessonProgress.findMany.mockResolvedValue([]);
  p.lessonProgress.groupBy.mockResolvedValue([]);
  p.studentGroup.count.mockResolvedValue(0);
});

describe('courses.service.getCoursesForUser', () => {
  it('ADMIN gets all courses unfiltered', async () => {
    p.course.findMany.mockResolvedValue([
      { id: 'c1', name: 'C1', groupId: 'g1', group: { name: 'G' }, _count: { lessons: 3 } },
    ]);
    const r = await getCoursesForUser('admin', 'ADMIN');
    expect(p.course.findMany).toHaveBeenCalledWith(expect.not.objectContaining({ where: expect.anything() }));
    expect(r[0]).toMatchObject({ id: 'c1', groupName: 'G', lessonCount: 3 });
  });

  it('names the group by seminar, class and year', async () => {
    p.course.findMany.mockResolvedValue([
      { id: 'c1', name: 'C1', group: { name: 'יד', seminar: 'סמינר מאיר', year: 'תשפ״ז' }, _count: { lessons: 0 } },
    ]);
    const r = await getCoursesForUser('admin', 'ADMIN');
    expect(r[0].groupName).toBe('סמינר מאיר יד תשפ״ז');
  });

  it('STUDENT only gets non-hidden courses in their groups or granted to them', async () => {
    p.user.findUnique.mockResolvedValue({ studentGroups: [{ groupId: 'g1' }] });
    p.course.findMany.mockResolvedValue([]);
    await getCoursesForUser('s1', 'STUDENT');
    expect(p.course.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        hidden: false,
        OR: [
          { groupId: { in: ['g1'] } },
          { access: { some: { studentId: 's1' } } },
          { lessons: { some: { hidden: false, lessonAccess: { some: { studentId: 's1' } } } } },
        ],
      },
    }));
  });

  it('STUDENT with only a single-lesson grant sees the course with just the granted lessons counted', async () => {
    p.user.findUnique.mockResolvedValue({ studentGroups: [{ groupId: 'g1' }] });
    p.course.findMany.mockResolvedValue([
      { id: 'own', name: 'Own', groupId: 'g1', group: { name: 'G' }, _count: { lessons: 5 }, access: [], lessons: [] },
      { id: 'viaCourse', name: 'VC', groupId: 'g2', group: { name: 'G' }, _count: { lessons: 4 }, access: [{ studentId: 's1' }], lessons: [] },
      { id: 'viaLesson', name: 'VL', groupId: 'g2', group: { name: 'G' }, _count: { lessons: 6 }, access: [], lessons: [{ id: 'l1' }] },
    ]);
    const r = await getCoursesForUser('s1', 'STUDENT');
    expect(r.map((c) => c.lessonCount)).toEqual([5, 4, 1]);
  });

  it('STUDENT gets completedLessons counted per course', async () => {
    p.user.findUnique.mockResolvedValue({ studentGroups: [{ groupId: 'g1' }] });
    p.course.findMany.mockResolvedValue([
      { id: 'c1', name: 'C1', groupId: 'g1', group: { name: 'G' }, _count: { lessons: 3 } },
      { id: 'c2', name: 'C2', groupId: 'g1', group: { name: 'G' }, _count: { lessons: 2 } },
    ]);
    p.lessonProgress.findMany.mockResolvedValue([
      { lesson: { courseId: 'c1' } },
      { lesson: { courseId: 'c1' } },
      { lesson: { courseId: 'c2' } },
    ]);
    const r = await getCoursesForUser('s1', 'STUDENT');
    expect(r[0]).toMatchObject({ id: 'c1', lessonCount: 3, completedLessons: 2 });
    expect(r[1]).toMatchObject({ id: 'c2', lessonCount: 2, completedLessons: 1 });
  });

  it('STUDENT lessonCount excludes hidden lessons so the meter can reach 100%', async () => {
    p.user.findUnique.mockResolvedValue({ studentGroups: [{ groupId: 'g1' }] });
    p.course.findMany.mockResolvedValue([]);
    await getCoursesForUser('s1', 'STUDENT');
    expect(p.course.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({
        _count: { select: { lessons: { where: { hidden: false } } } },
      }),
    }));
  });
});

describe('courses.service.getCourseById', () => {
  const course = () => ({
    id: 'c1', name: 'C', year: '2026', description: null, imageUrl: null, hidden: false,
    groupId: 'g1', links: [], files: [],
    lessons: [
      { id: 'l1', topic: 'A', lessonDate: null, hidden: false, order: 1 },
      { id: 'l2', topic: 'B', lessonDate: null, hidden: true, order: 2 },
    ],
    group: { name: 'G' }, _count: { lessons: 2 },
  });

  it('returns null when course missing', async () => {
    p.course.findUnique.mockResolvedValue(null);
    expect(await getCourseById('c1', 's1', 'ADMIN')).toBeNull();
  });

  it('ADMIN sees hidden lessons too', async () => {
    p.course.findUnique.mockResolvedValue(course());
    const r = await getCourseById('c1', 'admin', 'ADMIN');
    expect(r!.lessons).toHaveLength(2);
  });

  it("counts only the course group's students as having finished a lesson", async () => {
    p.course.findUnique.mockResolvedValue(course());
    await getCourseById('c1', 'admin', 'ADMIN');
    expect(p.lessonProgress.groupBy.mock.calls[0][0].where.student).toEqual({ studentGroups: { some: { groupId: 'g1' } } });
    expect(p.studentGroup.count).toHaveBeenCalledWith({ where: { groupId: 'g1' } });
  });

  it('STUDENT with group access sees only visible lessons', async () => {
    p.course.findUnique.mockResolvedValue(course());
    p.studentGroup.findFirst.mockResolvedValue({ id: 'sg' });
    const r = await getCourseById('c1', 's1', 'STUDENT');
    expect(r!.lessons).toHaveLength(1);
    expect(r!.lessons[0].id).toBe('l1');
  });

  it('STUDENT with a single-lesson grant gets every lesson listed but the others locked, and no course material', async () => {
    p.course.findUnique.mockResolvedValue({
      ...course(),
      links: [{ id: 'k', label: 'x', url: 'u' }],
      lessons: [
        { id: 'l1', topic: 'A', lessonDate: null, hidden: false, order: 1 },
        { id: 'l3', topic: 'C', lessonDate: null, hidden: false, order: 3 },
      ],
    });
    assertCourseAccessMock.mockResolvedValue({ kind: 'lessons', lessonIds: new Set(['l3']) });
    const r = await getCourseById('c1', 's1', 'STUDENT');
    expect(r!.lessons.map((l: any) => [l.id, l.locked])).toEqual([['l1', true], ['l3', undefined]]);
    expect(r!.links).toEqual([]);
    expect(r!.files).toEqual([]);
  });

  it('throws 403 for a student without access', async () => {
    p.course.findUnique.mockResolvedValue(course());
    assertCourseAccessMock.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    await expect(getCourseById('c1', 's1', 'STUDENT')).rejects.toMatchObject({ status: 403 });
  });
});

describe('courses.service.copyCourse', () => {
  it('throws 404 when source course not found', async () => {
    p.course.findUnique.mockResolvedValue(null);
    await expect(copyCourse('c1', 'g2')).rejects.toMatchObject({ status: 404 });
  });

  it('clones course into target group with nested lessons/links/files, keeping hidden lessons hidden', async () => {
    p.course.findUnique.mockResolvedValue({
      id: 'c1', name: 'Src', year: '2026', description: 'd', imageUrl: null,
      links: [{ id: 'lk1', courseId: 'c1', label: 'L', url: 'u', order: 0 }],
      files: [{ id: 'f1', courseId: 'c1', uploadedAt: new Date(), name: 'n', url: 'u', sizeBytes: 1n }],
      lessons: [{
        id: 'l1', courseId: 'c1', createdAt: new Date(), topic: 'T', hidden: true, order: 1,
        files: [], assignments: [{ id: 'a1', lessonId: 'l1', createdAt: new Date(), title: 'A' }],
        quiz: { id: 'q1', lessonId: 'l1', questions: [{ question: 'Q' }], published: true },
      }],
    });
    p.course.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'c2', ...data, group: { name: 'G2' }, _count: { lessons: 1 } }));
    const r = await copyCourse('c1', 'g2');
    const createArg = p.course.create.mock.calls[0][0].data;
    expect(createArg.groupId).toBe('g2');
    expect(createArg.hidden).toBe(false);
    // a lesson the teacher held back stays held back; ids are stripped
    expect(createArg.lessons.create[0].hidden).toBe(true);
    expect(createArg.lessons.create[0]).not.toHaveProperty('id');
    // the quiz comes along as an unpublished draft
    expect(createArg.lessons.create[0].quiz).toEqual({ create: { questions: [{ question: 'Q' }], published: false } });
    expect(r.course).toMatchObject({ id: 'c2', groupName: 'G2' });
    expect(r.clearedDeadlines).toBe(0);
  });

  it("drops the deadlines that already passed (copying last year's course) and keeps future ones", async () => {
    const past = new Date(Date.now() - 86_400_000);
    const ahead = new Date(Date.now() + 86_400_000);
    p.course.findUnique.mockResolvedValue({
      id: 'c1', name: 'Src', links: [], files: [],
      lessons: [
        { id: 'l1', files: [], quiz: null, assignments: [{ id: 'a1', title: 'A', deadline: past }, { id: 'a2', title: 'B', deadline: ahead }] },
        { id: 'l2', files: [], quiz: null, assignments: [{ id: 'a3', title: 'C', deadline: past }] },
      ],
    });
    p.course.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'c2', ...data, group: { name: 'G2' }, _count: { lessons: 2 } }));
    const r = await copyCourse('c1', 'g2');
    const lessons = p.course.create.mock.calls[0][0].data.lessons.create;
    expect(lessons[0].assignments.create.map((a: any) => a.deadline)).toEqual([null, ahead]);
    expect(lessons[1].assignments.create[0].deadline).toBeNull();
    expect(r.clearedDeadlines).toBe(2);
  });
});

describe('courses.service create/update + links + files', () => {
  it('createCourse returns a DTO', async () => {
    p.course.create.mockResolvedValue({ id: 'c1', name: 'C', group: { name: 'G' }, _count: { lessons: 0 } });
    const r = await createCourse({ name: 'C', groupId: 'g1' });
    expect(r).toMatchObject({ id: 'c1', groupName: 'G', lessonCount: 0 });
  });
  it('updateCourse returns a DTO', async () => {
    p.course.update.mockResolvedValue({ id: 'c1', name: 'C2', group: { name: 'G' }, _count: { lessons: 2 } });
    const r = await updateCourse('c1', { name: 'C2' });
    expect(r).toMatchObject({ id: 'c1', name: 'C2', lessonCount: 2 });
  });
  it('addCourseLink creates the link', async () => {
    p.courseLink.create.mockResolvedValue({ id: 'lk1' });
    await addCourseLink('c1', 'Label', 'http://u', 3);
    expect(p.courseLink.create).toHaveBeenCalledWith({ data: { courseId: 'c1', label: 'Label', url: 'http://u', order: 3 } });
  });
  it('addCourseLink only stores http(s) links with a name', async () => {
    await expect(addCourseLink('c1', 'X', 'javascript:alert(1)')).rejects.toMatchObject({ status: 400 });
    await expect(addCourseLink('c1', 'X', 'not a url at all')).rejects.toMatchObject({ status: 400 });
    await expect(addCourseLink('c1', '  ', 'https://a.com')).rejects.toMatchObject({ status: 400 });
    expect(p.courseLink.create).not.toHaveBeenCalled();
  });
  it('addCourseLink adds https:// to a link pasted without a scheme', async () => {
    p.courseLink.create.mockResolvedValue({});
    await addCourseLink('c1', 'Docs', 'www.example.com/a');
    expect(p.courseLink.create.mock.calls[0][0].data.url).toBe('https://www.example.com/a');
  });
  it('deleteCourseLink deletes by composite id', async () => {
    p.courseLink.delete.mockResolvedValue({});
    await deleteCourseLink('c1', 'lk1');
    expect(p.courseLink.delete).toHaveBeenCalledWith({ where: { id: 'lk1', courseId: 'c1' } });
  });
  it('uploadCourseFile uploads a buffer, stores the real Cloudinary url in the DB row, and returns a download-link DTO', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 42, resourceType: 'image', publicId: 'p' });
    p.courseFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadCourseFile('c1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' }, undefined, 'u1');
    expect(p.courseFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ courseId: 'c1', name: 'x.pdf', url: 'https://cdn/x.pdf' }) });
    expect(r).toMatchObject({ courseId: 'c1', name: 'x.pdf', extension: 'pdf' });
    expect(r.url).toMatch(/^\/files\/download\//);
  });

  it('uploadCourseFile refuses an unsupported type naming the file, and releases a direct upload', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    const url = 'https://res.cloudinary.com/our-cloud/raw/upload/v1/courses/virus.exe';
    const err: any = await uploadCourseFile('c1', { url, bytes: 10, originalName: 'virus.exe' }, undefined, 'u1').catch((e) => e);
    expect(err).toMatchObject({ status: 400 });
    expect(err.clientMessage).toContain('virus.exe');
    expect(discardMock).toHaveBeenCalledWith(url, 'u1');
    expect(p.courseFile.create).not.toHaveBeenCalled();
  });

  it('uploadCourseFile stores an already-uploaded url without calling Cloudinary again', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'our-cloud';
    const url = 'https://res.cloudinary.com/our-cloud/image/upload/v1/courses/x.pdf';
    p.courseFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadCourseFile('c1', { url, bytes: 42, originalName: 'x.pdf' }, undefined, 'u1');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(p.courseFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ courseId: 'c1', name: 'x.pdf', url }) });
    expect(confirmMock).toHaveBeenCalledWith(url);
    expect(r).toMatchObject({ courseId: 'c1', name: 'x.pdf', extension: 'pdf' });
    expect(r.url).toMatch(/^\/files\/download\//);
  });

  it('uploadCourseFile uses the given display name over the original filename', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 42, resourceType: 'image', publicId: 'p' });
    p.courseFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadCourseFile('c1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' }, '  מצגת שיעור 1  ');
    expect(r.name).toBe('מצגת שיעור 1');
  });

  it('uploadCourseFile falls back to the original name when the display name is blank', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 42, resourceType: 'image', publicId: 'p' });
    p.courseFile.create.mockImplementation(({ data }: any) => Promise.resolve(data));
    const r: any = await uploadCourseFile('c1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' }, '   ');
    expect(r.name).toBe('x.pdf');
  });

  it('uploadCourseFile returns sizeBytes as a string so JSON.stringify cannot throw on BigInt', async () => {
    uploadMock.mockResolvedValue({ url: 'https://cdn/x.pdf', bytes: 42, resourceType: 'image', publicId: 'p' });
    // Prisma hands back a BigInt for sizeBytes; the DTO must stringify it.
    p.courseFile.create.mockResolvedValue({ id: 'f1', courseId: 'c1', name: 'x.pdf', url: 'https://cdn/x.pdf', sizeBytes: 42n });
    const r: any = await uploadCourseFile('c1', { buffer: Buffer.from('x'), mimeType: 'application/pdf', originalName: 'x.pdf' });
    expect(r.sizeBytes).toBe('42');
    expect(() => JSON.stringify(r)).not.toThrow();
  });
  it('deleteCourseFile throws 404 when the file is missing', async () => {
    p.courseFile.findUnique.mockResolvedValue(null);
    await expect(deleteCourseFile('c1', 'f1')).rejects.toMatchObject({ status: 404 });
  });
  it('deleteCourseFile deletes the row, then the asset once nothing references it', async () => {
    p.courseFile.findUnique.mockResolvedValue({ id: 'f1', url: 'https://res.cloudinary.com/demo/upload/v1/courses/abc.pdf' });
    destroyMock.mockResolvedValue({});
    p.courseFile.delete.mockResolvedValue({});
    await deleteCourseFile('c1', 'f1');
    expect(p.courseFile.delete).toHaveBeenCalledWith({ where: { id: 'f1' } });
    expect(destroyMock).toHaveBeenCalledWith('https://res.cloudinary.com/demo/upload/v1/courses/abc.pdf');
  });
  it('deleteCourseFile keeps the asset while a copied course still references it', async () => {
    p.courseFile.findUnique.mockResolvedValue({ id: 'f1', url: 'https://cdn/shared.pdf' });
    p.courseFile.delete.mockResolvedValue({});
    p.courseFile.count.mockResolvedValueOnce(1);
    await deleteCourseFile('c1', 'f1');
    expect(p.courseFile.delete).toHaveBeenCalledWith({ where: { id: 'f1' } });
    expect(destroyMock).not.toHaveBeenCalled();
  });
});

describe('courses.service.deleteCourse', () => {
  it('throws 404 when the course is missing', async () => {
    p.course.findUnique.mockResolvedValue(null);
    await expect(deleteCourse('c1')).rejects.toMatchObject({ status: 404 });
    expect(p.course.delete).not.toHaveBeenCalled();
  });

  it('deletes the course, then destroys its now-unreferenced file assets', async () => {
    p.course.findUnique.mockResolvedValue({
      id: 'c1',
      files: [{ url: 'https://cdn/course-file.pdf' }],
      lessons: [{ files: [{ url: 'https://cdn/lesson-a.pdf' }, { url: 'https://cdn/lesson-b.pdf' }] }],
    });
    destroyMock.mockResolvedValue({});
    p.course.delete.mockResolvedValue({});
    await deleteCourse('c1');
    expect(destroyMock).toHaveBeenCalledTimes(3);
    expect(destroyMock).toHaveBeenCalledWith('https://cdn/course-file.pdf');
    expect(destroyMock).toHaveBeenCalledWith('https://cdn/lesson-a.pdf');
    expect(p.course.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });

  it('keeps assets that another course still references through a copy', async () => {
    p.course.findUnique.mockResolvedValue({
      id: 'c1',
      files: [{ url: 'https://cdn/shared.pdf' }],
      lessons: [{ files: [{ url: 'https://cdn/own.pdf' }] }],
    });
    p.course.delete.mockResolvedValue({});
    p.courseFile.count.mockImplementation(({ where }: any) => Promise.resolve(where.url === 'https://cdn/shared.pdf' ? 1 : 0));
    await deleteCourse('c1');
    expect(destroyMock).toHaveBeenCalledTimes(1);
    expect(destroyMock).toHaveBeenCalledWith('https://cdn/own.pdf');
    p.courseFile.count.mockResolvedValue(0);
  });

  it('still deletes the course when a storage destroy fails', async () => {
    p.course.findUnique.mockResolvedValue({ id: 'c1', files: [{ url: 'https://cdn/x.pdf' }], lessons: [] });
    destroyMock.mockRejectedValue(new Error('cloudinary down'));
    p.course.delete.mockResolvedValue({});
    await deleteCourse('c1');
    expect(p.course.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });
});

describe('courses.service hidden files', () => {
  it('a student is never sent the hidden files', async () => {
    p.course.findUnique.mockResolvedValue(null);
    await getCourseById('c1', 's1', 'STUDENT').catch(() => {});
    expect(p.course.findUnique.mock.calls[0][0].include.files.where).toEqual({ hidden: false });
  });

  it('the teacher gets every file', async () => {
    p.course.findUnique.mockResolvedValue(null);
    await getCourseById('c1', 'admin', 'ADMIN');
    expect(p.course.findUnique.mock.calls[0][0].include.files.where).toEqual({});
  });

  it('setCourseFileHidden flips the flag on a file of that course', async () => {
    p.courseFile.findUnique.mockResolvedValue({ id: 'f1', courseId: 'c1' });
    p.courseFile.update.mockResolvedValue({ id: 'f1', name: 'a.pdf', url: 'https://x/a.pdf', sizeBytes: null, hidden: true });
    const r: any = await setCourseFileHidden('c1', 'f1', true, 'admin');
    expect(p.courseFile.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { hidden: true } });
    expect(r.hidden).toBe(true);
  });

  it('setCourseFileHidden throws 404 for a file of another course', async () => {
    p.courseFile.findUnique.mockResolvedValue(null);
    await expect(setCourseFileHidden('c1', 'f9', true, 'admin')).rejects.toMatchObject({ status: 404 });
  });
});

describe('courses.service course access', () => {
  it('grants a student access to the course', async () => {
    p.user.findFirst.mockResolvedValue({ id: 's1' });
    p.courseAccess.findUnique.mockResolvedValue(null);
    await grantCourseAccess('c1', 's1');
    expect(p.courseAccess.create).toHaveBeenCalledWith({ data: { studentId: 's1', courseId: 'c1' } });
  });

  it('throws 404 for someone who is not a student', async () => {
    p.user.findFirst.mockResolvedValue(null);
    await expect(grantCourseAccess('c1', 'x')).rejects.toMatchObject({ status: 404 });
    expect(p.courseAccess.create).not.toHaveBeenCalled();
  });

  it('throws 409 when the student already has access', async () => {
    p.user.findFirst.mockResolvedValue({ id: 's1' });
    p.courseAccess.findUnique.mockResolvedValue({ studentId: 's1', courseId: 'c1' });
    await expect(grantCourseAccess('c1', 's1')).rejects.toMatchObject({ status: 409 });
  });

  it('lets a whole group into the course in one call, skipping those who already have access', async () => {
    p.studentGroup.findMany.mockResolvedValue([{ studentId: 's1' }, { studentId: 's2' }]);
    p.courseAccess.createMany.mockResolvedValue({ count: 1 });
    expect(await grantCourseAccessByGroup('c1', 'g1')).toEqual({ granted: 1 });
    expect(p.courseAccess.createMany).toHaveBeenCalledWith({
      data: [{ studentId: 's1', courseId: 'c1' }, { studentId: 's2', courseId: 'c1' }],
      skipDuplicates: true,
    });
  });

  it('grants nothing for an empty group without hitting the database', async () => {
    p.studentGroup.findMany.mockResolvedValue([]);
    expect(await grantCourseAccessByGroup('c1', 'g1')).toEqual({ granted: 0 });
    expect(p.courseAccess.createMany).not.toHaveBeenCalled();
  });

  it('grants access from emails case-insensitively and reports the unknown ones', async () => {
    p.user.findMany.mockResolvedValue([{ id: 's1', email: 'a@x.com' }]);
    p.courseAccess.createMany.mockResolvedValue({ count: 1 });
    const r = await grantCourseAccessByEmails('c1', [' A@x.com ', 'a@x.com', 'nobody@x.com']);
    expect(r).toEqual({ granted: 1, notFound: ['nobody@x.com'] });
    expect(p.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: { in: ['a@x.com', 'nobody@x.com'] }, role: 'STUDENT' },
    }));
  });
});
