import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuizEditorSection } from '@/components/teacher/QuizEditorSection';

vi.mock('@/components/teacher/QuizPanel', () => ({ default: () => <div>עורך השאלות</div> }));

const TOGGLE = 'תוכן החידון ועריכת השאלות';
const renderSection = (quizExists: boolean) =>
  render(<QuizEditorSection lessonId="l1" hasContent hasFiles={false} quizExists={quizExists} />);

describe('QuizEditorSection', () => {
  it('starts folded once the lesson has a quiz, still mounted so nothing is lost', () => {
    renderSection(true);
    expect(screen.getByRole('button', { name: TOGGLE })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('עורך השאלות')).not.toBeVisible();
  });

  it('starts open while there is no quiz, where creating one is the point', () => {
    renderSection(false);
    expect(screen.getByRole('button', { name: TOGGLE })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('עורך השאלות')).toBeVisible();
  });

  it('opens and folds on demand', async () => {
    renderSection(true);
    const toggle = screen.getByRole('button', { name: TOGGLE });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('עורך השאלות')).toBeVisible();
    await userEvent.click(toggle);
    expect(screen.getByText('עורך השאלות')).not.toBeVisible();
  });
});
