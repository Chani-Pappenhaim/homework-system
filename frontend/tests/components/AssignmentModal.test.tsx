import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/assignments.api', () => ({
  assignmentsApi: { create: vi.fn(), update: vi.fn() },
}));

import { assignmentsApi } from '@/api/assignments.api';
import { AssignmentModal, defaultDeadline } from '@/components/lesson/AssignmentModal';
import { ToastProvider } from '@/components/ui/toast';

const create = assignmentsApi.create as unknown as ReturnType<typeof vi.fn>;
const update = assignmentsApi.update as unknown as ReturnType<typeof vi.fn>;

const lessonFiles = [
  { id: 'f1', lessonId: 'l1', name: 'מצגת.pdf', url: 'u1', uploadedAt: '2026-01-01' },
  { id: 'f2', lessonId: 'l1', name: 'דוגמה.js', url: 'u2', uploadedAt: '2026-01-02', hidden: true },
] as never[];

function renderModal(
  value: Parameters<typeof AssignmentModal>[0]['value'], lessonDate = '2099-09-01T00:00:00.000Z', files = lessonFiles,
) {
  return renderWithProviders(
    <ToastProvider>
      <AssignmentModal lessonId="l1" lessonDate={lessonDate} lessonFiles={files} value={value} onClose={() => {}} />
    </ToastProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  create.mockResolvedValue({});
  update.mockResolvedValue({});
});

describe('defaultDeadline', () => {
  it('lands a week after the lesson, at the end of the day', () => {
    expect(defaultDeadline('2026-09-01T00:00:00.000Z', new Date(2026, 7, 20))).toBe('2026-09-08T23:59');
  });

  it("counts from today for a past lesson whose week is already over", () => {
    expect(defaultDeadline('2026-09-01T00:00:00.000Z', new Date(2026, 9, 14, 10, 0))).toBe('2026-10-21T23:59');
  });
});

