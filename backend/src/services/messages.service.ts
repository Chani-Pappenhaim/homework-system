import type { Prisma, ThreadAudience } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { groupNameSelect } from '../utils/group-name';
import { isAllowedReaction } from '../utils/message-reactions';
import { notifyNewEntry } from './message-notifications';
import { getQuietHours } from './settings.service';
import { releaseTime } from '../utils/quiet-hours';
import { aggregateReactions, toThreadDetail, toThreadSummary, type EntryRow } from './message-view';
import {
  assertCanStartThread,
  canAccessThread,
  canSeeEntry,
  canUnsendEntry,
  othersEntriesWhere,
  resolveEntryPrivacy,
  studentRemoval,
  visibleEntriesWhere,
  type ReplyScope,
  type Viewer,
} from './messaging-policy';

export const MAX_MESSAGE_LENGTH = 5000;
export const MAX_SUBJECT_LENGTH = 120;

// Shared by every entry point that writes a message, so a huge paste can't bloat the inbox or its email.
function messageText(content: unknown): string {
  const trimmed = typeof content === 'string' ? content.trim() : '';
  if (!trimmed) throw new AppError('Message content is required', 'תוכן ההודעה נדרש', 400);
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new AppError('Message too long', `ההודעה ארוכה מדי (עד ${MAX_MESSAGE_LENGTH} תווים)`, 400);
  }
  return trimmed;
}

/** The optional subject of a thread: trimmed, and null when left empty. */
export function threadSubject(subject: unknown): string | null {
  if (subject === undefined || subject === null) return null;
  if (typeof subject !== 'string') throw new AppError('Invalid subject', 'הנושא אינו תקין', 400);
  const trimmed = subject.trim();
  if (trimmed.length > MAX_SUBJECT_LENGTH) {
    throw new AppError('Subject too long', `הנושא ארוך מדי (עד ${MAX_SUBJECT_LENGTH} תווים)`, 400);
  }
  return trimmed || null;
}

const personSelect = { id: true, name: true, email: true } as const;
const authorSelect = { select: { id: true, name: true, avatarUrl: true } } as const;
const reactionsInclude = { include: { reactor: { select: { id: true, name: true, role: true } } } } as const;
const teacherViewer = (userId: string): Viewer => ({ role: 'TEACHER', userId });
const studentViewer = (userId: string): Viewer => ({ role: 'STUDENT', userId });

/**
 * When an entry counts as sent: now, except that the teacher's messages written
 * during quiet hours are stamped with the moment the email goes out, so the
 * inbox, the thread and the email all show one time.
 */
async function sentAt(authorId: string | null): Promise<Date> {
  const now = new Date();
  return authorId === null ? releaseTime(now, await getQuietHours()) : now;
}

function notFound(): AppError {
  return new AppError('Message not found', 'ההודעה לא נמצאה', 404);
}

// ---------------------------------------------------------------------------
// Starting threads
// ---------------------------------------------------------------------------

export interface NewThread {
  audience: ThreadAudience;
  participantIds: string[];
  content: unknown;
  subject?: unknown;
  groupId?: string | null;
  assignmentId?: unknown;
}

/** Opens a thread with its first entry; every new conversation goes through here so the policy decides who may open which kind. */
export async function startThread(viewer: Viewer, input: NewThread) {
  assertCanStartThread(viewer, input.audience);
  const content = messageText(input.content);
  const subject = threadSubject(input.subject);
  if (input.participantIds.length === 0) throw new AppError('No participants', 'אין נמענות להודעה', 400);
  if (input.audience === 'DIRECT' && input.participantIds.length !== 1) {
    throw new AppError('A direct thread has one student', 'שיחה ישירה היא עם תלמידה אחת', 400);
  }

  const authorId = viewer.role === 'STUDENT' ? viewer.userId : null;
  const createdAt = await sentAt(authorId);
  const thread = await prisma.messageThread.create({
    data: {
      createdAt,
      audience: input.audience,
      subject,
      groupId: input.groupId ?? null,
      assignmentId: typeof input.assignmentId === 'string' && input.assignmentId ? input.assignmentId : null,
      participants: { create: input.participantIds.map((studentId) => ({ studentId })) },
      entries: { create: { authorId, content, createdAt, readByTeacher: authorId === null } },
    },
    include: { participants: { include: { student: { select: personSelect } } } },
  });

  await notifyNewEntry({
    threadId: thread.id,
    participants: thread.participants.map((p) => p.student),
    entry: { authorId, privateToStudentId: null, content },
    opening: null,
  });
  return thread;
}

