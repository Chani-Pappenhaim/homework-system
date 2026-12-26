import { teacherChecked } from '../utils/grade-status';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { uploadBuffer, createUploadSignature, destroyByUrl, isOwnUpload, submissionFileLink } from '../utils/storage';
import { confirmUpload, discardPendingUpload } from './pending-uploads.service';
import { releaseFileUrls } from './file-refs.service';
import { assertLessonAccess } from './access.service';
import { automaticScore, requiresBothParts } from '../utils/grading';
import { getLatePolicy } from './settings.service';
import { getRepoStatus, getTagStatus, normalizeRepoName, parseRepoRef } from '../utils/github';
import { VISIBLE_ASSIGNMENT } from '../utils/assignment-view';

function urlExtension(url: string): string {
  const match = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(url);
  return match ? match[1]!.toLowerCase() : '';
}

type SubmitPayload = {
  repoName?: string;
  notes?: string;
  checklist?: unknown;
  file?: { buffer: Buffer; originalName: string; mimeType: string };
    // Videos are uploaded straight from the browser to Cloudinary; the server only sees the URL.
    uploadedFile?: { url: string; originalName: string };
};

/**
 * Ensures no orphaned stored file remains: a failed submission removes its new file, a successful one the replaced file.
 * `warnings` are things the student should know about a submission that was accepted anyway.
 */
export async function submitAssignment(assignmentId: string, studentId: string, payload: SubmitPayload) {
  const uploaded: { url: string | null } = { url: null };
  try {
    const { submission, replacedFileUrl, warnings } = await saveSubmission(assignmentId, studentId, payload, uploaded);
    if (payload.uploadedFile) await confirmUpload(payload.uploadedFile.url);
    if (replacedFileUrl && replacedFileUrl !== submission.fileUrl) await releaseFileUrls([replacedFileUrl]);
    return { submission, warnings };
  } catch (err) {
    if (uploaded.url) await destroyByUrl(uploaded.url).catch((e) => console.error('[storage] cleanup failed:', uploaded.url, e));
    if (payload.uploadedFile) await discardPendingUpload(payload.uploadedFile.url, studentId);
    throw err;
  }
}

