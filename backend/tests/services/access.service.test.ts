import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    lesson: { findUnique: vi.fn() },
    course: { findUnique: vi.fn() },
    studentGroup: { findFirst: vi.fn() },
    lessonAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    courseAccess: { findUnique: vi.fn() },
  },
}));

import { prisma } from '../../src/config/prisma';
import { assertLessonAccess, assertCourseAccess, getCourseReach } from '../../src/services/access.service';

const p = prisma as any;
beforeEach(() => {
  vi.clearAllMocks();
  p.courseAccess.findUnique.mockResolvedValue(null);
  p.lessonAccess.findMany.mockResolvedValue([]);
});

/** The thrown value carries a numeric `status` the error middleware reads. */
async function status(fn: () => Promise<unknown>): Promise<number | undefined> {
  try {
    await fn();
    return undefined;
  } catch (e: any) {
    return e.status;
  }
}

describe('assertLessonAccess', () => {
  it('lets an ADMIN through without touching the database', async () => {
    await expect(assertLessonAccess('anyone', 'ADMIN', 'l1')).resolves.toBeUndefined();
    expect(p.lesson.findUnique).not.toHaveBeenCalled();
  });

  it('throws 404 when the lesson does not exist', async () => {
    p.lesson.findUnique.mockResolvedValue(null);
    expect(await status(() => assertLessonAccess('s1', 'STUDENT', 'missing'))).toBe(404);
  });

  it('throws 403 when the lesson is hidden', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: true, course: { groupId: 'g1', hidden: false } });
    expect(await status(() => assertLessonAccess('s1', 'STUDENT', 'l1'))).toBe(403);
  });

  it('throws 403 when the parent course is hidden', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: false, course: { groupId: 'g1', hidden: true } });
    expect(await status(() => assertLessonAccess('s1', 'STUDENT', 'l1'))).toBe(403);
  });

  it('allows a student in the course group', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: false, course: { groupId: 'g1', hidden: false } });
    p.studentGroup.findFirst.mockResolvedValue({ id: 'sg1' });
    await expect(assertLessonAccess('s1', 'STUDENT', 'l1')).resolves.toBeUndefined();
    // Group membership is enough — no need to look at per-lesson grants.
    expect(p.lessonAccess.findUnique).not.toHaveBeenCalled();
  });

  it('allows a student outside the group who holds a lesson-access grant', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: false, course: { groupId: 'g1', hidden: false } });
    p.studentGroup.findFirst.mockResolvedValue(null);
    p.lessonAccess.findUnique.mockResolvedValue({ studentId: 's1', lessonId: 'l1' });
    await expect(assertLessonAccess('s1', 'STUDENT', 'l1')).resolves.toBeUndefined();
  });

  it('throws 403 for a student with neither group membership nor a grant', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: false, course: { groupId: 'g1', hidden: false } });
    p.studentGroup.findFirst.mockResolvedValue(null);
    p.lessonAccess.findUnique.mockResolvedValue(null);
    expect(await status(() => assertLessonAccess('s1', 'STUDENT', 'l1'))).toBe(403);
  });
});

describe('assertCourseAccess', () => {
  it('lets an ADMIN through without touching the database', async () => {
    await expect(assertCourseAccess('anyone', 'ADMIN', 'c1')).resolves.toBeUndefined();
    expect(p.course.findUnique).not.toHaveBeenCalled();
  });

  it('throws 404 when the course does not exist', async () => {
    p.course.findUnique.mockResolvedValue(null);
    expect(await status(() => assertCourseAccess('s1', 'STUDENT', 'missing'))).toBe(404);
  });

  it('throws 403 when the course is hidden', async () => {
    p.course.findUnique.mockResolvedValue({ groupId: 'g1', hidden: true });
    expect(await status(() => assertCourseAccess('s1', 'STUDENT', 'c1'))).toBe(403);
  });

  it('allows a student in the course group', async () => {
    p.course.findUnique.mockResolvedValue({ groupId: 'g1', hidden: false });
    p.studentGroup.findFirst.mockResolvedValue({ id: 'sg1' });
    await expect(assertCourseAccess('s1', 'STUDENT', 'c1')).resolves.toBeUndefined();
  });

  it('throws 403 for a student outside the course group', async () => {
    p.course.findUnique.mockResolvedValue({ groupId: 'g1', hidden: false });
    p.studentGroup.findFirst.mockResolvedValue(null);
    expect(await status(() => assertCourseAccess('s1', 'STUDENT', 'c1'))).toBe(403);
  });
});

