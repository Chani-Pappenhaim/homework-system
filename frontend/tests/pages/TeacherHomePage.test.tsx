import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeacherHomePage from '@/pages/teacher/HomePage';
import { renderWithProviders, setAuthUser } from '../utils/render';

const navigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('@/api/groups.api', () => ({ groupsApi: { list: vi.fn() } }));
vi.mock('@/api/courses.api', () => ({ coursesApi: { list: vi.fn() } }));
vi.mock('@/api/grades.api', () => ({ gradesApi: { pending: vi.fn(), report: vi.fn() } }));
vi.mock('@/api/aiUsage.api', () => ({ aiUsageApi: { summary: vi.fn() } }));
vi.mock('@/api/students.api', () => ({ studentsApi: { search: vi.fn(), online: vi.fn() } }));

import { groupsApi } from '@/api/groups.api';
import { coursesApi } from '@/api/courses.api';
import { gradesApi } from '@/api/grades.api';
import { aiUsageApi } from '@/api/aiUsage.api';
import { studentsApi } from '@/api/students.api';
import { submissionPath } from '@/components/lesson/LessonRoute';

const groupsList = groupsApi.list as unknown as ReturnType<typeof vi.fn>;
const coursesList = coursesApi.list as unknown as ReturnType<typeof vi.fn>;
const pending = gradesApi.pending as unknown as ReturnType<typeof vi.fn>;
const report = gradesApi.report as unknown as ReturnType<typeof vi.fn>;
const summary = aiUsageApi.summary as unknown as ReturnType<typeof vi.fn>;
const searchStudents = studentsApi.search as unknown as ReturnType<typeof vi.fn>;
const onlineStudents = studentsApi.online as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  setAuthUser({ name: 'שרה', role: 'ADMIN' });
  groupsList.mockResolvedValue({ data: { data: { groups: [] } } });
  coursesList.mockResolvedValue({ data: { data: { courses: [] } } });
  pending.mockResolvedValue({ data: { data: { count: 0 } } });
  report.mockResolvedValue({ data: { data: { report: [] } } });
  summary.mockResolvedValue({ data: { data: { totalCostUsd: 0 } } });
  searchStudents.mockResolvedValue({ data: { data: { students: [] } } });
  onlineStudents.mockResolvedValue({ data: { data: { count: 0, windowMinutes: 5, students: [] } } });
});

