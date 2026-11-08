import { Request, Response } from 'express';
import * as gradesService from '../services/grades.service';
import * as gradesSummary from '../services/grades-summary.service';
import * as settingsService from '../services/settings.service';
import * as gradesImportService from '../services/grades-import.service';
import { sendError } from '../utils/http';
import { AppError } from '../utils/errors';
import { dayRangeQuery } from '../utils/date-range';
import { contentDisposition } from '../utils/mime';
import { assignmentLabel, dayRangeLabel, downloadFileName } from '../utils/download-name';

/** The report filters from the query string — the same for the table and its export. */
function reportFilters(req: Request): gradesService.ReportFilters {
  const id = (name: string) => req.query[name] as string | undefined;
  return { groupId: id('groupId'), courseId: id('courseId'), studentId: id('studentId'), ...dayRangeQuery(req.query) };
}

export async function getLatePolicy(_req: Request, res: Response) {
  try {
    res.json({ success: true, data: await settingsService.getLatePolicy() });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function updateLatePolicy(req: Request, res: Response) {
  try {
    res.json({ success: true, data: await settingsService.updateLatePolicy(req.body ?? {}) });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function downloadGradesTemplate(req: Request, res: Response) {
  try {
    const buffer = await gradesImportService.buildGradesTemplate(req.params.id as string);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const name = downloadFileName(['ציונים', await assignmentLabel(req.params.id as string)], 'xlsx');
    res.setHeader('Content-Disposition', contentDisposition(name, 'attachment'));
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function previewGradesImport(req: Request, res: Response) {
  try {
    res.json({ success: true, data: await gradesImportService.previewGradesImport(req.params.id as string, req.file!.buffer) });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function importGrades(req: Request, res: Response) {
  try {
    // Multipart fields arrive as text.
    const publish = req.body?.publish === 'true';
    const result = await gradesImportService.applyGradesImport(req.params.id as string, req.file!.buffer, req.user!.userId, publish);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function gradeSubmission(req: Request, res: Response) {
  try {
    const grade = await gradesService.gradeSubmission(req.params.id as string, req.user!.userId, req.body);
    res.json({ success: true, data: { grade } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function getReport(req: Request, res: Response) {
  try {
    const report = await gradesService.getReport(reportFilters(req));
    res.json({ success: true, data: { report } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function exportReport(req: Request, res: Response) {
  try {
    const filters = reportFilters(req);
    const buffer = await gradesService.exportReport(filters);
    const name = downloadFileName(['פירוט הגשות', await gradesSummary.reportScopeLabel(filters), dayRangeLabel(filters)], 'xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', contentDisposition(name, 'attachment'));
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

/** A course's grades as a summary table: a row per student, a column per assignment. */
export async function exportCourseSummary(req: Request, res: Response) {
  try {
    const filters = reportFilters(req);
    if (!filters.courseId) {
      sendError(res, new AppError('courseId is required', 'יש לבחור קורס לדוח המסכם', 400));
      return;
    }
    const { buffer, label } = await gradesSummary.exportCourseSummary(filters.courseId, filters);
    const name = downloadFileName(['ציונים', label, dayRangeLabel(filters)], 'xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', contentDisposition(name, 'attachment'));
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function getPending(_req: Request, res: Response) {
  const data = await gradesService.getPendingGrades();
  res.json({ success: true, data });
}