async function saveSubmission(
  assignmentId: string, studentId: string, payload: SubmitPayload, uploaded: { url: string | null }
) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    include: { lesson: { include: { course: true } } },
  });
  // A hidden assignment is not there as far as the student knows.
  if (!assignment || assignment.hidden) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);

  await assertLessonAccess(studentId, 'STUDENT', assignment.lessonId);

  // Checked before anything is uploaded, so a refusal costs no upload.
  const existing = await prisma.submission.findUnique({
    where: { assignmentId_studentId: { assignmentId, studentId } },
    include: { grade: true },
  });
  if (existing?.aiStatus === 'pending') {
    throw new AppError(
      'AI review in progress',
      'בדיקת AI של ההגשה הקודמת עדיין רצה - אפשר להגיש מחדש כשהיא תסתיים',
      409
    );
  }
  if (existing && teacherChecked(existing.grade) && !existing.changesAllowed) {
    throw new AppError('Submission already checked by the teacher', CHECKED_BY_TEACHER, 409);
  }

  // A submission is one kind, unless both a repo and a file are required: then each is
  // kept when the other is handed in. Fields that don't apply are cleared on resubmit.
  let fileUrl: string | null = null;
  let fileName: string | null = null;
  let githubUrl: string | null = null;
  const warnings: string[] = [];

  if (payload.repoName) {
    if (!assignment.allowGithub) throw new AppError('GitHub not allowed for this assignment', 'הגשת GitHub אינה מותרת במטלה זו', 400);
    const student = await prisma.user.findUnique({ where: { id: studentId } });
    if (!student?.githubUsername) throw new AppError('No GitHub username set for your account', 'לא הוגדר שם משתמש GitHub בחשבון שלך - יש לעדכן אותו בפרופיל', 400);
    const repoName = normalizeRepoName(payload.repoName);
    if (!repoName) throw new AppError('Empty repo name', 'יש להזין שם ריפו', 400);
    const repoStatus = await getRepoStatus(student.githubUsername, repoName);
    if (repoStatus === 'missing') {
      throw new AppError(
        `Repo ${student.githubUsername}/${repoName} not found`,
        `הריפו github.com/${student.githubUsername}/${repoName} לא נמצא. יש לבדוק את שם הריפו, את שם המשתמש בפרופיל, ושהריפו ציבורי`,
        400
      );
    }
    // An unverified link is rejected, since a typo would only surface at grading.
    if (repoStatus === 'unknown') {
      throw new AppError(
        'GitHub could not be reached to verify the repo',
        'לא ניתן לאמת כרגע את הריפו מול GitHub. ההגשה לא נשמרה - יש לנסות שוב בעוד כמה דקות',
        503
      );
    }
    githubUrl = `https://github.com/${student.githubUsername}/${repoName}`;
    warnings.push(...await missingTagWarnings(student.githubUsername, repoName, assignment));
  } else if (payload.file || payload.uploadedFile) {
    if (!assignment.allowFile) throw new AppError('File upload not allowed for this assignment', 'העלאת קובץ אינה מותרת במטלה זו', 400);
    const originalName = payload.file ? payload.file.originalName : payload.uploadedFile!.originalName;
    // The browser supplies a direct upload's URL and name, so neither is trusted: the URL must be in
    // our Cloudinary submissions folder (the AI worker fetches it), and the type check covers the stored extension too.
    if (payload.uploadedFile && !isOwnUpload(payload.uploadedFile.url, 'submissions')) {
      throw new AppError('Uploaded file URL is not ours', 'כתובת הקובץ שהועלה אינה תקינה', 400);
    }
    if (assignment.allowedTypes.length > 0) {
      const ext = originalName.split('.').pop()?.toLowerCase() ?? '';
      const storedExt = payload.uploadedFile ? urlExtension(payload.uploadedFile.url) : ext;
      if (!assignment.allowedTypes.includes(ext) || (storedExt && !assignment.allowedTypes.includes(storedExt))) {
        throw new AppError(
          `File type not allowed. Allowed: ${assignment.allowedTypes.join(', ')}`,
          `סוג הקובץ אינו מורשה. סוגים מותרים: ${assignment.allowedTypes.join(', ')}`,
          400
        );
      }
    }
    if (payload.file) {
      fileUrl = (await uploadBuffer(payload.file.buffer, payload.file.mimeType, 'submissions', payload.file.originalName)).url;
      uploaded.url = fileUrl;
    } else {
      fileUrl = payload.uploadedFile!.url;
    }
    fileName = originalName;
  } else {
    throw new AppError('No file or repo name provided', 'לא סופק קובץ או שם ריפו', 400);
  }

  const isLate = assignment.deadline ? new Date() > assignment.deadline : false;
  // A part that is already handed in stays when the other one is added.
  const merging = Boolean(existing) && requiresBothParts(assignment);
  const parts = merging ? keepOtherPart({ fileUrl, fileName, githubUrl }, existing!) : { fileUrl, fileName, githubUrl };
  // Adding the second part is not a new submission, so the note written with the first stays.
  const notes = payload.notes ?? (merging ? existing!.notes : null);
  // undefined leaves the stored checklist untouched on resubmit; a real array replaces it.
  const checklist = payload.checklist === undefined ? undefined : (payload.checklist as any);

  const submission = await writeSubmission(assignmentId, studentId, existing, assignment, {
    ...parts, notes, checklist, isLate, deadline: assignment.deadline,
  });
  return { submission, replacedFileUrl: existing?.fileUrl ?? null, warnings };
}

interface SubmissionContent { fileUrl: string | null; fileName: string | null; githubUrl: string | null }

/** The new content with whichever part it lacks taken from the stored submission. */
function keepOtherPart(next: SubmissionContent, stored: SubmissionContent): SubmissionContent {
  return {
    githubUrl: next.githubUrl ?? stored.githubUrl,
    fileUrl: next.fileUrl ?? stored.fileUrl,
    fileName: next.fileUrl ? next.fileName : stored.fileName,
  };
}

