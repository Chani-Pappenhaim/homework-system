import { Request, Response } from 'express';
import * as submissionsService from '../services/submissions.service';
import * as archiveService from '../services/submission-archive.service';
import { contentDisposition } from '../utils/mime';
import { assignmentLabel, downloadFileName } from '../utils/download-name';
import { sendError } from '../utils/http';
import { fixMulterFilename } from '../utils/storage';

interface SubmissionPayload {
  repoName?: string;
  notes?: string;
  checklist?: unknown;
  file?: { buffer: Buffer; originalName: string; mimeType: string };
  uploadedFile?: { url: string; originalName: string };
}

function buildSubmissionPayload(req: Request): SubmissionPayload | null {
  // checklist arrives as a JSON string in multipart uploads, or as an array in a JSON body.
  let checklist: unknown;
  if (req.body.checklist != null) {
    try {
      checklist = typeof req.body.checklist === 'string' ? JSON.parse(req.body.checklist) : req.body.checklist;
    } catch {
      checklist = undefined;
    }
  }
  const notes = req.body.notes as string | undefined;

  if (req.body.repoName) {
    return { repoName: req.body.repoName as string, notes, checklist };
  }
  if (req.file) {
    return {
      file: { buffer: req.file.buffer, originalName: fixMulterFilename(req.file.originalname), mimeType: req.file.mimetype },
      notes,
      checklist,
    };
  }
  if (req.body.uploadedFile) {
    return {
      uploadedFile: { url: req.body.uploadedFile.url as string, originalName: req.body.uploadedFile.originalName as string },
      notes,
      checklist,
    };
  }
  return null;
}

export async function submit(req: Request, res: Response) {
  try {
    const payload = buildSubmissionPayload(req);
    if (!payload) { res.status(400).json({ success: false, error: 'יש לצרף קובץ או קישור לריפו' }); return; }

    const { submission, warnings } = await submissionsService.submitAssignment(req.params.id as string, req.user!.userId, payload);
    res.json({ success: true, data: { submission, warnings } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function deleteMine(req: Request, res: Response) {
  try {
    await submissionsService.deleteMySubmission(req.params.id as string, req.user!.userId);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function deleteAsTeacher(req: Request, res: Response) {
  try {
    await submissionsService.deleteSubmissionAsTeacher(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function getVideoUploadSignature(req: Request, res: Response) {
  try {
    const signature = await submissionsService.getVideoUploadSignature(req.params.id as string, req.user!.userId, req.body?.tagged === true);
    res.json({ success: true, data: signature });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function mySubmissions(req: Request, res: Response) {
  const data = await submissionsService.getMySubmissions(req.user!.userId);
  res.json({ success: true, data });
}

export async function getSubmission(req: Request, res: Response) {
  try {
    const submission = await submissionsService.getSubmissionById(req.params.id as string, req.user!.userId, req.user!.role);
    res.json({ success: true, data: { submission } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function downloadImportTemplate(_req: Request, res: Response) {
  try {
    const buffer = await submissionsService.buildSubmissionsTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=submissions-import-template.xlsx');
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function importSubmissions(req: Request, res: Response) {
  try {
    const result = await submissionsService.importSubmissions(req.file!.buffer);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function downloadAssignmentImportTemplate(req: Request, res: Response) {
  try {
    const buffer = await submissionsService.buildAssignmentSubmissionsTemplate(req.params.id as string);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const name = downloadFileName(['הגשות', await assignmentLabel(req.params.id as string)], 'xlsx');
    res.setHeader('Content-Disposition', contentDisposition(name, 'attachment'));
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function importAssignmentSubmissions(req: Request, res: Response) {
  try {
    const result = await submissionsService.importAssignmentSubmissions(req.params.id as string, req.file!.buffer);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}

/** All the assignment's submitted files as one zip, streamed as it is built. */
export async function downloadSubmissionsArchive(req: Request, res: Response) {
  try {
    const plan = await archiveService.planAssignmentArchive(req.params.id as string);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', contentDisposition(plan.fileName, 'attachment'));
    // Headers are sent with the first bytes, so a failure from here on can only cut the connection.
    await archiveService.writeArchive(plan.entries, res);
  } catch (err: any) {
    if (res.headersSent) { res.destroy(); return; }
    sendError(res, err);
  }
}

export async function assignmentStudents(req: Request, res: Response) {
  try {
    const students = await submissionsService.assignmentStudents(req.params.id as string);
    res.json({ success: true, data: { students } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function submitForStudent(req: Request, res: Response) {
  try {
    const submission = await submissionsService.submitForStudent(req.params.id as string, String(req.body.studentId ?? ''), {
      repo: typeof req.body.repo === 'string' ? req.body.repo : undefined,
      file: req.file
        ? { buffer: req.file.buffer, originalName: fixMulterFilename(req.file.originalname), mimeType: req.file.mimetype }
        : undefined,
      // A multipart form sends it as text.
      isLate: req.body.isLate === true || req.body.isLate === 'true',
      showToStudent: req.body.showToStudent === true || req.body.showToStudent === 'true',
    });
    res.json({ success: true, data: { submission } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function requestAiReview(req: Request, res: Response) {
  try {
    await submissionsService.requestAiReview(req.params.id as string, req.user!.userId);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function rerunAiReview(req: Request, res: Response) {
  try {
    await submissionsService.rerunAiReview(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function approveAiReview(req: Request, res: Response) {
  try {
    const submission = await submissionsService.approveAiReview(req.params.id as string, req.user!.userId);
    res.json({ success: true, data: { submission } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function updateAiReview(req: Request, res: Response) {
  try {
    const { aiScore, aiVerbalReview, aiCodeReview } = req.body ?? {};
    const submission = await submissionsService.updateAiReview(
      req.params.id as string, { aiScore, aiVerbalReview, aiCodeReview }, req.user!.userId,
    );
    res.json({ success: true, data: { submission } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function restoreAiScore(req: Request, res: Response) {
  try {
    const { grade, submission } = await submissionsService.restoreAiScore(req.params.id as string, req.user!.userId);
    res.json({ success: true, data: { grade, submission } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function allowExtraAiReview(req: Request, res: Response) {
  try {
    await submissionsService.allowExtraAiReview(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function setChangesAllowed(req: Request, res: Response) {
  try {
    if (typeof req.body?.allowed !== 'boolean') {
      res.status(400).json({ success: false, error: 'יש לציין allowed: true או false' });
      return;
    }
    await submissionsService.setSubmissionChangesAllowed(req.params.id as string, req.body.allowed);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function setLate(req: Request, res: Response) {
  try {
    if (typeof req.body?.late !== 'boolean') {
      res.status(400).json({ success: false, error: 'יש לציין late: true או false' });
      return;
    }
    const result = await submissionsService.setSubmissionLate(req.params.id as string, req.body.late, req.user!.userId);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function approveContentScore(req: Request, res: Response) {
  try {
    const grade = await submissionsService.approveContentScore(req.params.id as string, req.user!.userId);
    res.json({ success: true, data: { grade } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function unapproveContentScore(req: Request, res: Response) {
  try {
    await submissionsService.unapproveContentScore(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function bulkApproveContentScore(req: Request, res: Response) {
  try {
    const { submissionIds } = req.body as { submissionIds: string[] };
    const result = await submissionsService.bulkApproveContentScore(submissionIds ?? [], req.user!.userId);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}
