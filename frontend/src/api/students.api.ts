import api from './axios';
import type { StudentSummary } from '@/types';
import type { AttendanceStatus } from './attendance.api';

export interface StudentSearchResult {
  id: string;
  name: string;
  email: string;
  groupNames: string[];
}

/** One row of the teacher's students page. */
export interface StudentOverview {
  id: string;
  name: string;
  email: string;
  githubUsername: string | null;
  groupNames: string[];
  assignments: { total: number; submitted: number; late: number; missing: number };
  averageContentScore: number | null;
  attendance: { present: number; absent: number; partial: number; rate: number | null };
  unreadMessages: number;
}

export interface StudentProfile {
  student: {
    id: string;
    name: string;
    email: string;
    githubUsername: string | null;
    createdAt: string;
    emailVerified: boolean;
    groupNames: string[];
    /** The groups she is in, for linking and for filtering a report to hers. */
    groups: Array<{ id: string; name: string }>;
    /** The courses her work or attendance come from. */
    courses: Array<{ id: string; name: string }>;
    extraCourses: { id: string; name: string }[];
    extraLessons: { id: string; name: string }[];
  };
  work: Array<{
    assignmentId: string;
    title: string;
    lessonId: string;
    lessonTopic: string;
    courseId: string;
    courseName: string;
    deadline: string | null;
    overdue: boolean;
    hidden: boolean;
    optional: boolean;
    submission: {
      id: string;
      submittedAt: string;
      isLate: boolean;
      githubUrl: string | null;
      fileName: string | null;
      aiStatus: string;
      submissionScore: number | null;
      contentScore: number | null;
      contentApproved: boolean;
    } | null;
  }>;
  attendance: Array<{
    courseId: string;
    courseName: string;
    summary: { present: number; absent: number; partial: number; sessions: number; rate: number | null };
    sessions: Array<{ id: string; date: string; title: string | null; status: AttendanceStatus | null; note: string | null }>;
  }>;
  quizzes: Array<{
    quizId: string;
    lessonId: string;
    courseId: string;
    lessonTopic: string;
    courseName: string;
    officialScore: number | null;
    bestScore: number;
    attempts: number;
    takenAt: string;
  }>;
  messages: Array<{
    id: string;
    subject: string | null;
    assignmentTitle: string | null;
    lastAt: string;
    lastFromTeacher: boolean;
    preview: string;
    unread: number;
    entries: number;
  }>;
}

/** The students active in the last few minutes. */
export interface OnlineStudents {
  count: number;
  windowMinutes: number;
  students: { id: string; name: string; lastSeenAt: string }[];
}

export const studentsApi = {
  findByEmail: (email: string) =>
    api.get<{ success: true; data: { student: StudentSummary | null } }>('/students', { params: { email } }),
  search: (query: string) =>
    api.get<{ success: true; data: { students: StudentSearchResult[] } }>('/students', { params: { search: query } }),
  /** A student with no group, for private lessons or a single course. */
  create: (data: { name: string; email: string; githubUsername?: string }) =>
    api.post<{ success: true; data: { student: StudentSummary } }>('/students', data),
  online: () =>
    api.get<{ success: true; data: OnlineStudents }>('/students/online'),
  overview: () =>
    api.get<{ success: true; data: { students: StudentOverview[] } }>('/students/overview'),
  profile: (id: string) =>
    api.get<{ success: true; data: StudentProfile }>(`/students/${id}/profile`),
  /** Edits any student, in a group or not. An empty githubUsername clears it. */
  update: (id: string, data: { name: string; email: string; githubUsername: string }) =>
    api.put<{ success: true; data: { student: StudentSummary } }>(`/students/${id}`, data),
  /** Resets her password to the default and emails her; she must choose a new one at her next sign-in. */
  resetPassword: (id: string) =>
    api.post(`/students/${id}/reset-password`),
  /** Deletes the student's account with all her work — not just a group membership. */
  delete: (id: string) =>
    api.delete(`/students/${id}`),
};