/** A student writes to the teacher, optionally as a late-submission request. */
export function sendMessage(studentId: string, content: string, options: { assignmentId?: string; subject?: unknown } = {}) {
  return startThread(studentViewer(studentId), {
    audience: 'DIRECT', participantIds: [studentId], content, ...options,
  });
}

/** Lets the teacher start a new conversation with a student, instead of only ever replying to one the student started. */
export function sendTeacherMessage(
  teacherId: string,
  studentId: string,
  content: string,
  options: { assignmentId?: string; subject?: unknown } = {},
) {
  return startThread(teacherViewer(teacherId), {
    audience: 'DIRECT', participantIds: [studentId], content, ...options,
  });
}

/** One message to every student of a group: a single shared thread, or private copies where each student sees only her own exchange. */
export async function sendGroupMessage(
  teacherId: string,
  groupId: string,
  content: unknown,
  options: { audience: 'GROUP_VISIBLE' | 'GROUP_BCC'; subject?: unknown },
) {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: { students: { select: { studentId: true } } },
  });
  if (!group) throw new AppError('Group not found', 'הקבוצה לא נמצאה', 404);
  if (group.students.length === 0) throw new AppError('Group has no students', 'אין תלמידות בקבוצה הזו', 400);
  const thread = await startThread(teacherViewer(teacherId), {
    audience: options.audience,
    participantIds: group.students.map((s) => s.studentId),
    groupId,
    content,
    subject: options.subject,
  });
  return { id: thread.id, sent: group.students.length };
}

// ---------------------------------------------------------------------------
// Reading threads
// ---------------------------------------------------------------------------

/** When the thread last had a message: its newest entry, or its creation. */
function lastActivity(m: { createdAt: Date; lastEntry: { createdAt: Date } | null }): number {
  return (m.lastEntry?.createdAt ?? m.createdAt).getTime();
}

/** Orders threads with unread ones first, each group by newest activity first. */
function unreadThenLatest<T extends { createdAt: Date; lastEntry: { createdAt: Date } | null; unread: boolean }>(threads: T[]): T[] {
  return [...threads].sort((a, b) => Number(b.unread) - Number(a.unread) || lastActivity(b) - lastActivity(a));
}