describe('TeacherHomePage', () => {
  it('shows how many students are online and who they are', async () => {
    onlineStudents.mockResolvedValue({
      data: { data: { count: 2, windowMinutes: 5, students: [
        { id: 's1', name: 'רחל', lastSeenAt: '2026-10-31T10:00:00Z' },
        { id: 's2', name: 'לאה', lastSeenAt: '2026-10-31T09:58:00Z' },
      ] } },
    });
    renderWithProviders(<TeacherHomePage />);
    const tile = screen.getByRole('link', { name: /מחוברות עכשיו/ });
    await waitFor(() => expect(tile).toHaveTextContent('2'));
    expect(tile).toHaveAttribute('title', expect.stringContaining('רחל, לאה'));
    expect(tile).toHaveAttribute('href', '/teacher/students');
  });

  it('shows a dash while the online count is unknown', async () => {
    onlineStudents.mockRejectedValue(new Error('offline'));
    renderWithProviders(<TeacherHomePage />);
    expect(screen.getByRole('link', { name: /מחוברות עכשיו/ })).toHaveTextContent('-');
  });

  it('greets the user by name', async () => {
    renderWithProviders(<TeacherHomePage />);
    expect(await screen.findByText(/שלום, שרה/)).toBeInTheDocument();
  });

  // The dashboard shows KPI tiles (counts), not the groups/courses lists themselves.
  it('renders group and course counts and pending grade count', async () => {
    groupsList.mockResolvedValue({ data: { data: { groups: [{ id: 'g1', name: 'קב', year: '2026', studentCount: 3, createdAt: '' }] } } });
    coursesList.mockResolvedValue({ data: { data: { courses: [{ id: 'c1', name: 'קורס', groupName: 'קב', lessonCount: 4, createdAt: '2026-07-01T00:00:00Z', hidden: false, groupId: 'g1' }] } } });
    pending.mockResolvedValue({ data: { data: { count: 5 } } });
    renderWithProviders(<TeacherHomePage />);
    await waitFor(() => expect(screen.getByRole('link', { name: /קבוצות/ })).toHaveTextContent('1'));
    expect(screen.getByRole('link', { name: /קורסים/ })).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: /ממתינות לבדיקה/ })).toHaveTextContent('5');
  });

  it('shows the empty review-queue message when there is nothing pending', async () => {
    renderWithProviders(<TeacherHomePage />);
    expect(await screen.findByText('התור ריק - כל הכבוד')).toBeInTheDocument();
  });

  it('navigates to the groups and courses pages from the KPI tiles', async () => {
    renderWithProviders(<TeacherHomePage />);
    await screen.findByText(/שלום, שרה/);
    expect(screen.getByRole('link', { name: /קבוצות/ })).toHaveAttribute('href', '/teacher/groups');
    expect(screen.getByRole('link', { name: /קורסים/ })).toHaveAttribute('href', '/teacher/courses');
  });

  it('opens the submission itself from a review-queue row, not the grades report', async () => {
    report.mockResolvedValue({ data: { data: { report: [{
      submissionId: 's9', lessonId: 'l3', assignmentId: 'a7', studentId: 'st1', studentName: 'מירי כהן',
      studentEmail: 'miri@x.com', groupName: 'כיתה א', courseName: 'קורס', lessonTopic: 'נושא',
      assignmentTitle: 'תרגיל', submittedAt: '2026-10-20T10:00:00Z', isLate: false,
    }] } } });
    renderWithProviders(<TeacherHomePage />);
    // A real link, so a middle click or ctrl+click opens the submission in a new tab.
    expect(await screen.findByRole('link', { name: 'סקירה' })).toHaveAttribute('href', submissionPath('l3', 'a7', 's9'));
  });

  describe('review-queue status', () => {
    const row = (id: string, name: string, extra: object) => ({
      submissionId: id, lessonId: 'l1', assignmentId: 'a1', studentId: id, studentName: name,
      studentEmail: `${id}@x.com`, groupName: 'כיתה א', courseName: 'קורס', lessonTopic: 'נושא',
      assignmentTitle: 'תרגיל', submittedAt: '2026-10-20T10:00:00Z', isLate: false,
      submissionScore: 100, contentScore: null, ...extra,
    });

    it('says "נבדק AI" only for a submission an AI review actually checked', async () => {
      report.mockResolvedValue({ data: { data: { report: [
        row('s1', 'מירי כהן', { aiReviewed: true }),
        row('s2', 'דינה לוי', { aiReviewed: false }),
      ] } } });
      renderWithProviders(<TeacherHomePage />);
      await screen.findByText('מירי כהן');
      expect(screen.getAllByText('נבדק AI')).toHaveLength(1);
      expect(screen.getAllByText('ממתין')).toHaveLength(1);
    });

    it('shows a submission with an automatic submission score but no AI review as waiting', async () => {
      report.mockResolvedValue({ data: { data: { report: [row('s1', 'מירי כהן', {})] } } });
      renderWithProviders(<TeacherHomePage />);
      await screen.findByText('מירי כהן');
      expect(screen.queryByText('נבדק AI')).not.toBeInTheDocument();
      expect(screen.getByText('ממתין')).toBeInTheDocument();
    });
  });

  describe('top search', () => {
    it('finds a student who has nothing waiting for a grade, and opens her page', async () => {
      searchStudents.mockResolvedValue({ data: { data: { students: [
        { id: 'st1', name: 'מירי כהן', email: 'miri@x.com', groupNames: ['כיתה א'] },
      ] } } });
      renderWithProviders(<TeacherHomePage />, { initialEntries: [`/teacher?q=${encodeURIComponent('מירי')}`] });
      const result = await screen.findByRole('link', { name: /מירי כהן/ });
      expect(searchStudents).toHaveBeenCalledWith('מירי');
      expect(result).toHaveTextContent('כיתה א');
      expect(result).toHaveAttribute('href', '/teacher/students/st1');
    });

    it('says when no student matches', async () => {
      renderWithProviders(<TeacherHomePage />, { initialEntries: [`/teacher?q=${encodeURIComponent('אין כזו')}`] });
      expect(await screen.findByText('לא נמצאה תלמידה בשם או במייל "אין כזו"')).toBeInTheDocument();
    });

    it('does not search the directory for a single letter or an empty box', async () => {
      renderWithProviders(<TeacherHomePage />, { initialEntries: [`/teacher?q=${encodeURIComponent('מ')}`] });
      expect(await screen.findByText(/שלום, שרה/)).toBeInTheDocument();
      expect(searchStudents).not.toHaveBeenCalled();
      expect(screen.queryByRole('region', { name: 'תלמידות שנמצאו' })).not.toBeInTheDocument();
    });
  });
});

describe('TeacherHomePage - the student guide', () => {
  it('lets the teacher download the guide she sends to her students', () => {
    renderWithProviders(<TeacherHomePage />);
    const link = screen.getByRole('link', { name: /הורדת מדריך לתלמידה/ });
    expect(link).toHaveAttribute('href', '/student-guide.docx');
    expect(link).toHaveAttribute('download', 'מדריך לתלמידה.docx');
  });
});
