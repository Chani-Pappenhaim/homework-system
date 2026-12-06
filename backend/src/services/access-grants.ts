import { prisma } from '../config/prisma';

/** Ids of every student in a group. */
export async function studentIdsOfGroup(groupId: string): Promise<string[]> {
  const members = await prisma.studentGroup.findMany({ where: { groupId }, select: { studentId: true } });
  return members.map((m) => m.studentId);
}

/**
 * Resolves a list of emails (e.g. read from a file) to student ids. Emails are
 * matched case-insensitively; those with no student account are reported back
 * rather than silently dropped.
 */
export async function resolveStudentsByEmails(emails: string[]): Promise<{ studentIds: string[]; notFound: string[] }> {
  const normalized = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const users = await prisma.user.findMany({
    where: { email: { in: normalized }, role: 'STUDENT' },
    select: { id: true, email: true },
  });
  const foundEmails = new Set(users.map((u) => u.email));
  return {
    studentIds: users.map((u) => u.id),
    notFound: normalized.filter((e) => !foundEmails.has(e)),
  };
}
