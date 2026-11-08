import { Request, Response } from 'express';
import * as assignmentsService from '../services/assignments.service';
import { sendError } from '../utils/http';
import { contentDisposition } from '../utils/mime';
import { courseLabel, downloadFileName } from '../utils/download-name';

export async function getAssignments(req: Request, res: Response) {
  try {
    const assignments = await assignmentsService.getAssignments(
      req.params.lessonId as string, req.user!.userId, req.user!.role
    );
    res.json({ success: true, data: { assignments } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function createAssignment(req: Request, res: Response) {
  try {
    const assignment = await assignmentsService.createAssignment(req.params.lessonId as string, req.body);
    res.status(201).json({ success: true, data: { assignment } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function updateAssignment(req: Request, res: Response) {
  try {
    const assignment = await assignmentsService.updateAssignment(req.params.id as string, req.body);
    res.json({ success: true, data: { assignment } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function deleteAssignment(req: Request, res: Response) {
  try {
    await assignmentsService.deleteAssignment(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function downloadImportTemplate(req: Request, res: Response) {
  try {
    const buffer = await assignmentsService.buildAssignmentsTemplate(req.params.id as string);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const name = downloadFileName(['תבנית מטלות', await courseLabel(req.params.id as string)], 'xlsx');
    res.setHeader('Content-Disposition', contentDisposition(name, 'attachment'));
    res.send(buffer);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function importAssignments(req: Request, res: Response) {
  try {
    const result = await assignmentsService.importAssignments(req.file!.buffer, req.params.id as string);
    res.json({ success: true, data: result });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function getSubmissions(req: Request, res: Response) {
  try {
    const data = await assignmentsService.getAssignmentSubmissions(req.params.id as string, req.user!.userId);
    res.json({ success: true, data });
  } catch (err: any) {
    sendError(res, err);
  }
}

