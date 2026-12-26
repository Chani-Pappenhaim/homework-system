import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StudentCourseDetailPage from '@/pages/student/CourseDetailPage';
import { renderWithProviders } from '../utils/render';

const navigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('@/api/courses.api', () => ({ coursesApi: { get: vi.fn() } }));
import { coursesApi } from '@/api/courses.api';
const getCourse = coursesApi.get as unknown as ReturnType<typeof vi.fn>;

const course = {
  id: 'c1', name: 'קורס פייתון', groupName: 'קבוצה א', year: '2026', description: 'תיאור',
  hidden: false, groupId: 'g1', lessonCount: 2, createdAt: '',
  lessons: [{ id: 'l1', topic: 'a', hidden: false, order: 0 }, { id: 'l2', topic: 'b', hidden: false, order: 1 }],
  links: [{ id: 'lk1', label: 'מדריך', url: 'https://x.com', order: 0 }],
  files: [{ id: 'f1', name: 'סילבוס.pdf', url: 'https://x.com/f', uploadedAt: '' }],
};

function renderPage() {
  return renderWithProviders(<StudentCourseDetailPage />, {
    path: '/student/courses/:id',
    initialEntries: ['/student/courses/c1'],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getCourse.mockResolvedValue({ data: { data: { course } } });
});

describe('StudentCourseDetailPage', () => {
  it('renders the course name, links and files', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'קורס פייתון' })).toBeInTheDocument();
    expect(screen.getByText('מדריך')).toBeInTheDocument();
    expect(screen.getByText('סילבוס.pdf')).toBeInTheDocument();
  });

  it('links each lesson bubble to its page', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'קורס פייתון' });
    expect(screen.getByRole('link', { name: /^2\s*b$/ })).toHaveAttribute('href', '/student/courses/c1/lessons/2-b');
  });

  it('shows a not-found message when the course is missing', async () => {
    getCourse.mockResolvedValue({ data: { data: { course: null } } });
    renderPage();
    expect(await screen.findByText('קורס לא נמצא')).toBeInTheDocument();
  });
});

describe('StudentCourseDetailPage - progress', () => {
  it('counts only the lessons open to her when she was let into some of them', async () => {
    getCourse.mockResolvedValue({ data: { data: { course: { ...course, lessons: [
      { id: 'l1', topic: 'a', hidden: false, order: 0, completed: true },
      { id: 'l2', topic: 'b', hidden: false, order: 1, completed: true },
      ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, topic: `נעול ${i}`, hidden: false, order: i + 2, locked: true })),
    ] } } } });
    renderPage();
    expect(await screen.findByText('2/2 · 100%')).toBeInTheDocument();
  });
});