/** Entry count and newest entry date per thread, for the entries matching `where`, in one grouped query. */
async function entryStatsByThread(threadIds: string[], ...where: Prisma.MessageEntryWhereInput[]) {
  const rows = await prisma.messageEntry.groupBy({
    by: ['threadId'],
    where: { AND: [{ threadId: { in: threadIds } }, ...where] },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  return new Map(rows.map((r) => [r.threadId, { count: r._count._all, latest: r._max.createdAt }]));
}

/** Per-thread count of unseen reactions others put on entries written by `authorId` (null = the teacher). */
async function unseenReactionCounts(threadIds: string[], authorId: string | null) {
  const rows = await prisma.entryReaction.findMany({
    where: { seenByAuthor: false, entry: { threadId: { in: threadIds }, authorId } },
    select: { entry: { select: { threadId: true } } },
  });
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.entry.threadId, (counts.get(r.entry.threadId) ?? 0) + 1);
  return counts;
}

const summaryInclude = (viewer: Viewer) => ({
  group: { select: groupNameSelect },
  _count: { select: { participants: true } },
  entries: { where: visibleEntriesWhere(viewer), orderBy: { createdAt: 'desc' as const }, take: 1, include: { author: authorSelect } },
});

export const MAX_SEARCH_LENGTH = 100;

/** Threads matching a search text: in a message, the subject, a student's name or email, or the group's name. */
export function threadSearchWhere(search: unknown): Prisma.MessageThreadWhereInput {
  const text = typeof search === 'string' ? search.trim().slice(0, MAX_SEARCH_LENGTH) : '';
  if (!text) return {};
  const contains = { contains: text, mode: 'insensitive' as const };
  return {
    OR: [
      { subject: contains },
      { entries: { some: { content: contains } } },
      { group: { is: { OR: [{ name: contains }, { seminar: contains }] } } },
      { participants: { some: { student: { OR: [{ name: contains }, { email: contains }] } } } },
    ],
  };
}

/** The teacher's inbox: one row per thread, however many students it went to; `search` narrows it down. */
export async function getAllMessages(teacherId = '', search?: unknown) {
  const viewer = teacherViewer(teacherId);
  const threads = await prisma.messageThread.findMany({
    where: threadSearchWhere(search),
    orderBy: { createdAt: 'desc' },
    include: {
      ...summaryInclude(viewer),
      participants: { take: 1, include: { student: { select: personSelect } } },
    },
  });
  const ids = threads.map((t) => t.id);
  const [totals, unread, reactionsUnread] = await Promise.all([
    entryStatsByThread(ids),
    entryStatsByThread(ids, { authorId: { not: null }, readByTeacher: false }),
    unseenReactionCounts(ids, null),
  ]);
  return unreadThenLatest(threads.map((t) => toThreadSummary(
    viewer, t, t.participants, t._count.participants, t.entries[0],
    { total: totals.get(t.id)?.count ?? 0, unreadCount: (unread.get(t.id)?.count ?? 0) + (reactionsUnread.get(t.id) ?? 0) },
  )));
}

/** A student's inbox: the threads she takes part in, minus those she removed and nothing newer arrived in. */
export async function getMyMessages(studentId: string) {
  const viewer = studentViewer(studentId);
  const threads = await prisma.messageThread.findMany({
    where: { participants: { some: { studentId } } },
    orderBy: { createdAt: 'desc' },
    include: { ...summaryInclude(viewer), participants: { where: { studentId } } },
  });
  const shown = threads.filter((t) => {
    if (t.entries.length === 0) return false; // everything in it is still held for quiet hours
    const hiddenAt = t.participants[0]?.hiddenAt;
    const newest = t.entries[0]?.createdAt;
    return !hiddenAt || (newest !== undefined && newest > hiddenAt);
  });
  const ids = shown.map((t) => t.id);
  const visible = visibleEntriesWhere(viewer);
  const [totals, fromOthers, reactionsUnread] = await Promise.all([
    entryStatsByThread(ids, visible),
    entryStatsByThread(ids, visible, othersEntriesWhere(viewer)),
    unseenReactionCounts(ids, studentId),
  ]);
  return unreadThenLatest(shown.map((t) => {
    const readAt = t.participants[0]?.lastReadAt ?? null;
    const latestOther = fromOthers.get(t.id)?.latest ?? null;
    const unread = (latestOther !== null && (readAt === null || latestOther > readAt)) || (reactionsUnread.get(t.id) ?? 0) > 0;
    return toThreadSummary(
      viewer, t, t.participants, t._count.participants, t.entries[0],
      { total: totals.get(t.id)?.count ?? 0, unreadCount: unread ? 1 : 0 },
    );
  }));
}

/** One thread with all its entries, as far as this viewer may see it. */
export async function getThread(viewer: Viewer, threadId: string) {
  const thread = await prisma.messageThread.findUnique({
    where: { id: threadId },
    include: {
      group: { select: groupNameSelect },
      participants: { include: { student: { select: personSelect } } },
      entries: {
        where: visibleEntriesWhere(viewer),
        orderBy: { createdAt: 'asc' },
        include: { author: authorSelect, reactions: reactionsInclude },
      },
    },
  });
  if (!thread || !canAccessThread(viewer, { participantIds: thread.participants.map((p) => p.studentId) })) {
    throw notFound();
  }
  if (viewer.role === 'STUDENT' && thread.entries.length === 0) throw notFound();
  const detail = toThreadDetail(viewer, thread, thread.participants, thread.entries as EntryRow[]);
  return viewer.role === 'TEACHER'
    ? { ...detail, assignment: await lateRequestTarget(thread.assignmentId, thread.participants.map((p) => p.studentId)) }
    : detail;
}

/**
 * What a late-submission request is about, so the teacher can jump straight to
 * it: the assignment, and the student's submission when she has already made one.
 */
async function lateRequestTarget(assignmentId: string | null, studentIds: string[]) {
  if (!assignmentId || studentIds.length !== 1) return null;
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, title: true, lessonId: true },
  });
  if (!assignment) return null;
  const submission = await prisma.submission.findUnique({
    where: { assignmentId_studentId: { assignmentId, studentId: studentIds[0] } },
    select: { id: true },
  });
  return { ...assignment, submissionId: submission?.id ?? null };
}

