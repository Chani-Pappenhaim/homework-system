import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LessonAccessPanel } from '@/components/lesson/LessonAccessPanel';
import { CourseAccessPanel } from '@/components/lesson/CourseAccessPanel';
import { ToastProvider } from '@/components/ui/toast';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/lessons.api', () => ({
  lessonsApi: { getAccess: vi.fn(), grantAccess: vi.fn(), grantAccessBulk: vi.fn(), revokeAccess: vi.fn() },
}));
vi.mock('@/api/courses.api', () => ({
  coursesApi: { getAccess: vi.fn(), grantAccess: vi.fn(), grantAccessBulk: vi.fn(), revokeAccess: vi.fn() },
}));
vi.mock('@/api/groups.api', () => ({ groupsApi: { list: vi.fn() } }));
vi.mock('@/api/students.api', () => ({ studentsApi: { search: vi.fn(), create: vi.fn() } }));

import { lessonsApi } from '@/api/lessons.api';
import { coursesApi } from '@/api/courses.api';
import { groupsApi } from '@/api/groups.api';

const fn = (f: unknown) => f as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  for (const api of [lessonsApi, coursesApi]) {
    fn(api.getAccess).mockResolvedValue({ data: { data: { students: [{ id: 's1', name: 'רחל', email: '123@x.com' }] } } });
    fn(api.grantAccessBulk).mockResolvedValue({ data: { data: { granted: 2, notFound: [] } } });
    fn(api.revokeAccess).mockResolvedValue({});
  }
  fn(groupsApi.list).mockResolvedValue({ data: { data: { groups: [
    { id: 'g2', name: 'קבוצה 10' }, { id: 'g1', name: 'קבוצה 2' },
  ] } } });
});

const renderLesson = () => renderWithProviders(<ToastProvider><LessonAccessPanel lessonId="l1" /></ToastProvider>);
const renderCourse = () => renderWithProviders(<ToastProvider><CourseAccessPanel courseId="c1" /></ToastProvider>);

describe('special permission panels', () => {
  it('offer the same three ways to grant for a lesson and for a course', async () => {
    const lesson = renderLesson();
    expect(await screen.findByRole('heading', { name: 'הרשאה מיוחדת לשיעור' })).toBeInTheDocument();
    for (const name of ['תלמידה בודדת', 'קבוצה שלמה', 'קובץ מיילים']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    lesson.unmount();

    renderCourse();
    expect(await screen.findByRole('heading', { name: 'הרשאה מיוחדת לקורס' })).toBeInTheDocument();
    for (const name of ['תלמידה בודדת', 'קבוצה שלמה', 'קובץ מיילים']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('shows who already has the permission, the email always left-to-right', async () => {
    renderLesson();
    expect(await screen.findByText('רחל')).toBeInTheDocument();
    expect(screen.getByText('123@x.com')).toHaveAttribute('dir', 'ltr');
  });

  it('revokes through the scope that owns the panel', async () => {
    renderCourse();
    await userEvent.click(await screen.findByRole('button', { name: 'ביטול ההרשאה של רחל' }));
    await waitFor(() => expect(coursesApi.revokeAccess).toHaveBeenCalledWith('c1', 's1'));
    expect(lessonsApi.revokeAccess).not.toHaveBeenCalled();
  });

  it('grants a whole group to a course, listing the groups sorted naturally', async () => {
    renderCourse();
    await userEvent.click(await screen.findByRole('button', { name: 'קבוצה שלמה' }));
    const select = await screen.findByRole('combobox', { name: 'קבוצה' });
    await waitFor(() => expect(screen.getAllByRole('option').length).toBe(3));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['בחרי קבוצה...', 'קבוצה 2', 'קבוצה 10']);

    await userEvent.selectOptions(select, 'g1');
    await userEvent.click(screen.getByRole('button', { name: /הענק לכל הקבוצה/ }));
    await waitFor(() => expect(coursesApi.grantAccessBulk).toHaveBeenCalledWith('c1', { groupId: 'g1' }));
    expect(lessonsApi.grantAccessBulk).not.toHaveBeenCalled();
  });

  it('reads a file of emails through the styled picker and grants them all', async () => {
    renderLesson();
    await userEvent.click(await screen.findByRole('button', { name: 'קובץ מיילים' }));
    expect(screen.getByRole('button', { name: /בחירת קובץ/ })).toBeInTheDocument();
    expect(screen.getByText('לא נבחר קובץ')).toBeInTheDocument();

    const file = new File(['a@x.com\nb@x.com\njunk'], 'emails.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('a@x.com\nb@x.com\njunk') });
    fireEvent.change(screen.getByTestId('file-picker-input'), { target: { files: [file] } });

    expect(await screen.findByText('emails.csv')).toBeInTheDocument();
    expect(await screen.findByText(/נמצאו 2 כתובות מייל/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /הענק הרשאה לכולן/ }));
    await waitFor(() => expect(lessonsApi.grantAccessBulk).toHaveBeenCalledWith('l1', { emails: ['a@x.com', 'b@x.com'] }));
  });

  it('offers to create a student for each email the file did not match', async () => {
    fn(lessonsApi.grantAccessBulk).mockResolvedValue({ data: { data: { granted: 0, notFound: ['new@x.com'] } } });
    renderLesson();
    await userEvent.click(await screen.findByRole('button', { name: 'קובץ מיילים' }));
    const file = new File(['new@x.com'], 'e.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('new@x.com') });
    fireEvent.change(screen.getByTestId('file-picker-input'), { target: { files: [file] } });
    await userEvent.click(await screen.findByRole('button', { name: /הענק הרשאה לכולן/ }));
    expect(await screen.findByText('new@x.com')).toHaveAttribute('dir', 'ltr');
    await userEvent.click(screen.getByRole('button', { name: 'להוסיף כתלמידה חדשה?' }));
    expect(await screen.findByLabelText('אימייל')).toHaveValue('new@x.com');
  });
});
