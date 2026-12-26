import { groupDisplayName, groupNameSelect } from '../utils/group-name';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { getMyAttendance } from './student-attendance.service';
import { attendanceRate } from './attendance-common';
import { VISIBLE_ASSIGNMENT } from '../utils/assignment-view';

export async function findStudentByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email, role: 'STUDENT' },
    select: { id: true, name: true, email: true },
  });
}

/**
 * A cross-group student directory — used for the "exceptional lesson access"
 * autocomplete, so a teacher can find a student by name or email in a single
 * query instead of an exact-match lookup.
 */
export async function searchStudents(query?: string) {
  // Every word must appear in the name or the email, in any order, so a
  // surname-first query or one with extra spaces still finds the student.
  const words = query?.trim().split(/\s+/).filter(Boolean) ?? [];
  const students = await prisma.user.findMany({
    where: {
      role: 'STUDENT',
      ...(words.length ? {
        AND: words.map((w) => ({
          OR: [
            { name: { contains: w, mode: 'insensitive' as const } },
            { email: { contains: w, mode: 'insensitive' as const } },
          ],
        })),
      } : {}),
    },
    select: {
      id: true,
      name: true,
      email: true,
      studentGroups: { select: { group: { select: groupNameSelect } } },
    },
    orderBy: { name: 'asc' },
    take: 50,
  });
  return students.map((s) => ({
    id: s.id,
    name: s.name,
    email: s.email,
    groupNames: s.studentGroups.map((sg) => groupDisplayName(sg.group)),
  }));
}

type Reach = { groupIds: Set<string>; courseIds: Set<string>; lessonIds: Set<string> };

/** The student's own reach (see getMySubmissions) never includes a hidden lesson or course. */
const visibleLesson = { hidden: false, course: { hidden: false } };

/** Assignments indexed by the group, course or lesson they hang under, so a student's reach is a few lookups. */
function groupAssignmentsBy<T extends { id: string }>(items: T[], key: (item: T) => string) {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const list = index.get(key(item));
    if (list) list.push(item);
    else index.set(key(item), [item]);
  }
  return index;
}

function average(values: number[]): number | null {
  return values.length ? Math.round(values.reduce((s, v) => s + v, 0) / values.length) : null;
}

/**
 * Every student with a one-line summary, for the teacher's students page.
 * Built from a handful of bulk queries rather than a query per student.
 */
export async function getStudentsOverview() {
  const [students, assignments, submissions, records, unread] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'STUDENT' },
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, email: true, githubUsername: true,
        studentGroups: { select: { groupId: true, group: { select: groupNameSelect } } },
        courseAccess: { select: { courseId: true } },
        lessonAccess: { select: { lessonId: true } },
      },
    }),
    prisma.assignment.findMany({
      where: { ...VISIBLE_ASSIGNMENT, lesson: visibleLesson },
      select: { id: true, deadline: true, optional: true, lessonId: true, lesson: { select: { courseId: true, course: { select: { groupId: true } } } } },
    }),
    prisma.submission.findMany({
      select: { studentId: true, assignmentId: true, isLate: true, grade: { select: { contentScore: true } } },
    }),
    prisma.attendanceRecord.findMany({ select: { studentId: true, status: true } }),
    prisma.messageEntry.findMany({
      where: { authorId: { not: null }, readByTeacher: false },
      select: { authorId: true },
    }),
  ]);

  const assignmentsBy = {
    group: groupAssignmentsBy(assignments, (a) => a.lesson.course.groupId),
    course: groupAssignmentsBy(assignments, (a) => a.lesson.courseId),
    lesson: groupAssignmentsBy(assignments, (a) => a.lessonId),
  };
  const subsByStudent = new Map<string, typeof submissions>();
  for (const s of submissions) {
    const list = subsByStudent.get(s.studentId);
    if (list) list.push(s);
    else subsByStudent.set(s.studentId, [s]);
  }
  const unreadByStudent = new Map<string, number>();
  for (const e of unread) unreadByStudent.set(e.authorId!, (unreadByStudent.get(e.authorId!) ?? 0) + 1);
  const attendanceByStudent = new Map<string, { present: number; absent: number; partial: number }>();
  for (const r of records) {
    const a = attendanceByStudent.get(r.studentId) ?? { present: 0, absent: 0, partial: 0 };
    if (r.status === 'PRESENT') a.present++;
    else if (r.status === 'ABSENT') a.absent++;
    else a.partial++;
    attendanceByStudent.set(r.studentId, a);
  }

  const now = new Date();
  return students.map((st) => {
    const reach: Reach = {
      groupIds: new Set(st.studentGroups.map((sg) => sg.groupId)),
      courseIds: new Set(st.courseAccess.map((c) => c.courseId)),
      lessonIds: new Set(st.lessonAccess.map((l) => l.lessonId)),
    };
    const reached = new Map<string, (typeof assignments)[number]>();
    for (const [ids, index] of [[reach.groupIds, assignmentsBy.group], [reach.courseIds, assignmentsBy.course], [reach.lessonIds, assignmentsBy.lesson]] as const) {
      for (const id of ids) for (const a of index.get(id) ?? []) reached.set(a.id, a);
    }
    const subs = (subsByStudent.get(st.id) ?? []).filter((s) => reached.has(s.assignmentId));
    const submittedIds = new Set(subs.map((s) => s.assignmentId));
    // An optional assignment counts only once she chose to hand it in, and never as late.
    const assigned = [...reached.values()].filter((a) => !a.optional || submittedIds.has(a.id));
    const att = attendanceByStudent.get(st.id) ?? { present: 0, absent: 0, partial: 0 };
    return {
      id: st.id,
      name: st.name,
      email: st.email,
      githubUsername: st.githubUsername,
      groupNames: st.studentGroups.map((sg) => groupDisplayName(sg.group)),
      assignments: {
        total: assigned.length,
        submitted: subs.length,
        late: subs.filter((s) => s.isLate && !reached.get(s.assignmentId)?.optional).length,
        missing: assigned.filter((a) => !submittedIds.has(a.id) && a.deadline && a.deadline < now).length,
      },
      averageContentScore: average(subs.flatMap((s) => (s.grade?.contentScore != null ? [s.grade.contentScore] : []))),
      attendance: { ...att, rate: attendanceRate(att.present, att.absent, att.partial) },
      unreadMessages: unreadByStudent.get(st.id) ?? 0,
    };
  });
}