describe('AssignmentModal', () => {
  it('pre-fills a new assignment with a deadline a week after the lesson', () => {
    renderModal('new');
    expect(screen.getByLabelText('מועד אחרון')).toHaveValue('2099-09-08T23:59');
  });

  it('will not save without a description', async () => {
    renderModal('new');
    await userEvent.type(screen.getByLabelText('כותרת המטלה'), 'פרויקט');
    const save = screen.getByRole('button', { name: 'צרי מטלה' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('תיאור המטלה *'), 'הוראות בדיקה');
    expect(save).toBeEnabled();
  });

  it('can remove the deadline, and sends null so it is really cleared', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: '2026-09-08T20:59:00.000Z' } as never);
    await userEvent.click(screen.getByRole('button', { name: 'ללא מועד אחרון' }));
    expect(screen.getByText('אין מועד אחרון למטלה זו')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ deadline: null })));
  });

  it('will not create an assignment with a deadline that already passed', async () => {
    renderModal('new');
    await userEvent.type(screen.getByLabelText('כותרת המטלה'), 'פרויקט');
    await userEvent.type(screen.getByLabelText('תיאור המטלה *'), 'הוראות');
    fireEvent.change(screen.getByLabelText('מועד אחרון'), { target: { value: '2020-01-01T10:00' } });
    expect(screen.getByText('המועד האחרון כבר עבר - בחרי תאריך עתידי')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'צרי מטלה' })).toBeDisabled();
  });

  it('still saves an old assignment whose deadline passed, when the deadline is not changed', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: '2020-01-01T08:00:00.000Z' } as never);
    expect(screen.queryByText('המועד האחרון כבר עבר - בחרי תאריך עתידי')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ deadline: '2020-01-01T08:00:00.000Z' })));
  });

  it('allows AI review on a new assignment by default', async () => {
    renderModal('new');
    expect(screen.getByRole('checkbox', { name: /לאפשר בדיקת AI/ })).toBeChecked();
    expect(screen.getByLabelText('הנחיות לבדיקת AI (אופציונלי)')).toBeInTheDocument();
  });

  it('can turn AI review off, which hides the AI instructions and saves the choice', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiInstructions: 'בדקי async' } as never);
    await userEvent.click(screen.getByRole('checkbox', { name: /לאפשר בדיקת AI/ }));
    expect(screen.queryByLabelText('הנחיות לבדיקת AI (אופציונלי)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    // The instructions are kept, so turning AI back on later restores them.
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({
      aiReviewEnabled: false, aiInstructions: 'בדקי async',
    })));
  });

  it('shows an assignment saved with AI review off as off', () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiReviewEnabled: false } as never);
    expect(screen.getByRole('checkbox', { name: /לאפשר בדיקת AI/ })).not.toBeChecked();
  });

  it('saves the git tags of an exercise given in parts, and an emptied tag as none', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiGitFromTag: 'lesson1', aiGitToTag: 'lesson2' } as never);
    // Saved tags open their box.
    expect(screen.getByRole('checkbox', { name: /תרגיל בהמשכים/ })).toBeChecked();
    expect(screen.getByLabelText('תגית התחלה (רשות)')).toHaveValue('lesson1');
    await userEvent.clear(screen.getByLabelText('תגית סיום'));
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({
      aiGitFromTag: 'lesson1', aiGitToTag: null,
    })));
  });

  it('will not save a tag name GitHub cannot take, or the same tag twice', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null } as never);
    const save = screen.getByRole('button', { name: 'שמרי שינויים' });
    await userEvent.click(screen.getByRole('checkbox', { name: /תרגיל בהמשכים/ }));
    await userEvent.type(screen.getByLabelText('תגית סיום'), 'שיעור 3');
    expect(save).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('תגית סיום'));
    await userEvent.type(screen.getByLabelText('תגית סיום'), 'lesson3');
    expect(save).toBeEnabled();
    await userEvent.type(screen.getByLabelText('תגית התחלה (רשות)'), 'lesson3');
    expect(screen.getByText('תגית הסיום זהה לתגית ההתחלה')).toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('marks an assignment as a large exercise, off until ticked', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null } as never);
    const large = screen.getByRole('checkbox', { name: /תרגיל גדול/ });
    expect(large).not.toBeChecked();
    await userEvent.click(large);
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ aiReviewLarge: true })));
  });

  it('starts a new assignment shown and mandatory, and saves the two choices once ticked', async () => {
    renderModal('new');
    const hidden = screen.getByRole('checkbox', { name: /הסתרה מהתלמידות/ });
    const optional = screen.getByRole('checkbox', { name: /מטלת רשות/ });
    expect(hidden).not.toBeChecked();
    expect(optional).not.toBeChecked();
    await userEvent.type(screen.getByLabelText('כותרת המטלה'), 'פרויקט');
    await userEvent.type(screen.getByLabelText('תיאור המטלה *'), 'הוראות');
    await userEvent.click(hidden);
    await userEvent.click(optional);
    await userEvent.click(screen.getByRole('button', { name: 'צרי מטלה' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('l1', expect.objectContaining({ hidden: true, optional: true })));
  });

  it('shows the saved choices of an assignment, and saves them switched off', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, hidden: true, optional: true } as never);
    const hidden = screen.getByRole('checkbox', { name: /הסתרה מהתלמידות/ });
    const optional = screen.getByRole('checkbox', { name: /מטלת רשות/ });
    expect(hidden).toBeChecked();
    expect(optional).toBeChecked();
    await userEvent.click(hidden);
    await userEvent.click(optional);
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ hidden: false, optional: false })));
  });
});

describe('AssignmentModal - the lesson files the AI review relies on', () => {
  it('reads no lesson file until the teacher ticks one', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null } as never);
    await userEvent.click(screen.getByRole('checkbox', { name: 'בדיקה לפי קבצי השיעור' }));
    expect(screen.getByRole('checkbox', { name: /מצגת.pdf/ })).not.toBeChecked();
    expect(screen.getByText('(מוסתר מהתלמידות)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ aiReferenceFileIds: [] })));
  });

  it('sends the files the teacher ticked', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null } as never);
    await userEvent.click(screen.getByRole('checkbox', { name: 'בדיקה לפי קבצי השיעור' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /דוגמה.js/ }));
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ aiReferenceFileIds: ['f2'] })));
  });

  it('shows the saved choice, and unticking a file drops it', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiReferenceFileIds: ['f1', 'f2'] } as never);
    expect(screen.getByRole('checkbox', { name: /מצגת.pdf/ })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: /מצגת.pdf/ }));
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ aiReferenceFileIds: ['f2'] })));
  });

  it('does not send a file deleted from the lesson since it was picked', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiReferenceFileIds: ['gone', 'f1'] } as never);
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({ aiReferenceFileIds: ['f1'] })));
  });

  it('hides the picker when AI review is off', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiReviewEnabled: false } as never);
    expect(screen.queryByText('קבצי השיעור לבדיקת ה-AI (אופציונלי)')).not.toBeInTheDocument();
  });

  it('has nothing to pick in a lesson without files', () => {
    renderModal('new', undefined, []);
    expect(screen.queryByText('קבצי השיעור לבדיקת ה-AI (אופציונלי)')).not.toBeInTheDocument();
  });
});

