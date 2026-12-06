import { Request, Response } from 'express';
import * as studentsService from '../services/students.service';
import { getOnlineStudents } from '../services/session.service';
import { createStudentAccount, deleteStudentAccount, resetStudentPasswordById, updateStudentAccount } from '../services/groups.service';
import { sendError } from '../utils/http';

export async function findByEmail(req: Request, res: Response) {
  try {
    const email = (req.query.email as string | undefined)?.trim();
    if (!email) { res.status(400).json({ success: false, error: 'יש להזין כתובת מייל' }); return; }
    const student = await studentsService.findStudentByEmail(email);
    res.json({ success: true, data: { student } });
  } catch (err: any) {
    sendError(res, err);
  }
}

/** A student outside any group — let into single lessons or courses by the teacher. */
export async function createStudent(req: Request, res: Response) {
  try {
    const { name, email, githubUsername } = req.body ?? {};
    const student = await createStudentAccount({ name: String(name ?? ''), email: String(email ?? ''), githubUsername });
    res.status(201).json({
      success: true,
      data: { student: { id: student.id, name: student.name, email: student.email, githubUsername: student.githubUsername } },
    });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function searchStudents(req: Request, res: Response) {
  try {
    const students = await studentsService.searchStudents(req.query.search as string | undefined);
    res.json({ success: true, data: { students } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function overview(_req: Request, res: Response) {
  try {
    const students = await studentsService.getStudentsOverview();
    res.json({ success: true, data: { students } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function online(_req: Request, res: Response) {
  try {
    res.json({ success: true, data: await getOnlineStudents() });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function profile(req: Request, res: Response) {
  try {
    const profile = await studentsService.getStudentProfile(req.params.id as string);
    res.json({ success: true, data: profile });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function updateStudent(req: Request, res: Response) {
  try {
    const { name, email, githubUsername } = req.body ?? {};
    const student = await updateStudentAccount(req.params.id as string, { name, email, githubUsername });
    res.json({ success: true, data: { student } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function resetPassword(req: Request, res: Response) {
  try {
    await resetStudentPasswordById(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function deleteStudent(req: Request, res: Response) {
  try {
    await deleteStudentAccount(req.params.id as string);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}