/** One student's full picture for the teacher: work, attendance, quizzes and messages. */
export async function getStudentProfile(studentId: string) {
  const student = await prisma.user.findFirst({
    where: { id: studentId, role: 'STUDENT' },
    select: {
      id: true, name: true, email: true, githubUsername: true, createdAt: true, emailVerifiedAt: true,
      studentGroups: { select: { groupId: true, group: { select: groupNameSelect } } },
      courseAccess: { select: { courseId: true, course: { select: { name: true } } } },
      lessonAccess: { select: { lessonId: true, lesson: { select: { topic: true } } } },
    },
  });
  if (!student) throw new AppError('Student not found', 'התלמידה לא נמצאה', 404);

  const groupIds = student.studentGroups.map((sg) => sg.groupId);
  const courseIds = student.courseAccess.map((c) => c.courseId);
  const lessonIds = student.lessonAccess.map((l) => l.lessonId);

  const [assignments, attendance, notes, attempts, threads] = await Promise.all([
    prisma.assignment.findMany({
      where: {
        lesson: {
          ...visibleLesson,
          OR: [{ course: { groupId: { in: groupIds } } }, { courseId: { in: courseIds } }, { id: { in: lessonIds } }],
        },
      },
      orderBy: [{ deadline: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true, title: true, deadline: true, hidden: true, optional: true,
        lesson: { select: { id: true, topic: true, course: { select: { id: true, name: true } } } },
        submissions: {
          where: { studentId },
          select: {
            id: true, submittedAt: true, isLate: true, githubUrl: true, fileName: true, aiStatus: true,
            grade: { select: { submissionScore: true, contentScore: true, contentApproved: true } },
          },
        },
      },
    }),
    getMyAttendance(studentId),
    prisma.attendanceRecord.findMany({ where: { studentId, note: { not: null } }, select: { sessionId: true, note: true } }),
    prisma.quizAttempt.findMany({
      where: { studentId },
      orderBy: { takenAt: 'asc' },
      select: {
        quizId: true, score: true, takenAt: true, isOfficial: true,
        quiz: { select: { lesson: { select: { id: true, topic: true, course: { select: { id: true, name: true } } } } } },
      },
    }),
    prisma.messageThread.findMany({
      where: { participants: { some: { studentId } } },
      select: {
        id: true, createdAt: true, assignmentId: true, subject: true,
        // Entries she can see: the shared ones and those private to her.
        entries: {
          where: { OR: [{ privateToStudentId: null }, { privateToStudentId: studentId }] },
          orderBy: { createdAt: 'desc' },
          select: { authorId: true, content: true, readByTeacher: true, createdAt: true },
        },
      },
    }),
  ]);

  const now = new Date();
  const noteBySession = new Map(notes.map((n) => [n.sessionId, n.note]));

  type QuizSummary = {
    quizId: string; lessonId: string; courseId: string; lessonTopic: string; courseName: string;
    officialScore: number | null; takenAt: Date; attempts: number; bestScore: number;
  };
  const quizzes = new Map<string, QuizSummary>();
  for (const a of attempts) {
    const q = quizzes.get(a.quizId);
    if (!q) {
      quizzes.set(a.quizId, {
        quizId: a.quizId, lessonId: a.quiz.lesson.id, courseId: a.quiz.lesson.course.id,
        lessonTopic: a.quiz.lesson.topic, courseName: a.quiz.lesson.course.name,
        officialScore: a.isOfficial ? a.score : null, takenAt: a.takenAt, attempts: 1, bestScore: a.score,
      });
    } else {
      q.attempts++;
      q.bestScore = Math.max(q.bestScore, a.score);
      if (a.isOfficial && q.officialScore === null) q.officialScore = a.score;
    }
  }

  const titles = new Map(assignments.map((a) => [a.id, a.title]));
  const messages = threads
    .map((t) => {
      const last = t.entries[0];
      return {
        id: t.id,
        subject: t.subject,
        assignmentTitle: t.assignmentId ? titles.get(t.assignmentId) ?? null : null,
        lastAt: last?.createdAt ?? t.createdAt,
        lastFromTeacher: last ? last.authorId === null : true,
        preview: last ? last.content.slice(0, 120) : '',
        unread: t.entries.filter((e) => e.authorId === studentId && !e.readByTeacher).length,
        entries: t.entries.length,
      };
    })
    .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());

  // The courses her work and attendance come from, for filtering a report to hers.
  const studentCourses = new Map<string, { id: string; name: string }>();
  for (const a of assignments) studentCourses.set(a.lesson.course.id, { id: a.lesson.course.id, name: a.lesson.course.name });
  for (const c of attendance) studentCourses.set(c.courseId, { id: c.courseId, name: c.courseName });
  for (const q of quizzes.values()) studentCourses.set(q.courseId, { id: q.courseId, name: q.courseName });

  const work = assignments.map((a) => {
    const sub = a.submissions[0];
    return {
      assignmentId: a.id,
      title: a.title,
      lessonId: a.lesson.id,
      lessonTopic: a.lesson.topic,
      courseId: a.lesson.course.id,
      courseName: a.lesson.course.name,
      deadline: a.deadline,
      hidden: a.hidden,
      optional: a.optional,
      // Nothing is overdue that she cannot see or does not have to hand in.
      overdue: !sub && !a.hidden && !a.optional && !!a.deadline && a.deadline < now,
      submission: sub
        ? {
            id: sub.id, submittedAt: sub.submittedAt, isLate: sub.isLate, githubUrl: sub.githubUrl, fileName: sub.fileName,
            aiStatus: sub.aiStatus,
            submissionScore: sub.grade?.submissionScore ?? null,
            contentScore: sub.grade?.contentScore ?? null,
            contentApproved: sub.grade?.contentApproved ?? false,
          }
        : null,
    };
  });

  return {
    student: {
      id: student.id, name: student.name, email: student.email, githubUsername: student.githubUsername,
      createdAt: student.createdAt, emailVerified: !!student.emailVerifiedAt,
      groupNames: student.studentGroups.map((sg) => groupDisplayName(sg.group)),
      groups: student.studentGroups.map((sg) => ({ id: sg.groupId, name: groupDisplayName(sg.group) })),
      courses: [...studentCourses.values()],
      extraCourses: student.courseAccess.map((c) => ({ id: c.courseId, name: c.course.name })),
      extraLessons: student.lessonAccess.map((l) => ({ id: l.lessonId, name: l.lesson.topic })),
    },
    work,
    attendance: attendance.map((c) => ({
      courseId: c.courseId,
      courseName: c.courseName,
      summary: { ...c.summary, rate: attendanceRate(c.summary.present, c.summary.absent, c.summary.partial) },
      sessions: c.sessions.map((s) => ({ id: s.id, date: s.date, title: s.title, status: s.status, note: noteBySession.get(s.id) ?? null })),
    })),
    quizzes: [...quizzes.values()],
    messages,
  };
}