describe('AssignmentModal - explanations only for ticked options', () => {
  const OPTIONAL_HINT = /לא חובה: מי שלא הגישה/;
  const HIDDEN_HINT = /המטלה לא תופיע לתלמידות/;
  const AI_HINT = /התלמידות יוכלו לבקש בדיקת AI/;
  const LARGE_HINT = /ה-AI יקרא עד 50 קבצים/;

  it('shows no grey explanation for an option that is not ticked', () => {
    renderModal('new');
    expect(screen.queryByText(OPTIONAL_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(HIDDEN_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(LARGE_HINT)).not.toBeInTheDocument();
    // AI review is ticked by default for a new assignment, so its explanation is there.
    expect(screen.getByText(AI_HINT)).toBeInTheDocument();
  });

  it('reveals the explanation when the option is ticked and drops it when unticked', async () => {
    renderModal('new');
    const optional = screen.getByRole('checkbox', { name: /מטלת רשות/ });
    await userEvent.click(optional);
    expect(screen.getByText(OPTIONAL_HINT)).toBeInTheDocument();
    expect(optional).toHaveAccessibleDescription(/לא חובה/);
    await userEvent.click(optional);
    expect(screen.queryByText(OPTIONAL_HINT)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: /תרגיל גדול/ }));
    expect(screen.getByText(LARGE_HINT)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: /לאפשר בדיקת AI/ }));
    expect(screen.queryByText(AI_HINT)).not.toBeInTheDocument();
  });

  it('offers a lesson file whose stored name has no extension, going by its type', () => {
    const files = [{ id: 'f9', lessonId: 'l1', name: 'סיכום שיעור', extension: 'pdf', url: 'u9', uploadedAt: '2026-01-01' }] as never[];
    renderModal('new', undefined, files);
    fireEvent.click(screen.getByRole('checkbox', { name: 'בדיקה לפי קבצי השיעור' }));
    expect(screen.getByRole('checkbox', { name: /סיכום שיעור/ })).toBeInTheDocument();
  });

  it('says why no file is offered when the lesson has none the AI can read', () => {
    renderModal('new', undefined, []);
    fireEvent.click(screen.getByRole('checkbox', { name: 'בדיקה לפי קבצי השיעור' }));
    expect(screen.getByText(/יש להעלות אותם קודם בלשונית "קבצים"/)).toBeInTheDocument();
  });

  it('keeps the git tags and the lesson files folded until their box is ticked', () => {
    renderModal('new');
    expect(screen.queryByLabelText('תגית סיום')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /מצגת.pdf/ })).not.toBeInTheDocument();
  });

  it('offers the git tags only for an assignment handed in through GitHub, with or without AI', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, allowGithub: false, allowFile: true, aiReviewEnabled: false } as never);
    expect(screen.queryByRole('checkbox', { name: /תרגיל בהמשכים/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'קישור ל-GitHub' }));
    expect(screen.getByRole('checkbox', { name: /תרגיל בהמשכים/ })).toBeInTheDocument();
  });

  it('clears the saved tags and files once their boxes are unticked', async () => {
    renderModal({ id: 'a1', title: 'T', description: 'D', deadline: null, aiGitToTag: 'lesson2', aiReferenceFileIds: ['f1'] } as never);
    await userEvent.click(screen.getByRole('checkbox', { name: /תרגיל בהמשכים/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'בדיקה לפי קבצי השיעור' }));
    await userEvent.click(screen.getByRole('button', { name: 'שמרי שינויים' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('a1', expect.objectContaining({
      aiGitFromTag: null, aiGitToTag: null, aiReferenceFileIds: [],
    })));
  });
});
