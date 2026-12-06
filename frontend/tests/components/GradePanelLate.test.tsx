import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GradePanel } from '@/components/lesson/GradePanel';
import { ToastProvider } from '@/components/ui/toast';
import { renderWithProviders } from '../utils/render';
import type { AssignmentDTO, SubmissionDTO } from '@/types';

vi.mock('@/api/submissions.api', () => ({ submissionsApi: { setLate: vi.fn() } }));
import { submissionsApi } from '@/api/submissions.api';
const setLate = submissionsApi.setLate as unknown as ReturnType<typeof vi.fn>;

const assignment = { id: 'a1', title: 'תרגיל' } as unknown as AssignmentDTO;
const submission = (over: Partial<SubmissionDTO>) => ({
  id: 'sub1', studentName: 'דינה', studentEmail: 'd@x.com', submittedAt: '2026-10-01T10:00:00Z', isLate: true,
  grade: { submissionScore: 94 }, ...over,
}) as unknown as SubmissionDTO;

const renderPanel = (over: Partial<SubmissionDTO>) =>
  renderWithProviders(<ToastProvider><GradePanel submission={submission(over)} assignment={assignment} /></ToastProvider>);

beforeEach(() => vi.clearAllMocks());

describe('GradePanel - clearing the late mark', () => {
  it('asks before cancelling the lateness, then refreshes the submission score', async () => {
    setLate.mockResolvedValue({ data: { success: true, data: { isLate: false, scoreRecalculated: true, submissionScore: 100 } } });
    renderPanel({});
    await userEvent.click(await screen.findByRole('button', { name: 'ביטול איחור' }));
    expect(setLate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'כן, לבטל איחור' }));
    await waitFor(() => expect(setLate).toHaveBeenCalledWith('sub1', false));
    expect(await screen.findByText('האיחור בוטל וציון ההגשה חושב מחדש')).toBeInTheDocument();
    expect(screen.getByLabelText('ציון הגשה (0-100)')).toHaveValue(100);
  });

  it('backs out without changing anything', async () => {
    renderPanel({});
    await userEvent.click(await screen.findByRole('button', { name: 'ביטול איחור' }));
    await userEvent.click(screen.getByRole('button', { name: 'לא' }));
    expect(setLate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'ביטול איחור' })).toBeInTheDocument();
  });

  it('offers to put the late mark back once it was cleared', async () => {
    setLate.mockResolvedValue({ data: { success: true, data: { isLate: true, scoreRecalculated: false, submissionScore: 90 } } });
    renderPanel({ isLate: false, lateCancelled: true });
    await userEvent.click(await screen.findByRole('button', { name: 'החזרת סימון איחור' }));
    await waitFor(() => expect(setLate).toHaveBeenCalledWith('sub1', true));
  });

  it('shows nothing for a submission that was on time', async () => {
    renderPanel({ isLate: false });
    await screen.findByText('שמור ציון');
    expect(screen.queryByRole('button', { name: 'ביטול איחור' })).not.toBeInTheDocument();
  });
});
