import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeacherQuizPage from '@/pages/teacher/QuizPage';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/lessons.api', () => ({ lessonsApi: { get: vi.fn() } }));
vi.mock('@/api/quizzes.api', () => ({ quizzesApi: { results: vi.fn() } }));
vi.mock('@/components/teacher/QuizPanel', () => ({ default: () => <div>עורך השאלות</div> }));
vi.mock('@/components/teacher/QuizDashboard', () => ({ default: () => <div>תוצאות הכיתה</div> }));
import { lessonsApi } from '@/api/lessons.api';
import { quizzesApi } from '@/api/quizzes.api';

beforeEach(() => {
  vi.clearAllMocks();
  (lessonsApi.get as any).mockResolvedValue({ data: { data: { lesson: { id: 'l1', topic: 'React', contentMd: 'x', files: [] } } } });
  (quizzesApi.results as any).mockResolvedValue({ data: { data: { quiz: {}, summary: {}, questions: [], results: [] } } });
});

const render = () => renderWithProviders(<TeacherQuizPage />, { initialEntries: ['/teacher/quiz/l1'], path: '/teacher/quiz/:lessonId' });

describe('TeacherQuizPage', () => {
  it('shows the class results above the question editor', async () => {
    render();
    const results = await screen.findByText('תוצאות הכיתה');
    const editor = screen.getByText('עורך השאלות');
    expect(results.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('folds the editor away without unmounting it, and opens it again', async () => {
    render();
    const toggle = await screen.findByRole('button', { name: 'תוכן החידון ועריכת השאלות' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('עורך השאלות', { selector: 'div' })).not.toBeVisible();
    await userEvent.click(toggle);
    await waitFor(() => expect(screen.getByText('עורך השאלות')).toBeVisible());
  });
});