describe('course-access grants', () => {
  it('a course grant opens the course to a student outside its group', async () => {
    p.course.findUnique.mockResolvedValue({ hidden: false, groupId: 'g1' });
    p.studentGroup.findFirst.mockResolvedValue(null);
    p.courseAccess.findUnique.mockResolvedValue({ studentId: 's1', courseId: 'c1' });
    await expect(assertCourseAccess('s1', 'STUDENT', 'c1')).resolves.toBeUndefined();
    expect(p.courseAccess.findUnique).toHaveBeenCalledWith({
      where: { studentId_courseId: { studentId: 's1', courseId: 'c1' } },
    });
  });

  it('a course grant opens every lesson of that course', async () => {
    p.lesson.findUnique.mockResolvedValue({ hidden: false, course: { id: 'c1', groupId: 'g1', hidden: false } });
    p.studentGroup.findFirst.mockResolvedValue(null);
    p.courseAccess.findUnique.mockResolvedValue({ studentId: 's1', courseId: 'c1' });
    await expect(assertLessonAccess('s1', 'STUDENT', 'l1')).resolves.toBeUndefined();
    expect(p.lessonAccess.findUnique).not.toHaveBeenCalled();
  });

  it('a course grant does not reveal a hidden course', async () => {
    p.course.findUnique.mockResolvedValue({ hidden: true, groupId: 'g1' });
    p.courseAccess.findUnique.mockResolvedValue({ studentId: 's1', courseId: 'c1' });
    expect(await status(() => assertCourseAccess('s1', 'STUDENT', 'c1'))).toBe(403);
  });
});

describe('getCourseReach', () => {
  const outsideTheGroup = () => {
    p.course.findUnique.mockResolvedValue({ hidden: false, groupId: 'g1' });
    p.studentGroup.findFirst.mockResolvedValue(null);
  };

  it('is full for an ADMIN, a group member and a course grant holder', async () => {
    expect(await getCourseReach('a', 'ADMIN', 'c1')).toEqual({ kind: 'full' });
    p.course.findUnique.mockResolvedValue({ hidden: false, groupId: 'g1' });
    p.studentGroup.findFirst.mockResolvedValue({ id: 'sg' });
    expect(await getCourseReach('s1', 'STUDENT', 'c1')).toEqual({ kind: 'full' });
    outsideTheGroup();
    p.courseAccess.findUnique.mockResolvedValue({ studentId: 's1', courseId: 'c1' });
    expect(await getCourseReach('s1', 'STUDENT', 'c1')).toEqual({ kind: 'full' });
  });

  it('is limited to the granted visible lessons for a single-lesson grant', async () => {
    outsideTheGroup();
    p.lessonAccess.findMany.mockResolvedValue([{ lessonId: 'l2' }]);
    expect(await getCourseReach('s1', 'STUDENT', 'c1')).toEqual({ kind: 'lessons', lessonIds: new Set(['l2']) });
    expect(p.lessonAccess.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { studentId: 's1', lesson: { courseId: 'c1', hidden: false } },
    }));
  });

  it('throws 403 without any grant, and for a hidden course even with a lesson grant', async () => {
    outsideTheGroup();
    expect(await status(() => getCourseReach('s1', 'STUDENT', 'c1'))).toBe(403);
    p.course.findUnique.mockResolvedValue({ hidden: true, groupId: 'g1' });
    p.lessonAccess.findMany.mockResolvedValue([{ lessonId: 'l2' }]);
    expect(await status(() => getCourseReach('s1', 'STUDENT', 'c1'))).toBe(403);
  });

  it('does not let a single-lesson grant pass the whole-course check', async () => {
    outsideTheGroup();
    p.lessonAccess.findMany.mockResolvedValue([{ lessonId: 'l2' }]);
    expect(await status(() => assertCourseAccess('s1', 'STUDENT', 'c1'))).toBe(403);
  });
});
