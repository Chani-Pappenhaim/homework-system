import { describe, it, expect, vi, beforeEach } from 'vitest';

// Keep the Redis/BullMQ queues out of the import chain — the messages and
// submissions controllers enqueue jobs through this module.
// Every token signed here belongs to a live session.
vi.mock('../../src/services/session.service', () => ({
  isSessionCurrent: vi.fn(async () => true),
  touchLastSeen: vi.fn(),
  revokeAllSessions: vi.fn(async () => 1),
  getOnlineStudents: vi.fn(async () => ({ count: 0, windowMinutes: 5, students: [] })),
}));
vi.mock('../../src/infrastructure/queues/queues', () => ({
  emailQueue: { add: vi.fn() },
  aiReviewQueue: { add: vi.fn() },
}));

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    messageThread: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    messageEntry: {
      create: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    entryReaction: { findMany: vi.fn(), count: vi.fn() },
    appSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock('../../src/services/courses.service', () => ({
  getCoursesForUser: vi.fn(),
  createCourse: vi.fn(),
  getCourseById: vi.fn(),
  updateCourse: vi.fn(),
  copyCourse: vi.fn(),
  addCourseLink: vi.fn(),
  deleteCourseLink: vi.fn(),
  uploadCourseFile: vi.fn(),
  deleteCourseFile: vi.fn(),
  setCourseFileHidden: vi.fn(),
  getCourseAccess: vi.fn(),
  grantCourseAccess: vi.fn(),
  grantCourseAccessByGroup: vi.fn(),
  grantCourseAccessByEmails: vi.fn(),
  revokeCourseAccess: vi.fn(),
}));
vi.mock('../../src/services/groups.service', () => ({
  getGroups: vi.fn(),
  createGroup: vi.fn(),
  getGroupById: vi.fn(),
  updateGroup: vi.fn(),
  addStudent: vi.fn(),
  removeStudent: vi.fn(),
  importStudents: vi.fn(),
  resetStudentPassword: vi.fn(),
  resetStudentPasswordById: vi.fn(),
  createStudentAccount: vi.fn(),
  updateStudentAccount: vi.fn(),
  deleteStudentAccount: vi.fn(),
}));
vi.mock('../../src/services/students.service', () => ({
  findStudentByEmail: vi.fn(),
  searchStudents: vi.fn(),
  getStudentsOverview: vi.fn(),
  getStudentProfile: vi.fn(),
}));
vi.mock('../../src/services/lessons.service', () => ({
  getLessons: vi.fn(),
  createLesson: vi.fn(),
  getLessonById: vi.fn(),
  setLessonProgress: vi.fn(),
  updateLesson: vi.fn(),
  reorderLessons: vi.fn(),
  uploadLessonFile: vi.fn(),
  deleteLessonFile: vi.fn(),
  renameLessonFile: vi.fn(),
  setLessonFileRequired: vi.fn(),
  markLessonFileViewed: vi.fn(),
  getLessonAccess: vi.fn(),
  grantLessonAccess: vi.fn(),
  revokeLessonAccess: vi.fn(),
  setLessonFileHidden: vi.fn(),
  copyLesson: vi.fn(),
}));
vi.mock('../../src/services/assignments.service', () => ({
  getAssignments: vi.fn(),
  createAssignment: vi.fn(),
  updateAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
  importAssignments: vi.fn(),
  getAssignmentSubmissions: vi.fn(),
}));
vi.mock('../../src/services/quizzes.service', () => ({
  getQuiz: vi.fn(),
  submitQuizAttempt: vi.fn(),
  getQuizResults: vi.fn(),
}));
vi.mock('../../src/services/ai-usage.service', () => ({
  getSummary: vi.fn(),
}));
vi.mock('../../src/services/ai-availability', () => ({ aiAvailability: vi.fn(), assertAiAvailable: vi.fn() }));

import request from 'supertest';
import { createApp } from '../../src/app';
import { signAccessToken } from '../../src/utils/jwt';
import { GENERIC_SERVER_ERROR } from '../../src/utils/http';
import { prisma } from '../../src/config/prisma';
import * as coursesService from '../../src/services/courses.service';
import * as groupsService from '../../src/services/groups.service';
import * as lessonsService from '../../src/services/lessons.service';
import * as assignmentsService from '../../src/services/assignments.service';
import * as quizzesService from '../../src/services/quizzes.service';
import * as aiUsageService from '../../src/services/ai-usage.service';
import * as aiAvailabilityModule from '../../src/services/ai-availability';
import * as studentsService from '../../src/services/students.service';

const p = prisma as any;
const app = createApp();
const student = signAccessToken({ userId: 'stud1', role: 'STUDENT' });
const admin = signAccessToken({ userId: 'admin1', role: 'ADMIN' });
const bearer = (t: string) => ['Authorization', `Bearer ${t}`] as const;

beforeEach(() => {
  vi.clearAllMocks();
  p.entryReaction.findMany.mockResolvedValue([]);
  p.entryReaction.count.mockResolvedValue(0);
});

describe('auth guard', () => {
  it('rejects a request with no token', async () => {
    const res = await request(app).get('/api/courses');
    expect(res.status).toBe(401);
  });
});

describe('courses controller', () => {
  it('GET /api/courses returns the caller’s courses', async () => {
    (coursesService.getCoursesForUser as any).mockResolvedValue([{ id: 'c1' }]);
    const res = await request(app).get('/api/courses').set(...bearer(student));
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(coursesService.getCoursesForUser).toHaveBeenCalledWith('stud1', 'STUDENT');
  });

  it('POST /api/courses is admin-only', async () => {
    const res = await request(app).post('/api/courses').set(...bearer(student)).send({ name: 'x' });
    expect(res.status).toBe(403);
    expect(coursesService.createCourse).not.toHaveBeenCalled();
  });

  it('POST /api/courses creates for an admin', async () => {
    (coursesService.createCourse as any).mockResolvedValue({ id: 'c9' });
    const res = await request(app).post('/api/courses').set(...bearer(admin)).send({ name: 'React' });
    expect(res.status).toBe(201);
    expect(res.body.data.course).toMatchObject({ id: 'c9' });
  });

  it('GET /api/courses/:id maps a missing course to 404', async () => {
    (coursesService.getCourseById as any).mockResolvedValue(null);
    const res = await request(app).get('/api/courses/nope').set(...bearer(student));
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('groups controller', () => {
  it('GET /api/groups is admin-only', async () => {
    const res = await request(app).get('/api/groups').set(...bearer(student));
    expect(res.status).toBe(403);
  });

  it('GET /api/groups lists for an admin', async () => {
    (groupsService.getGroups as any).mockResolvedValue([{ id: 'g1' }]);
    const res = await request(app).get('/api/groups').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.groups).toEqual([{ id: 'g1' }]);
  });

  it('POST /api/groups creates a group', async () => {
    (groupsService.createGroup as any).mockResolvedValue({ id: 'g9' });
    const res = await request(app).post('/api/groups').set(...bearer(admin)).send({ name: 'י"ב' });
    expect(res.status).toBe(201);
  });
});

describe('lessons controller', () => {
  it('GET /api/lessons/:id passes the caller identity to the service', async () => {
    (lessonsService.getLessonById as any).mockResolvedValue({ id: 'l1' });
    const res = await request(app).get('/api/lessons/l1').set(...bearer(student));
    expect(res.status).toBe(200);
    expect(lessonsService.getLessonById).toHaveBeenCalledWith('l1', 'stud1', 'STUDENT');
  });

  it('GET /api/lessons/:id maps a 403 from the service to a 403 envelope', async () => {
    (lessonsService.getLessonById as any).mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 })
    );
    const res = await request(app).get('/api/lessons/hidden').set(...bearer(student));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: 'אין לך הרשאה לבצע פעולה זו.' });
  });

  it('POST /api/lessons/:id/progress records completion', async () => {
    (lessonsService.setLessonProgress as any).mockResolvedValue({ completed: true });
    const res = await request(app).post('/api/lessons/l1/progress').set(...bearer(student)).send({ completed: true });
    expect(res.status).toBe(200);
    expect(lessonsService.setLessonProgress).toHaveBeenCalledWith('stud1', 'l1', true, 'STUDENT');
  });

  it('POST /api/lessons/:id/progress maps a blocked completion (missing required files) to a 400 envelope', async () => {
    (lessonsService.setLessonProgress as any).mockRejectedValue(
      Object.assign(new Error('יש לסמן את הקבצים הבאים כנצפו לפני סיום השיעור: סרטון חובה'), { status: 400 })
    );
    const res = await request(app).post('/api/lessons/l1/progress').set(...bearer(student)).send({ completed: true });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('PATCH /api/lessons/:id/files/:fileId/required is admin-only', async () => {
    const res = await request(app)
      .patch('/api/lessons/l1/files/f1/required')
      .set(...bearer(student))
      .send({ required: true });
    expect(res.status).toBe(403);
    expect(lessonsService.setLessonFileRequired).not.toHaveBeenCalled();
  });

  it('PATCH /api/lessons/:id/files/:fileId/required toggles the flag for an admin', async () => {
    (lessonsService.setLessonFileRequired as any).mockResolvedValue({ id: 'f1', required: true });
    const res = await request(app)
      .patch('/api/lessons/l1/files/f1/required')
      .set(...bearer(admin))
      .send({ required: true });
    expect(res.status).toBe(200);
    expect(lessonsService.setLessonFileRequired).toHaveBeenCalledWith('l1', 'f1', true, 'admin1');
  });

  it('POST /api/lessons/:id/files/:fileId/view marks a file as viewed for the caller', async () => {
    (lessonsService.markLessonFileViewed as any).mockResolvedValue(undefined);
    const res = await request(app)
      .post('/api/lessons/l1/files/f1/view')
      .set(...bearer(student));
    expect(res.status).toBe(200);
    expect(lessonsService.markLessonFileViewed).toHaveBeenCalledWith('stud1', 'STUDENT', 'l1', 'f1');
  });

  it('POST /api/lessons/:id/files/:fileId/view maps a missing file to a 404 envelope', async () => {
    (lessonsService.markLessonFileViewed as any).mockRejectedValue(
      Object.assign(new Error('File not found'), { status: 404 })
    );
    const res = await request(app)
      .post('/api/lessons/l1/files/f1/view')
      .set(...bearer(student));
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('assignments controller', () => {
  it('GET /api/lessons/:lessonId/assignments lists', async () => {
    (assignmentsService.getAssignments as any).mockResolvedValue([{ id: 'a1' }]);
    const res = await request(app).get('/api/lessons/l1/assignments').set(...bearer(student));
    expect(res.status).toBe(200);
  });

  it('GET /api/assignments/:id/submissions is admin-only', async () => {
    const res = await request(app).get('/api/assignments/a1/submissions').set(...bearer(student));
    expect(res.status).toBe(403);
  });

  it('GET /api/assignments/:id/submissions returns rows for an admin', async () => {
    (assignmentsService.getAssignmentSubmissions as any).mockResolvedValue([{ id: 's1' }]);
    const res = await request(app).get('/api/assignments/a1/submissions').set(...bearer(admin));
    expect(res.status).toBe(200);
  });
});

describe('quizzes controller', () => {
  it('GET /api/lessons/:id/quiz returns a quiz', async () => {
    (quizzesService.getQuiz as any).mockResolvedValue({ id: 'q1', questions: [] });
    const res = await request(app).get('/api/lessons/l1/quiz').set(...bearer(student));
    expect(res.status).toBe(200);
    expect(quizzesService.getQuiz).toHaveBeenCalledWith('l1', 'stud1', 'STUDENT');
  });

  it('POST /api/lessons/:id/quiz/attempt is student-only', async () => {
    const res = await request(app).post('/api/lessons/l1/quiz/attempt').set(...bearer(admin)).send({ answers: [] });
    expect(res.status).toBe(403);
  });

  it('POST /api/lessons/:id/quiz/attempt scores an attempt', async () => {
    (quizzesService.submitQuizAttempt as any).mockResolvedValue({ score: 100, correct: 1, total: 1 });
    const res = await request(app).post('/api/lessons/l1/quiz/attempt').set(...bearer(student)).send({ answers: [0] });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ score: 100 });
  });
});

describe('ai-usage controller', () => {
  it('GET /api/ai-usage/summary is admin-only', async () => {
    const res = await request(app).get('/api/ai-usage/summary').set(...bearer(student));
    expect(res.status).toBe(403);
  });

  it('GET /api/ai-usage/summary returns the summary for an admin', async () => {
    (aiUsageService.getSummary as any).mockResolvedValue({ totalUsd: 1.23 });
    const res = await request(app).get('/api/ai-usage/summary').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ totalUsd: 1.23 });
  });

  it('maps a thrown service error to a 500 envelope without leaking the internal message', async () => {
    (aiUsageService.getSummary as any).mockRejectedValue(new Error('boom'));
    const res = await request(app).get('/api/ai-usage/summary').set(...bearer(admin));
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    // The real cause (which could be a DB / secret detail) must never reach the client.
    expect(res.body.error).not.toContain('boom');
    expect(res.body.error).toBe(GENERIC_SERVER_ERROR);
  });

  it('GET /api/ai-usage/availability answers any signed-in user', async () => {
    const status = { available: false, reason: 'daily-quota', resumesAt: '2026-10-15T07:00:00.000Z' };
    (aiAvailabilityModule.aiAvailability as any).mockResolvedValue(status);
    const res = await request(app).get('/api/ai-usage/availability').set(...bearer(student));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(status);
  });

  it('GET /api/ai-usage/availability needs a signed-in user', async () => {
    const res = await request(app).get('/api/ai-usage/availability');
    expect(res.status).toBe(401);
  });

  it('PUT /api/ai-usage/settings is admin-only', async () => {
    const res = await request(app).put('/api/ai-usage/settings').set(...bearer(student)).send({ paidFallback: 'NEVER' });
    expect(res.status).toBe(403);
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('PUT /api/ai-usage/settings saves a valid choice', async () => {
    p.appSettings.upsert.mockResolvedValue({ id: 'app', aiPaidFallback: 'NEVER', aiModel: null, aiGeneralInstructions: null });
    const res = await request(app).put('/api/ai-usage/settings').set(...bearer(admin)).send({ paidFallback: 'NEVER' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ paidFallback: 'NEVER', model: null, generalInstructions: null });
  });

  it('PUT /api/ai-usage/settings saves the model and the general instructions', async () => {
    p.appSettings.upsert.mockResolvedValue({
      id: 'app', aiPaidFallback: 'DAILY_QUOTA', aiModel: 'gemini-2.5-flash', aiGeneralInstructions: 'כתבי בחום',
    });
    const res = await request(app).put('/api/ai-usage/settings').set(...bearer(admin))
      .send({ model: 'gemini-2.5-flash', generalInstructions: 'כתבי בחום' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ model: 'gemini-2.5-flash', generalInstructions: 'כתבי בחום' });
    expect(JSON.stringify(res.body)).not.toMatch(/api.?key/i);
  });

  it('PUT /api/ai-usage/settings rejects a model id that is not a plain id', async () => {
    const res = await request(app).put('/api/ai-usage/settings').set(...bearer(admin)).send({ model: 'a/b?c' });
    expect(res.status).toBe(400);
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('PUT /api/ai-usage/settings rejects an unknown choice with 400', async () => {
    const res = await request(app).put('/api/ai-usage/settings').set(...bearer(admin)).send({ paidFallback: 'ALWAYS' });
    expect(res.status).toBe(400);
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });
});

describe('messages controller', () => {
  const listedThread = {
    id: 'm1', audience: 'DIRECT', subject: null, groupId: null, group: null, assignmentId: null,
    createdAt: new Date('2026-10-01T10:00:00Z'), _count: { participants: 1 }, participants: [], entries: [],
  };

  it('POST /api/messages rejects an empty body with 400', async () => {
    const res = await request(app).post('/api/messages').set(...bearer(student)).send({ content: '   ' });
    expect(res.status).toBe(400);
    expect(p.messageThread.create).not.toHaveBeenCalled();
  });

  it('POST /api/messages stores the message and enqueues the teacher email', async () => {
    p.messageThread.create.mockResolvedValue({ id: 'm1', participants: [{ student: { id: 'stud1', name: 'Dina', email: 'd@x' } }] });
    const res = await request(app).post('/api/messages').set(...bearer(student)).send({ content: 'hi' });
    expect(res.status).toBe(201);
    expect(p.messageThread.create).toHaveBeenCalled();
  });

  it('GET /api/messages is admin-only and lists all messages', async () => {
    p.messageEntry.groupBy.mockResolvedValue([]);
    p.messageThread.findMany.mockResolvedValue([listedThread]);
    const forbidden = await request(app).get('/api/messages').set(...bearer(student));
    expect(forbidden.status).toBe(403);
    const ok = await request(app).get('/api/messages').set(...bearer(admin));
    expect(ok.status).toBe(200);
    expect(ok.body.data.messages).toEqual([expect.objectContaining({ id: 'm1', replyCount: 0 })]);
  });

  it('GET /api/messages/mine returns only the student’s own messages', async () => {
    p.messageEntry.groupBy.mockResolvedValue([]);
    p.messageThread.findMany.mockResolvedValue([listedThread]);
    const res = await request(app).get('/api/messages/mine').set(...bearer(student));
    expect(res.status).toBe(200);
    expect(p.messageThread.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { participants: { some: { studentId: 'stud1' } } } })
    );
  });

  it('POST /api/messages/:id/reply rejects an empty reply with 400', async () => {
    const res = await request(app).post('/api/messages/m1/reply').set(...bearer(admin)).send({ reply: '' });
    expect(res.status).toBe(400);
  });

  it('POST /api/messages/:id/reply saves the reply for an admin', async () => {
    p.messageThread.findUnique
      .mockResolvedValueOnce({
        id: 'm1', audience: 'DIRECT', entries: [{ content: 'q' }],
        participants: [{ studentId: 'stud1', student: { id: 'stud1', name: 'Dina', email: 'd@x' } }],
      })
      .mockResolvedValueOnce({ ...listedThread, participants: [], entries: [] });
    p.messageEntry.create.mockResolvedValue({});
    const res = await request(app).post('/api/messages/m1/reply').set(...bearer(admin)).send({ reply: 'here you go' });
    expect(res.status).toBe(200);
    expect(p.messageEntry.create).toHaveBeenCalled();
  });

  it('GET /api/messages/unread-count sums unread entries from students', async () => {
    p.messageEntry.count.mockResolvedValueOnce(5);
    const res = await request(app).get('/api/messages/unread-count').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.count).toBe(5);
  });
});

describe('client-feedback routes', () => {
  it('PATCH /api/lessons/:id/files/:fileId/hidden hides a lesson file for an admin', async () => {
    (lessonsService.setLessonFileHidden as any).mockResolvedValue({ id: 'f1', hidden: true });
    const res = await request(app).patch('/api/lessons/l1/files/f1/hidden').set(...bearer(admin)).send({ hidden: true });
    expect(res.status).toBe(200);
    expect(lessonsService.setLessonFileHidden).toHaveBeenCalledWith('l1', 'f1', true, 'admin1');
  });

  it('PATCH /api/courses/:id/files/:fileId/hidden is admin-only', async () => {
    const res = await request(app).patch('/api/courses/c1/files/f1/hidden').set(...bearer(student)).send({ hidden: true });
    expect(res.status).toBe(403);
    expect(coursesService.setCourseFileHidden).not.toHaveBeenCalled();
  });

  it('POST /api/lessons/:id/copy copies to the target course', async () => {
    (lessonsService.copyLesson as any).mockResolvedValue({ lesson: { id: 'l9' }, clearedDeadlines: 1 });
    const res = await request(app).post('/api/lessons/l1/copy').set(...bearer(admin)).send({ targetCourseId: 'c2' });
    expect(res.status).toBe(201);
    expect(res.body.data.lesson).toMatchObject({ id: 'l9' });
    expect(res.body.data.clearedDeadlines).toBe(1);
    expect(lessonsService.copyLesson).toHaveBeenCalledWith('l1', 'c2');
  });

  it('POST /api/lessons/:id/copy is admin-only', async () => {
    const res = await request(app).post('/api/lessons/l1/copy').set(...bearer(student));
    expect(res.status).toBe(403);
  });

  it('course access: list, grant, revoke', async () => {
    (coursesService.getCourseAccess as any).mockResolvedValue([{ id: 's1' }]);
    const list = await request(app).get('/api/courses/c1/access').set(...bearer(admin));
    expect(list.body.data.students).toEqual([{ id: 's1' }]);

    const grant = await request(app).post('/api/courses/c1/access').set(...bearer(admin)).send({ studentId: 's1' });
    expect(grant.status).toBe(201);
    expect(coursesService.grantCourseAccess).toHaveBeenCalledWith('c1', 's1');

    const revoke = await request(app).delete('/api/courses/c1/access/s1').set(...bearer(admin));
    expect(revoke.status).toBe(200);
    expect(coursesService.revokeCourseAccess).toHaveBeenCalledWith('c1', 's1');
  });

  it('course access bulk: by group or by emails, admin-only', async () => {
    (coursesService.grantCourseAccessByGroup as any).mockResolvedValue({ granted: 3 });
    (coursesService.grantCourseAccessByEmails as any).mockResolvedValue({ granted: 1, notFound: ['x@x.com'] });

    const byGroup = await request(app).post('/api/courses/c1/access/bulk').set(...bearer(admin)).send({ groupId: 'g1' });
    expect(byGroup.status).toBe(201);
    expect(byGroup.body.data).toEqual({ granted: 3 });
    expect(coursesService.grantCourseAccessByGroup).toHaveBeenCalledWith('c1', 'g1');

    const byEmails = await request(app).post('/api/courses/c1/access/bulk').set(...bearer(admin)).send({ emails: ['x@x.com'] });
    expect(byEmails.body.data).toEqual({ granted: 1, notFound: ['x@x.com'] });
    expect(coursesService.grantCourseAccessByEmails).toHaveBeenCalledWith('c1', ['x@x.com']);

    const forbidden = await request(app).post('/api/courses/c1/access/bulk').set(...bearer(student)).send({ groupId: 'g1' });
    expect(forbidden.status).toBe(403);
  });

  it('POST /api/students creates a student without a group', async () => {
    (groupsService.createStudentAccount as any).mockResolvedValue({ id: 's7', name: 'A', email: 'a@x.com', githubUsername: null, password: 'h' });
    const res = await request(app).post('/api/students').set(...bearer(admin)).send({ name: 'A', email: 'a@x.com' });
    expect(res.status).toBe(201);
    expect(res.body.data.student).toEqual({ id: 's7', name: 'A', email: 'a@x.com', githubUsername: null });
  });

  it('POST /api/students is admin-only', async () => {
    const res = await request(app).post('/api/students').set(...bearer(student)).send({ name: 'A', email: 'a@x.com' });
    expect(res.status).toBe(403);
    expect(groupsService.createStudentAccount).not.toHaveBeenCalled();
  });

  it('PUT /api/students/:id edits a student from the students page', async () => {
    (groupsService.updateStudentAccount as any).mockResolvedValue({ id: 's1', name: 'B', email: 'b@x.com', githubUsername: null });
    const res = await request(app).put('/api/students/s1').set(...bearer(admin))
      .send({ name: 'B', email: 'b@x.com', githubUsername: '', role: 'ADMIN' });
    expect(res.status).toBe(200);
    expect(res.body.data.student).toEqual({ id: 's1', name: 'B', email: 'b@x.com', githubUsername: null });
    // Only the editable fields reach the service — never e.g. a role.
    expect(groupsService.updateStudentAccount).toHaveBeenCalledWith('s1', { name: 'B', email: 'b@x.com', githubUsername: '' });
  });

  it('DELETE /api/students/:id removes the account', async () => {
    (groupsService.deleteStudentAccount as any).mockResolvedValue(undefined);
    const res = await request(app).delete('/api/students/s1').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(groupsService.deleteStudentAccount).toHaveBeenCalledWith('s1');
  });

  it('POST /api/students/:id/reset-password resets one student, for the teacher only', async () => {
    (groupsService.resetStudentPasswordById as any).mockResolvedValue(undefined);
    expect((await request(app).post('/api/students/s1/reset-password').set(...bearer(student))).status).toBe(403);
    expect(groupsService.resetStudentPasswordById).not.toHaveBeenCalled();
    const res = await request(app).post('/api/students/s1/reset-password').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(groupsService.resetStudentPasswordById).toHaveBeenCalledWith('s1');
  });

  it('editing or deleting a student account is admin-only', async () => {
    expect((await request(app).put('/api/students/s1').set(...bearer(student)).send({ name: 'X' })).status).toBe(403);
    expect((await request(app).delete('/api/students/s1').set(...bearer(student))).status).toBe(403);
    expect(groupsService.updateStudentAccount).not.toHaveBeenCalled();
    expect(groupsService.deleteStudentAccount).not.toHaveBeenCalled();
  });

  it('GET /api/students/overview and /:id/profile serve the students page', async () => {
    (studentsService.getStudentsOverview as any).mockResolvedValue([{ id: 's1' }]);
    (studentsService.getStudentProfile as any).mockResolvedValue({ student: { id: 's1' }, work: [] });
    const list = await request(app).get('/api/students/overview').set(...bearer(admin));
    expect(list.body.data.students).toEqual([{ id: 's1' }]);
    const one = await request(app).get('/api/students/s1/profile').set(...bearer(admin));
    expect(one.body.data.student).toEqual({ id: 's1' });
    expect(studentsService.getStudentProfile).toHaveBeenCalledWith('s1');
  });

  it('the students page endpoints are admin-only', async () => {
    expect((await request(app).get('/api/students/overview').set(...bearer(student))).status).toBe(403);
    expect((await request(app).get('/api/students/s1/profile').set(...bearer(student))).status).toBe(403);
    expect(studentsService.getStudentProfile).not.toHaveBeenCalled();
  });

  it('GET /api/submissions/import-template downloads the sheet, admin-only', async () => {
    const res = await request(app).get('/api/submissions/import-template').set(...bearer(admin));
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('submissions-import-template.xlsx');
    expect((await request(app).get('/api/submissions/import-template').set(...bearer(student))).status).toBe(403);
  });

  it("one assignment's submissions import is admin-only", async () => {
    expect((await request(app).get('/api/assignments/a1/submissions/import-template').set(...bearer(student))).status).toBe(403);
    const res = await request(app).post('/api/assignments/a1/submissions/import').set(...bearer(student))
      .attach('file', Buffer.from('xlsx'), 'sheet.xlsx');
    expect(res.status).toBe(403);
  });

  it("refuses one assignment's submissions import without a file", async () => {
    const res = await request(app).post('/api/assignments/a1/submissions/import').set(...bearer(admin));
    expect(res.status).toBe(400);
  });
});