/**
 * What to tell a student whose repo lacks a tag the assignment names. The
 * submission is accepted anyway; a tag GitHub cannot confirm either way is not reported.
 */
async function missingTagWarnings(
  owner: string, repo: string, assignment: { aiGitFromTag: string | null; aiGitToTag: string | null },
): Promise<string[]> {
  const tags = [...new Set([assignment.aiGitFromTag, assignment.aiGitToTag].filter((t): t is string => Boolean(t)))];
  const warnings: string[] = [];
  for (const tag of tags) {
    if (await getTagStatus(owner, repo, tag) !== 'missing') continue;
    warnings.push(
      `ההגשה התקבלה, אבל בריפו ${repo} אין תגית בשם ${tag}. כדי שהחלק הנכון ייבדק, יש ליצור את התגית ולדחוף אותה: git tag ${tag} ואז git push origin ${tag}`
    );
  }
  return warnings;
}

/** Saves the student's submission, replacing any existing one, with its automatic score. */
async function writeSubmission(
  assignmentId: string,
  studentId: string,
  existing: { id: string } | null,
  rule: { allowGithub: boolean; allowFile: boolean; requireBoth: boolean },
  content: {
    fileUrl: string | null; fileName: string | null; githubUrl: string | null;
    notes: string | null; checklist: any; isLate: boolean; deadline: Date | null;
    /** Only a teacher's own submission for the student can set it; any student submission clears it. */
    submittedByTeacher?: boolean;
  },
) {
  const { fileUrl, fileName, githubUrl, notes, checklist, isLate, deadline } = content;
  const submittedByTeacher = content.submittedByTeacher === true;
  // New content makes the AI review and teacher approval stale: the review is cleared and the
  // content score is unpublished. The review count is kept so resubmitting cannot refill the AI quota.
  // The teacher's permission to change a checked submission is consumed here.
  let submission;
  if (existing) {
    submission = await prisma.submission.update({
      where: { id: existing.id },
      data: {
        fileUrl, fileName, githubUrl, notes, checklist, submittedAt: new Date(), isLate, submittedByTeacher, changesAllowed: false,
        aiStatus: 'none', aiScore: null, aiCodeReview: null, aiVerbalReview: null, aiApproved: false, aiError: null,
        aiOriginalScore: null, aiOriginalCodeReview: null, aiOriginalVerbalReview: null,
      },
    });
  } else {
    const key = { assignmentId_studentId: { assignmentId, studentId } };
    const carried = await prisma.aiReviewCarryover.findUnique({ where: key });
    submission = await prisma.submission.create({
      data: {
        assignmentId, studentId, fileUrl, fileName, githubUrl, notes, checklist, isLate, submittedByTeacher,
        ...(carried ? { aiReviewCount: carried.aiReviewCount, aiExtraAllowed: carried.aiExtraAllowed } : {}),
      },
    });
    if (carried) await prisma.aiReviewCarryover.deleteMany({ where: { assignmentId, studentId } });
  }

  // Automatic submission score, visible to the student at once; teacher-given contentScore/feedback is untouched.
  const submissionScore = automaticScore(rule, submission, deadline, await getLatePolicy());
  await prisma.grade.upsert({
    where: { submissionId: submission.id },
    create: { submissionId: submission.id, submissionScore },
    // A new version is back in the teacher's queue: the automatic score has no grader, and the old approval no longer applies.
    update: { submissionScore, contentApproved: false, gradedById: null },
  });

  return submission;
}

type TeacherSubmitPayload = {
  /** A repo name (of the student's own GitHub account), owner/repo, or a full GitHub link. */
  repo?: string;
  file?: { buffer: Buffer; originalName: string; mimeType: string };
  isLate?: boolean;
  /** Optional: show the student that the teacher submitted it for her. */
  showToStudent?: boolean;
};

