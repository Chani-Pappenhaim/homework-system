import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeacherLayout from '@/components/Layout/TeacherLayout';
import StudentLayout from '@/components/Layout/StudentLayout';
import { BOTTOM_BARS_SPACE } from '@/components/Layout/BottomBars';
import { renderWithProviders, setAuthUser } from '../utils/render';

const navigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('@/api/messages.api', () => ({
  messagesApi: { getUnreadCount: vi.fn() },
}));
vi.mock('@/api/auth.api', () => ({
  authApi: { logout: vi.fn(() => Promise.resolve()) },
}));

import { messagesApi } from '@/api/messages.api';
import { authApi } from '@/api/auth.api';
const getUnreadCount = messagesApi.getUnreadCount as unknown as ReturnType<typeof vi.fn>;
const logout = authApi.logout as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  setAuthUser({ name: 'מלכה', role: 'ADMIN' });
});

describe('TeacherLayout', () => {
  it('renders the main nav links', async () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    renderWithProviders(<TeacherLayout />);
    // Desktop sidebar and mobile bottom nav both render the same links, so
    // each label appears twice in the DOM.
    expect(screen.getAllByRole('link', { name: /לוח בקרה/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /קבוצות/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /ציונים/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /שימוש AI/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /הודעות/ }).length).toBeGreaterThan(0);
  });

  it('shows the current user name in the footer', async () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    renderWithProviders(<TeacherLayout />);
    expect(screen.getByText('מלכה')).toBeInTheDocument();
  });

  it('shows the unread-messages badge when count > 0', async () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 3 } } });
    renderWithProviders(<TeacherLayout />);
    expect(await screen.findByText('3')).toBeInTheDocument();
  });

  it('links the logo home, so it opens in a new tab on a middle click', async () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    renderWithProviders(<TeacherLayout />);
    expect(screen.getByText('Teacher Feature').closest('a')).toHaveAttribute('href', '/teacher');
  });

  it('logs out and navigates to /login', async () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    const { container } = renderWithProviders(<TeacherLayout />);
    // The logout button is the last button in the footer.
    const buttons = container.querySelectorAll('button');
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(logout).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
  });

  it('shows the search shortcut as Ctrl+K off a Mac, with an explanation on hover', () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    renderWithProviders(<TeacherLayout />);
    const hint = screen.getByText('Ctrl+K');
    expect(hint).toHaveAttribute('title', 'קיצור מקלדת: Ctrl+K מעביר לחיפוש');
    expect(screen.queryByText('⌘K')).not.toBeInTheDocument();
  });

  it('focuses the search on Ctrl+K, also on a Hebrew keyboard layout', () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    renderWithProviders(<TeacherLayout />);
    const search = screen.getByPlaceholderText('חיפוש תלמידה או מטלה');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ל', code: 'KeyK', ctrlKey: true }));
    expect(search).toHaveFocus();
  });
});

// A sticky bar stops at the end of the layout box, so a dropdown reaching past
// a short page used to scroll it up into the middle of the screen.
describe.each([
  ['TeacherLayout', TeacherLayout],
  ['StudentLayout', StudentLayout],
])('%s bottom bars', (_name, Layout) => {
  it('pins the phone nav and the footer to the screen, and leaves room for them', () => {
    getUnreadCount.mockResolvedValue({ data: { data: { count: 0 } } });
    const { container } = renderWithProviders(<Layout />);
    const footer = container.querySelector('footer')!;
    const phoneNav = container.querySelector('nav.md\\:hidden')!;
    expect(phoneNav).toHaveClass('fixed', 'bottom-0');
    expect(phoneNav).not.toHaveClass('sticky');
    expect(footer).toHaveClass('fixed', 'bottom-0');
    expect(footer).not.toHaveClass('sticky');
    // The side rail stays under the footer and never grows past the room above it
    const rail = container.querySelector('nav.sticky')!;
    expect(rail).toHaveClass('z-20', 'max-h-[calc(100vh-7rem)]');
    expect(container.firstElementChild).toHaveClass(...BOTTOM_BARS_SPACE.split(' '));
  });
});

describe('StudentLayout', () => {
  beforeEach(() => setAuthUser({ name: 'תמר', role: 'STUDENT' }));

  it('renders the student nav links', () => {
    renderWithProviders(<StudentLayout />);
    // Desktop sidebar and mobile bottom nav both render the same links, so
    // each label appears twice in the DOM.
    expect(screen.getAllByRole('link', { name: /בית/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /קורסים/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /מטלות/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /נוכחות/ })[0]).toHaveAttribute('href', '/student/attendance');
    expect(screen.getAllByRole('link', { name: /הודעה למורה/ }).length).toBeGreaterThan(0);
  });

  it('shows the student name', () => {
    renderWithProviders(<StudentLayout />);
    expect(screen.getByText('תמר')).toBeInTheDocument();
  });

  it('links the logo home, so it opens in a new tab on a middle click', async () => {
    renderWithProviders(<StudentLayout />);
    expect(screen.getByText('Teacher Feature').closest('a')).toHaveAttribute('href', '/student');
  });

  it('logs out and navigates to /login', async () => {
    const { container } = renderWithProviders(<StudentLayout />);
    const buttons = container.querySelectorAll('button');
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(logout).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
  });
});