// ---------------------------------------------------------------------------
// Replying
// ---------------------------------------------------------------------------

/** A thread loaded with what is needed to add an entry to it. */
async function loadForReply(threadId: string) {
  const thread = await prisma.messageThread.findUnique({
    where: { id: threadId },
    include: {
      participants: { include: { student: { select: personSelect } } },
      // The opening public message, which reply emails quote.
      entries: { where: { privateToStudentId: null }, orderBy: { createdAt: 'asc' }, take: 1, select: { content: true } },
    },
  });
  if (!thread) throw notFound();
  return thread;
}

async function addEntry(viewer: Viewer, threadId: string, content: unknown, scope: ReplyScope) {
  const thread = await loadForReply(threadId);
  const participantIds = thread.participants.map((p) => p.studentId);
  if (!canAccessThread(viewer, { participantIds })) throw notFound();

  const text = messageText(content);
  const privateToStudentId = resolveEntryPrivacy(viewer, { audience: thread.audience, participantIds }, scope);
  const authorId = viewer.role === 'STUDENT' ? viewer.userId : null;
  await prisma.messageEntry.create({
    data: { threadId, authorId, privateToStudentId, content: text, createdAt: await sentAt(authorId), readByTeacher: authorId === null },
  });

  await notifyNewEntry({
    threadId,
    participants: thread.participants.map((p) => p.student),
    entry: { authorId, privateToStudentId, content: text },
    opening: thread.entries[0]?.content ?? '',
  });
  return getThread(viewer, threadId);
}

// The teacher adds an entry to a thread; a thread never locks.
export function replyMessage(teacherId: string, threadId: string, content: string, scope: ReplyScope = { to: 'ALL' }) {
  return addEntry(teacherViewer(teacherId), threadId, content, scope);
}

// The student adds an entry to a thread she takes part in, whoever started it.
export function studentReplyMessage(
  threadId: string,
  studentId: string,
  content: string,
  scope: ReplyScope = { to: 'ALL' },
) {
  return addEntry(studentViewer(studentId), threadId, content, scope);
}

// ---------------------------------------------------------------------------
// Read state
// ---------------------------------------------------------------------------

// Restricted to entries students wrote: the teacher only "reads" content students wrote.
export async function markRead(threadId: string) {
  await prisma.messageEntry.updateMany({
    where: { threadId, authorId: { not: null } },
    data: { readByTeacher: true },
  });
  await prisma.entryReaction.updateMany({
    where: { seenByAuthor: false, entry: { threadId, authorId: null } },
    data: { seenByAuthor: true },
  });
}