/**
 * The teacher submits on a student's behalf, by the same rules the student
 * submits by: the assignment's submission methods and file types, and a repo of
 * the student's own GitHub account. Unlike the student she is not stopped by an
 * existing check. On time unless marked late.
 */
export async function submitForStudent(assignmentId: string, studentId: string, payload: TeacherSubmitPayload) {
  const uploaded: { url: string | null } = { url: null };
  try {
    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId },
      select: { id: true, deadline: true, allowGithub: true, allowFile: true, requireBoth: true, allowedTypes: true },
    });
    if (!assignment) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);
    const student = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true, githubUsername: true } });
    if (student?.role !== 'STUDENT') throw new AppError('Student not found', 'התלמידה לא נמצאה', 404);

    const existing = await prisma.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId } } });
    if (existing?.aiStatus === 'pending') {
      throw new AppError('AI review in progress', 'בדיקת AI של ההגשה הקיימת עדיין רצה - אפשר להגיש במקומה כשהיא תסתיים', 409);
    }

    let fileUrl: string | null = null;
    let fileName: string | null = null;
    let githubUrl: string | null = null;
    if (payload.repo?.trim()) {
      if (!assignment.allowGithub) throw new AppError('GitHub not allowed for this assignment', 'במטלה זו לא מגישים קישור GitHub', 400);
      const ref = parseRepoRef(payload.repo);
      if (!ref) throw new AppError('Invalid repo', 'יש לכתוב שם ריפו, או קישור מלא לריפו בחשבון ה-GitHub של התלמידה', 400);
      const owner = student.githubUsername;
      if (!owner) {
        throw new AppError(
          'No GitHub username',
          'לתלמידה לא מוגדר שם משתמש GitHub. אפשר להוסיף אותו ב"עריכת פרטים" בדף התלמידה, ואז להגיש',
          400
        );
      }
      // Her own repo only, as when she submits: a link to someone else's account is refused.
      if (ref.owner && ref.owner.toLowerCase() !== owner.toLowerCase()) {
        throw new AppError(
          `Repo owner ${ref.owner} is not the student (${owner})`,
          `הריפו שייך לחשבון ${ref.owner}, ולא לחשבון ה-GitHub של התלמידה (${owner})`,
          400
        );
      }
      const repoStatus = await getRepoStatus(owner, ref.repo);
      if (repoStatus === 'missing') {
        throw new AppError(`Repo ${owner}/${ref.repo} not found`, `הריפו github.com/${owner}/${ref.repo} לא נמצא (או שאינו ציבורי)`, 400);
      }
      if (repoStatus === 'unknown') {
        throw new AppError('GitHub could not be reached', 'לא ניתן לאמת כרגע את הריפו מול GitHub - יש לנסות שוב בעוד כמה דקות', 503);
      }
      githubUrl = `https://github.com/${owner}/${ref.repo}`;
    } else if (payload.file) {
      if (!assignment.allowFile) throw new AppError('File upload not allowed for this assignment', 'במטלה זו לא מגישים קובץ', 400);
      const ext = payload.file.originalName.split('.').pop()?.toLowerCase() ?? '';
      if (assignment.allowedTypes.length > 0 && !assignment.allowedTypes.includes(ext)) {
        throw new AppError(
          `File type not allowed. Allowed: ${assignment.allowedTypes.join(', ')}`,
          `סוג הקובץ אינו מורשה במטלה זו. סוגים מותרים: ${assignment.allowedTypes.join(', ')}`,
          400
        );
      }
      fileUrl = (await uploadBuffer(payload.file.buffer, payload.file.mimeType, 'submissions', payload.file.originalName)).url;
      uploaded.url = fileUrl;
      fileName = payload.file.originalName;
    } else {
      throw new AppError('No file or repo provided', 'יש לצרף קובץ או קישור לריפו', 400);
    }

    const parts = existing && requiresBothParts(assignment)
      ? keepOtherPart({ fileUrl, fileName, githubUrl }, existing)
      : { fileUrl, fileName, githubUrl };
    const submission = await writeSubmission(assignmentId, studentId, existing, assignment, {
      ...parts, notes: existing?.notes ?? null, checklist: undefined, isLate: payload.isLate === true, submittedByTeacher: payload.showToStudent === true,
      deadline: assignment.deadline,
    });
    if (existing?.fileUrl && existing.fileUrl !== submission.fileUrl) await releaseFileUrls([existing.fileUrl]);
    return submission;
  } catch (err) {
    if (uploaded.url) await destroyByUrl(uploaded.url).catch((e) => console.error('[storage] cleanup failed:', uploaded.url, e));
    throw err;
  }
}

