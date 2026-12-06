import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GradePanel } from '@/components/lesson/GradePanel';
import { ToastProvider } from '@/components/ui/toast';
import { renderWithProviders } from '../utils/render';
import type { AssignmentDTO, SubmissionDTO } from '@/types';

vi.mock('@/api/grades.api', () => ({ gradesApi: { grade: vi.fn() } }));
vi.mock('@/api/submissions.api', () => ({
  submissionsApi: {
    approveContent: vi.fn(), approveAi: vi.fn(), unapproveContent: vi.fn(), restoreAiScore: vi.fn(),
  },
}));
vi.mock('@/hooks/useAiAvailability', () => ({
  AI_AVAILABILITY_QUERY_KEY: ['ai-availability'],
  useAiAvailability: () => ({ available: true, message: '' }),
}));
import { gradesApi } from '@/api/grades.api';
import { submissionsApi } from '@/api/submissions.api';
const grade = gradesApi.grade as unknown as ReturnType<typeof vi.fn>;
const approveContent = submissionsApi.approveContent as unknown as ReturnType<typeof vi.fn>;
const approveAi = submissionsApi.approveAi as unknown as ReturnType<typeof vi.fn>;
const restoreAiScore = submissionsApi.restoreAiScore as unknown as ReturnType<typeof vi.fn>;

const assignment = { id: 'a1', title: 'תרגיל', type: 'CODE' } as unknown as AssignmentDTO;
const reviewed = (over: object = {}) => ({
  id: 'sub1', studentName: 'דינה', studentEmail: 'd@x.com', submittedAt: '2026-10-01T10:00:00Z', isLate: false,
  githubUrl: 'https://github.com/u/r',
  aiStatus: 'done', aiScore: 60, aiApproved: false, aiVerbalReview: 'הערה ערוכה', aiCodeReview: null,
  grade: { contentScore: 90, feedback: 'יפה', contentApproved: false },
  ...over,
}) as unknown as SubmissionDTO;

const renderPanel = (submission = reviewed()) =>
  renderWithProviders(<ToastProvider><GradePanel submission={submission} assignment={assignment} /></ToastProvider>);

const AI_APPROVE = 'אשרי ציון AI לתלמידה';
const SAVE_APPROVE = 'שמרי ואשרי לתלמידה';

beforeEach(() => vi.clearAllMocks());

describe('GradePanel - approving from either button', () => {
  it('after "save and approve", the AI approve button is gone and so is the approve button', async () => {
    grade.mockResolvedValue({});
    approveContent.mockResolvedValue({});
    renderPanel();
    expect(screen.getByRole('button', { name: AI_APPROVE })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: SAVE_APPROVE }));

    await waitFor(() => expect(screen.queryByRole('button', { name: AI_APPROVE })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: SAVE_APPROVE })).not.toBeInTheDocument();
    expect(screen.getByText('אושר לתלמידה')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'הסתירי את הציון מהתלמידה' })).toBeInTheDocument();
  });

  it('after approving the AI score, "save and approve" is gone too', async () => {
    approveAi.mockResolvedValue({});
    renderPanel();

    await userEvent.click(screen.getByRole('button', { name: AI_APPROVE }));

    await waitFor(() => expect(screen.queryByRole('button', { name: SAVE_APPROVE })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: AI_APPROVE })).not.toBeInTheDocument();
  });

  it('while one approval is in flight neither approve button can be pressed again', async () => {
    let finish!: () => void;
    approveAi.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    renderPanel();

    await userEvent.click(screen.getByRole('button', { name: AI_APPROVE }));

    expect(screen.getByRole('button', { name: SAVE_APPROVE })).toBeDisabled();
    expect(screen.getByRole('button', { name: AI_APPROVE })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: AI_APPROVE }));
    expect(approveAi).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByRole('button', { name: SAVE_APPROVE })).not.toBeInTheDocument());
  });

  it('a grade already published shows no approve buttons at all', () => {
    renderPanel(reviewed({ grade: { contentScore: 90, contentApproved: true } }));
    expect(screen.queryByRole('button', { name: AI_APPROVE })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SAVE_APPROVE })).not.toBeInTheDocument();
  });
});

describe('GradePanel - back to the AI review', () => {
  it('shows the score and comments the server restored, and puts the AI score in the grade form', async () => {
    restoreAiScore.mockResolvedValue({
      data: { data: { submission: { aiScore: 88, aiVerbalReview: 'הערה מקורית', aiCodeReview: null } } },
    });
    renderPanel();
    expect(screen.getByText(/בדיקת AI - ציון: 60/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'החזירי לציון AI' }));

    expect(await screen.findByText(/בדיקת AI - ציון: 88/)).toBeInTheDocument();
    expect(screen.getByText('הערה מקורית')).toBeInTheDocument();
    expect(screen.queryByText('הערה ערוכה')).not.toBeInTheDocument();
    expect(screen.getByLabelText('ציון תוכן (0-100)')).toHaveValue(88);
  });

  it('tells her when restoring failed', async () => {
    restoreAiScore.mockRejectedValue(new Error('network'));
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'החזירי לציון AI' }));
    expect(await screen.findByText('ההחזרה לציון ה-AI נכשלה')).toBeInTheDocument();
  });
});
