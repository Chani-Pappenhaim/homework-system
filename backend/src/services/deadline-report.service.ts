import { prisma } from '../config/prisma';
import { MANDATORY_ASSIGNMENT } from '../utils/assignment-view';
import { israelDayStart } from '../utils/quiet-hours';

/**
 * Assignments whose deadline fell on an Israel calendar day before today and
 * within the last `lookbackMs`, with what is needed to report on them. The
 * report is therefore due from the day after the deadline's date. A hidden or
 * optional one has no one missing, so it gets no report.
 */
export async function findRecentlyDueAssignments(now: Date, lookbackMs: number) {
  return prisma.assignment.findMany({
    where: { ...MANDATORY_ASSIGNMENT, deadline: { lt: israelDayStart(now), gt: new Date(now.getTime() - lookbackMs) } },
    include: {
      lesson: { include: { course: true } },
      submissions: { select: { studentId: true, submittedAt: true, isLate: true } },
    },
  });
}

export type DueAssignment = Awaited<ReturnType<typeof findRecentlyDueAssignments>>[number];

/** One row per student of the course's group: submitted, late or missing. */
export async function buildDeadlineReportRows(assignment: DueAssignment) {
  const groupStudents = await prisma.studentGroup.findMany({
    where: { groupId: assignment.lesson.course.groupId },
    include: { student: { select: { id: true, name: true } } },
  });

  return groupStudents.map(({ student }) => {
    const submission = assignment.submissions.find((s) => s.studentId === student.id);
    if (!submission) {
      return { name: student.name, status: 'missing' as const };
    }
    return {
      name: student.name,
      status: submission.isLate ? ('late' as const) : ('submitted' as const),
      submittedAt: submission.submittedAt,
    };
  });
}