/** The only uploads a student's browser sends to Cloudinary directly; everything else goes through the server. */
const VIDEO_FORMATS = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'wmv', 'm4v', '3gp', 'mpeg', 'mpg', 'ogv'];

/** Signed params so a student's browser can upload a video straight to Cloudinary. */
export async function getVideoUploadSignature(assignmentId: string, studentId: string, tagged = false) {
  const assignment = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!assignment || assignment.hidden) throw new AppError('Assignment not found', 'המטלה לא נמצאה', 404);

  await assertLessonAccess(studentId, 'STUDENT', assignment.lessonId);
  if (!assignment.allowFile) throw new AppError('File upload not allowed for this assignment', 'העלאת קובץ אינה מותרת במטלה זו', 400);

  return createUploadSignature('submissions', { uploaderId: tagged ? studentId : undefined, allowedFormats: VIDEO_FORMATS });
}

interface SubmissionAiFields {
  aiStatus: string;
  aiScore: number | null;
  aiApproved: boolean;
  aiCodeReview: string | null;
  aiVerbalReview: string | null;
  aiError?: string | null;
}

/**
 * What a student may see of an AI review: the comments once done, the score only after
 * teacher approval. Stripped server-side, since hiding it in the client would still expose it.
 */
export function toStudentAiView(sub: SubmissionAiFields) {
  const done = sub.aiStatus === 'done';
  return {
    aiStatus: sub.aiStatus,
    aiApproved: sub.aiApproved,
    aiCodeReview: done ? sub.aiCodeReview : null,
    aiVerbalReview: done ? sub.aiVerbalReview : null,
    aiError: sub.aiStatus === 'error' ? (sub.aiError ?? null) : null,
    aiScore: done && sub.aiApproved ? sub.aiScore : null,
  };
}

export async function getMySubmissions(studentId: string) {
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    include: {
      studentGroups: { select: { groupId: true } },
      courseAccess: { select: { courseId: true } },
      lessonAccess: { select: { lessonId: true } },
    },
  });
  const groupIds = student?.studentGroups.map((sg) => sg.groupId) ?? [];
  const accessCourseIds = student?.courseAccess.map((ca) => ca.courseId) ?? [];
  const accessLessonIds = student?.lessonAccess.map((la) => la.lessonId) ?? [];

  // Same reach as assertLessonAccess; never a hidden assignment, lesson or course.
  const allAssignments = await prisma.assignment.findMany({
    where: {
      ...VISIBLE_ASSIGNMENT,
      lesson: {
        hidden: false,
        course: { hidden: false },
        OR: [
          { course: { groupId: { in: groupIds } } },
          { courseId: { in: accessCourseIds } },
          { id: { in: accessLessonIds } },
        ],
      },
    },
    include: {
      lesson: { select: { topic: true, course: { select: { name: true } } } },
      submissions: { where: { studentId } },
    },
  });

  const pending = [];
  const submitted = [];

  for (const assignment of allAssignments) {
    const sub = assignment.submissions[0];
    if (!sub) {
      pending.push({
        assignmentId: assignment.id, assignmentTitle: assignment.title,
        lessonId: assignment.lessonId, lessonTopic: assignment.lesson.topic, courseName: assignment.lesson.course.name,
        deadline: assignment.deadline, optional: assignment.optional,
      });
    } else {
      const grade = await prisma.grade.findUnique({ where: { submissionId: sub.id } });
      submitted.push({
        submissionId: sub.id, id: sub.id,
        deleteBlockedReason: submissionDeleteBlock({ ...sub, grade }),
        assignmentId: assignment.id, assignmentTitle: assignment.title, optional: assignment.optional,
        lessonTopic: assignment.lesson.topic, courseName: assignment.lesson.course.name,
        submittedAt: sub.submittedAt, isLate: sub.isLate, submittedByTeacher: sub.submittedByTeacher, notes: sub.notes,
        checklist: sub.checklist,
        githubUrl: sub.githubUrl, fileUrl: submissionFileLink(sub, studentId), fileName: sub.fileName,
        ...toStudentAiView(sub),
        grade: grade ? { submissionScore: grade.submissionScore, contentScore: grade.contentApproved ? grade.contentScore : null, contentApproved: grade.contentApproved, feedback: grade.feedback, checklist: grade.checklist } : null,
      });
    }
  }

  pending.sort((a, b) => {
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return a.deadline.getTime() - b.deadline.getTime();
  });

  return { pending, submitted };
}