/** Sets the teacher's read state back so the newest student entry is unread again. */
export async function markUnread(threadId: string) {
  const newest = await prisma.messageEntry.findFirst({
    where: { threadId, authorId: { not: null } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (newest) await prisma.messageEntry.update({ where: { id: newest.id }, data: { readByTeacher: false } });
}

// The teacher's inbox badge: every entry a student wrote that the teacher hasn't seen yet.
export async function getUnreadCount() {
  const [entries, reactions] = await Promise.all([
    prisma.messageEntry.count({ where: { authorId: { not: null }, readByTeacher: false } }),
    prisma.entryReaction.count({ where: { seenByAuthor: false, entry: { authorId: null } } }),
  ]);
  return entries + reactions;
}

// Marks everything in the thread as seen by this student only.
export async function markMineRead(threadId: string, studentId: string) {
  await prisma.threadParticipant.updateMany({
    where: { threadId, studentId },
    data: { lastReadAt: new Date() },
  });
  await prisma.entryReaction.updateMany({
    where: { seenByAuthor: false, entry: { threadId, authorId: studentId } },
    data: { seenByAuthor: true },
  });
}

/** Sets this student's read state back to just before the newest entry she can see from someone else. */
export async function markMineUnread(threadId: string, studentId: string) {
  const viewer = studentViewer(studentId);
  const newest = await prisma.messageEntry.findFirst({
    where: { AND: [{ threadId }, visibleEntriesWhere(viewer), othersEntriesWhere(viewer)] },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (!newest) return;
  await prisma.threadParticipant.updateMany({
    where: { threadId, studentId },
    data: { lastReadAt: new Date(newest.createdAt.getTime() - 1) },
  });
}

// The student's inbox badge: every entry from others she can see and hasn't seen yet.
export async function getUnreadReplyCount(studentId: string) {
  const viewer = studentViewer(studentId);
  const participations = await prisma.threadParticipant.findMany({
    where: { studentId },
    select: { threadId: true, lastReadAt: true, hiddenAt: true },
  });
  if (participations.length === 0) return 0;
  const unseenReactions = await prisma.entryReaction.count({
    where: { seenByAuthor: false, entry: { authorId: studentId, threadId: { in: participations.map((p) => p.threadId) } } },
  });
  const perThread = participations.map(({ threadId, lastReadAt, hiddenAt }) => {
    const since = [lastReadAt, hiddenAt].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0];
    return since ? { threadId, createdAt: { gt: since } } : { threadId };
  });
  const unseenEntries = await prisma.messageEntry.count({
    where: { AND: [visibleEntriesWhere(viewer), othersEntriesWhere(viewer), { OR: perThread }] },
  });
  return unseenEntries + unseenReactions;
}

// ---------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------

export async function deleteMessage(threadId: string) {
  await prisma.messageThread.delete({ where: { id: threadId } });
}

// Unsends the teacher's most recent entry in a thread, leaving everything before it intact.
// Taking back the only entry removes the thread itself (returns null), rather than leaving an empty one in the inbox.
export async function deleteLastTeacherEntry(teacherId: string, threadId: string) {
  const entries = await prisma.messageEntry.findMany({
    where: { threadId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, authorId: true, privateToStudentId: true, createdAt: true },
  });
  const last = entries.filter((e) => e.authorId === null).at(-1);
  if (last && canUnsendEntry(last, entries)) {
    if (entries.length === 1) {
      await prisma.messageThread.delete({ where: { id: threadId } });
      return null;
    }
    await prisma.messageEntry.delete({ where: { id: last.id } });
  }
  return getThread(teacherViewer(teacherId), threadId);
}

/** A direct thread is hers to delete; a group thread is only removed from her own inbox. */
export async function deleteMyMessage(threadId: string, studentId: string) {
  const thread = await prisma.messageThread.findUnique({
    where: { id: threadId },
    select: { audience: true, participants: { select: { studentId: true } } },
  });
  if (!thread || !canAccessThread(studentViewer(studentId), { participantIds: thread.participants.map((p) => p.studentId) })) {
    throw new AppError('Message not found', 'הודעה לא נמצאה', 404);
  }
  if (studentRemoval(thread.audience) === 'DELETE_THREAD') {
    await prisma.messageThread.delete({ where: { id: threadId } });
  } else {
    await prisma.threadParticipant.updateMany({ where: { threadId, studentId }, data: { hiddenAt: new Date() } });
  }
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

/** Puts the viewer's emoji on an entry she can see, or takes it off if it is already there. */
export async function toggleReaction(viewer: Viewer, threadId: string, entryId: string, emoji: unknown) {
  if (!isAllowedReaction(emoji)) throw new AppError('Reaction not allowed', 'האימוג׳י הזה אינו זמין', 400);

  const thread = await prisma.messageThread.findUnique({
    where: { id: threadId },
    select: {
      audience: true,
      participants: { select: { studentId: true } },
      entries: { where: { id: entryId }, select: { privateToStudentId: true, authorId: true } },
    },
  });
  const entry = thread?.entries[0];
  if (
    !thread || !entry ||
    !canAccessThread(viewer, { participantIds: thread.participants.map((p) => p.studentId) }) ||
    !canSeeEntry(viewer, entry)
  ) {
    throw notFound();
  }

  const key = { entryId, reactorId: viewer.userId, emoji };
  const existing = await prisma.entryReaction.findUnique({ where: { entryId_reactorId_emoji: key } });
  if (existing) await prisma.entryReaction.delete({ where: { id: existing.id } });
  else {
    // Reacting to your own entry is seen by definition; anyone else's reaction is news to its author.
    const ownEntry = viewer.role === 'STUDENT' ? entry.authorId === viewer.userId : entry.authorId === null;
    await prisma.entryReaction.create({ data: ownEntry ? key : { ...key, seenByAuthor: false } });
  }

  const rows = await prisma.entryReaction.findMany({ where: { entryId }, ...reactionsInclude });
  return aggregateReactions(viewer, thread.audience, rows);
}
