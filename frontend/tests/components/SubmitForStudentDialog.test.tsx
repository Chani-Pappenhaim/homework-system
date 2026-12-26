import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubmitForStudentDialog } from '@/components/lesson/SubmitForStudentDialog';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/assignments.api', () => ({ assignmentsApi: { students: vi.fn(), submitForStudent: vi.fn() } }));
import { assignmentsApi } from '@/api/assignments.api';
const students = assignmentsApi.students as unknown as ReturnType<typeof vi.fn>;
const submitForStudent = assignmentsApi.submitForStudent as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  students.mockResolvedValue({ data: { success: true, data: { students: [
    { id: 's1', name: 'דינה', email: 'd@x.com', submitted: false },
    { id: 's2', name: 'רחל', email: 'r@x.com', submitted: true },
  ] } } });
});

describe('SubmitForStudentDialog', () => {
  it("submits a student's repo, marked late when the teacher says so", async () => {
    submitForStudent.mockResolvedValue({ data: { success: true, data: { submission: { id: 'new' } } } });
    const onSubmitted = vi.fn();
    renderWithProviders(<SubmitForStudentDialog assignmentId="a1" open onOpenChange={() => {}} onSubmitted={onSubmitted} />);
    const submit = screen.getByRole('button', { name: 'הגשה' });
    expect(submit).toBeDisabled();
    await userEvent.selectOptions(await screen.findByRole('combobox'), await screen.findByRole('option', { name: 'דינה' }));
    await userEvent.type(screen.getByPlaceholderText('https://github.com/user/repo'), 'hw1');
    await userEvent.click(screen.getByLabelText('לסמן כהגשה באיחור'));
    await userEvent.click(submit);
    await waitFor(() => expect(submitForStudent).toHaveBeenCalledWith('a1', { studentId: 's1', isLate: true, showToStudent: false, repo: 'hw1' }));
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith('new'));
  });

  it('says a new submission replaces the one a student already has', async () => {
    renderWithProviders(<SubmitForStudentDialog assignmentId="a1" open onOpenChange={() => {}} />);
    await userEvent.selectOptions(await screen.findByRole('combobox'), await screen.findByRole('option', { name: 'רחל (כבר הגישה)' }));
    expect(screen.getByText('ההגשה החדשה תחליף את ההגשה הקיימת שלה.')).toBeInTheDocument();
  });
});

describe("SubmitForStudentDialog - the assignment's own rules", () => {
  it('offers only the file upload, of the allowed types, when the assignment takes only files', async () => {
    renderWithProviders(
      <SubmitForStudentDialog assignmentId="a1" rules={{ allowGithub: false, allowFile: true, allowedTypes: ['pdf'] }} open onOpenChange={() => {}} />,
    );
    await screen.findByRole('combobox');
    expect(screen.queryByRole('button', { name: 'קישור ל-GitHub' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('https://github.com/user/repo')).not.toBeInTheDocument();
    expect(screen.getByText('קבצים מורשים: pdf')).toBeInTheDocument();
  });

  it("names the student's own GitHub account, and says when she has none", async () => {
    students.mockResolvedValue({ data: { success: true, data: { students: [
      { id: 's1', name: 'דינה', email: 'd@x.com', githubUsername: 'dina', submitted: false },
      { id: 's2', name: 'רחל', email: 'r@x.com', githubUsername: null, submitted: false },
    ] } } });
    renderWithProviders(<SubmitForStudentDialog assignmentId="a1" rules={{ allowGithub: true, allowFile: false }} open onOpenChange={() => {}} />);
    await userEvent.selectOptions(await screen.findByRole('combobox'), await screen.findByRole('option', { name: 'דינה' }));
    expect(screen.getByText('github.com/dina')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'קובץ' })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox'), screen.getByRole('option', { name: 'רחל' }));
    expect(screen.getByText(/לתלמידה לא מוגדר שם משתמש GitHub/)).toBeInTheDocument();
  });
});