export async function getSubmissionById(id: string, userId: string, role: string) {
  const submission = await prisma.submission.findUnique({
    where: { id },
    include: { grade: true },
  });
  if (!submission) throw new AppError('Submission not found', 'ההגשה לא נמצאה', 404);
  if (role !== 'ADMIN' && submission.studentId !== userId) {
    throw new AppError('Forbidden', 'אין לך הרשאה לצפות בהגשה זו', 403);
  }
  const fileUrl = submissionFileLink(submission, userId);
  if (role === 'ADMIN') return { ...submission, fileUrl };
  // The content score stays hidden until approved; the submission score is always visible.
  const grade = submission.grade
    ? { ...submission.grade, contentScore: submission.grade.contentApproved ? submission.grade.contentScore : null }
    : submission.grade;
  return { ...submission, fileUrl, grade, ...toStudentAiView(submission) };
}

/**
 * The teacher lets the student delete or replace a submission she already
 * checked (or takes that back). A resubmit uses the permission up.
 */
export async function setSubmissionChangesAllowed(submissionId: string, allowed: boolean) {
  const updated = await prisma.submission.updateMany({ where: { id: submissionId }, data: { changesAllowed: allowed } });
  if (updated.count === 0) throw new AppError('Submission not found', 'ההגשה לא נמצאה', 404);
}

/**
 * The teacher clears the late mark of a submission (a waived deadline), or puts
 * it back. Only a submission handed in after the deadline can be marked late
 * again. The automatic score follows; a score the teacher set herself stays.
 */
export async function setSubmissionLate(submissionId: string, late: boolean, actorId: string) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId }, include: { assignment: true, grade: true },
  });
  if (!submission) throw new AppError('Submission not found', 'ההגשה לא נמצאה', 404);
  const { assignment } = submission;
  if (late && !(assignment.deadline && submission.submittedAt > assignment.deadline)) {
    throw new AppError('Submission was not late', 'ההגשה הוגשה במועד, ולכן אין איחור לסמן', 400);
  }
  const unchanged = submission.grade?.submissionScore ?? null;
  if (submission.isLate === late) return { isLate: late, scoreRecalculated: false, submissionScore: unchanged };

  await prisma.submission.update({ where: { id: submissionId }, data: { isLate: late } });
  const scoreRecalculated = Boolean(submission.grade && !submission.grade.gradedById);
  let submissionScore = unchanged;
  if (scoreRecalculated) {
    submissionScore = automaticScore(assignment, { ...submission, isLate: late }, assignment.deadline, await getLatePolicy());
    await prisma.grade.update({ where: { submissionId }, data: { submissionScore } });
  }
  console.info(`[submissions] late mark of submission ${submissionId} set to ${late} by ${actorId}`);
  return { isLate: late, scoreRecalculated, submissionScore };
}

type TeacherGradeFields = Parameters<typeof teacherChecked>[0] & object;

