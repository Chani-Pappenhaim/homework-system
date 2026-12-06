import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudentAutocomplete } from '@/components/ui/student-autocomplete';
import { renderWithProviders } from '../utils/render';

vi.mock('@/api/students.api', () => ({ studentsApi: { search: vi.fn() } }));
import { studentsApi } from '@/api/students.api';
const search = studentsApi.search as unknown as ReturnType<typeof vi.fn>;

const students = [
  { id: 's1', name: 'רחל', email: 'rachel@example.com', groupNames: ['א'] },
  { id: 's2', name: 'רות', email: '123@example.com', groupNames: [] },
];

beforeEach(() => {
  vi.clearAllMocks();
  search.mockResolvedValue({ data: { data: { students } } });
});

describe('StudentAutocomplete', () => {
  it('picks a match with the arrow keys and Enter', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<StudentAutocomplete onSelect={onSelect} />);
    await user.type(screen.getByRole('combobox'), 'ר');
    await user.type(screen.getByRole('combobox'), 'ו');
    await screen.findAllByRole('option');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(students[1]);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes the list on Escape', async () => {
    const user = userEvent.setup();
    renderWithProviders(<StudentAutocomplete onSelect={vi.fn()} />);
    await user.type(screen.getByRole('combobox'), 'רח');
    await screen.findAllByRole('option');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('offers to add a new student as the single keyboard option when nothing matches', async () => {
    search.mockResolvedValue({ data: { data: { students: [] } } });
    const onNoMatch = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<StudentAutocomplete onSelect={vi.fn()} onNoMatch={onNoMatch} />);
    await user.type(screen.getByRole('combobox'), 'מישהי');
    await waitFor(() => expect(screen.getByRole('option')).toHaveTextContent('להוסיף תלמידה חדשה'));
    await user.keyboard('{Enter}');
    expect(onNoMatch).toHaveBeenCalledWith('מישהי');
  });
});
