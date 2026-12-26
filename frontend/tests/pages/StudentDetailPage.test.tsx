import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StudentDetailPage from '@/pages/teacher/StudentDetailPage';
import { ToastProvider } from '@/components/ui/toast';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/students.api', () => ({
  studentsApi: { profile: vi.fn(), resetPassword: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
import { studentsApi } from '@/api/students.api';
const profile = studentsApi.profile as unknown as ReturnType<typeof vi.fn>;
const resetPassword = studentsApi.resetPassword as unknown as ReturnType<typeof vi.fn>;

const data = {
  student: {
    id: 's1', name: 'רחל כהן', email: 'r@x.com', githubUsername: null, createdAt: '2026-01-01', emailVerified: true,
    groupNames: ['סמינר א'], groups: [{ id: 'g1', name: 'סמינר א' }], courses: [{ id: 'c1', name: 'ריאקט' }],
    extraCourses: [], extraLessons: [],
  },
  work: [{
    assignmentId: 'a1', title: 'תרגיל מערכים', lessonId: 'l1', lessonTopic: 'מערכים', courseId: 'c1', courseName: 'ריאקט',
    deadline: null, overdue: false, hidden: false, optional: false, submission: null,
  }],
  attendance: [{
    courseId: 'c1', courseName: 'ריאקט', summary: { present: 1, absent: 0, partial: 0, sessions: 1, rate: 100 },
    sessions: [{ id: 'x1', date: '2026-10-01T00:00:00.000Z', title: null, status: 'PRESENT', note: null }],
  }],
  quizzes: [{
    quizId: 'q1', lessonId: 'l2', courseId: 'c1', lessonTopic: 'חידון לולאות', courseName: 'ריאקט',
    officialScore: 90, bestScore: 90, attempts: 1, takenAt: '2026-10-02T00:00:00.000Z',
  }],
  messages: [],
};

function renderPage() {
  return renderWithProviders(<ToastProvider><StudentDetailPage /></ToastProvider>, {
    path: '/teacher/students/:id', initialEntries: ['/teacher/students/s1'],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  profile.mockResolvedValue({ data: { data } });
});

describe('Teacher student page - links', () => {
  it('links the assignment, lesson, course, group, attendance and quiz to their own pages', async () => {
    renderPage();
    const assignment = await screen.findByRole('link', { name: 'תרגיל מערכים' });
    expect(assignment).toHaveAttribute('href', '/teacher/lessons/l1?tab=assignments&assignmentId=a1');
    expect(screen.getByRole('link', { name: 'מערכים' })).toHaveAttribute('href', '/teacher/lessons/l1');
    expect(screen.getByRole('link', { name: 'סמינר א' })).toHaveAttribute('href', '/teacher/groups/g1');
    expect(screen.getByRole('link', { name: 'חידון לולאות' })).toHaveAttribute('href', '/teacher/lessons/l2?tab=quiz');

    const courseLinks = screen.getAllByRole('link', { name: 'ריאקט' }).map((a) => a.getAttribute('href'));
    expect(courseLinks).toContain('/teacher/courses/c1?tab=attendance');
    expect(courseLinks.filter((h) => h === '/teacher/courses/c1')).toHaveLength(2);
  });
});

describe('Teacher student page - resetting her password', () => {
  it('asks first, then resets and confirms', async () => {
    resetPassword.mockResolvedValue({ data: { success: true } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /איפוס סיסמא/ }));
    expect(resetPassword).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/לאפס את הסיסמא של רחל כהן/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'איפוס' }));

    await waitFor(() => expect(resetPassword).toHaveBeenCalledWith('s1'));
    expect(await screen.findByText('הסיסמא אופסה ל-12345678')).toBeInTheDocument();
  });

  it('cancelling the question resets nothing', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /איפוס סיסמא/ }));
    await userEvent.keyboard('{Escape}');
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('shows the server message when the reset fails', async () => {
    resetPassword.mockRejectedValue({ response: { data: { error: 'התלמידה לא נמצאה' } } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /איפוס סיסמא/ }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'איפוס' }));
    expect(await screen.findByText('התלמידה לא נמצאה')).toBeInTheDocument();
  });
});

describe('Teacher student page - courses and lessons she was let into', () => {
  it('links each to its own page, like her group', async () => {
    profile.mockResolvedValue({ data: { data: { ...data, student: {
      ...data.student, extraCourses: [{ id: 'c9', name: 'קורס נוסף' }], extraLessons: [{ id: 'l9', name: 'שיעור נוסף' }],
    } } } });
    renderPage();
    expect(await screen.findByRole('link', { name: 'קורס נוסף' })).toHaveAttribute('href', '/teacher/courses/c9');
    expect(screen.getByRole('link', { name: 'שיעור נוסף' })).toHaveAttribute('href', '/teacher/lessons/l9');
  });
});