type DeletableSubmission = {
  aiStatus: string;
  changesAllowed: boolean;
  grade: TeacherGradeFields | null;
};

const CHECKED_BY_TEACHER = 'המורה כבר בדקה את ההגשה, ולכן אי אפשר למחוק או לעדכן אותה. אפשר לבקש ממנה בהודעה לאפשר זאת';

/** Why the student may not delete or replace the submission, or null when allowed. A teacher check locks it unless changes were permitted; an AI review does not. */
export function submissionDeleteBlock(sub: DeletableSubmission): string | null {
  if (sub.aiStatus === 'pending') return 'בדיקת AI של ההגשה עדיין רצה - אפשר למחוק כשהיא תסתיים';
  if (teacherChecked(sub.grade) && !sub.changesAllowed) return CHECKED_BY_TEACHER;
  return null;
}

/** Deletes the student's own submission, with its grade and stored file; the AI reviews used are kept for her next submission. */
export async function deleteMySubmission(submissionId: string, studentId: string) {
  const submission = await prisma.submission.findUnique({ where: { id: submissionId }, include: { grade: true } });
  if (!submission || submission.studentId !== studentId) throw new AppError('Submission not found', 'ההגשה לא נמצאה', 404);
  const block = submissionDeleteBlock(submission);
  if (block) throw new AppError('Submission can no longer be deleted', block, 409);

  // No review is running (checked above), so the count cannot move before the delete.
  await keepAiReviewsAside(submission);

  // Conditions repeated in the delete: a review claimed or grade saved since the read keeps the submission.
  const deleted = await prisma.submission.deleteMany({
    where: {
      id: submissionId, studentId, aiStatus: { not: 'pending' },
      OR: [
        { changesAllowed: true },
        { grade: { is: null } },
        { grade: { is: { gradedById: null, contentScore: null, feedback: null, contentApproved: false } } },
      ],
    },
  });
  if (deleted.count === 0) {
    throw new AppError('Submission changed while deleting', 'ההגשה השתנתה בינתיים ולא נמחקה - יש לרענן את הדף', 409);
  }
  if (submission.fileUrl) await releaseFileUrls([submission.fileUrl]);
}

/** The AI reviews used on a submission about to be deleted, kept for the student's next submission of the assignment. */
async function keepAiReviewsAside(submission: { assignmentId: string; studentId: string; aiReviewCount: number; aiExtraAllowed: boolean }) {
  if (submission.aiReviewCount === 0 && !submission.aiExtraAllowed) return;
  const { assignmentId, studentId } = submission;
  const carried = { aiReviewCount: submission.aiReviewCount, aiExtraAllowed: submission.aiExtraAllowed };
  await prisma.aiReviewCarryover.upsert({
    where: { assignmentId_studentId: { assignmentId, studentId } },
    create: { assignmentId, studentId, ...carried },
    update: carried,
  });
}

/** Deletes a student's submission, checked or not, with the same effects as a student-initiated delete. */
export async function deleteSubmissionAsTeacher(submissionId: string) {
  const submission = await prisma.submission.findUnique({ where: { id: submissionId } });
  if (!submission) throw new AppError('Submission not found', 'ההגשה לא נמצאה', 404);
  if (submission.aiStatus === 'pending') {
    throw new AppError('AI review in progress', 'בדיקת AI של ההגשה עדיין רצה - אפשר למחוק כשהיא תסתיים', 409);
  }
  await keepAiReviewsAside(submission);
  // A review claimed between the read and here keeps the submission.
  const deleted = await prisma.submission.deleteMany({ where: { id: submissionId, aiStatus: { not: 'pending' } } });
  if (deleted.count === 0) {
    throw new AppError('Submission changed while deleting', 'ההגשה השתנתה בינתיים ולא נמחקה - יש לרענן את הדף', 409);
  }
  if (submission.fileUrl) await releaseFileUrls([submission.fileUrl]);
}

// The Excel import and the AI-review lifecycle live in their own services; re-exported so callers keep one entry point.
export * from './submissions-import.service';
export * from './submission-ai-review.service';
