import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '@/pages/auth/LoginPage';
import { renderWithProviders, setAuthUser } from '../utils/render';

const navigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('@/api/auth.api', () => ({
  authApi: { login: vi.fn() },
}));

vi.mock('@/lib/wakeBackend', () => ({ wakeBackend: vi.fn() }));
vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  CONTACT_EMAIL: 'teacher@example.com',
}));

import { authApi } from '@/api/auth.api';
import { wakeBackend } from '@/lib/wakeBackend';
const loginMock = authApi.login as unknown as ReturnType<typeof vi.fn>;
const wakeMock = wakeBackend as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  wakeMock.mockResolvedValue(undefined);
  setAuthUser(null);
});

describe('LoginPage', () => {
  it('pins the developer credits to the bottom of the screen', () => {
    const { container } = renderWithProviders(<LoginPage />);
    const footer = container.querySelector('footer')!;
    expect(footer).toHaveClass('fixed', 'bottom-0');
    expect(footer).toHaveTextContent('Chani Pappenheim');
  });

  it('renders the login form fields and submit button', () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('••••••••')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'כניסה למערכת' })).toBeInTheDocument();
  });

  it('renders OAuth buttons', () => {
    renderWithProviders(<LoginPage />);
    expect(screen.getByRole('button', { name: /Google/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /GitHub/ })).toBeInTheDocument();
  });

  it('calls authApi.login on submit and navigates a student to /student', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: false }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));

    await waitFor(() => expect(loginMock).toHaveBeenCalledWith('a@b.com', 'secret'));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/student'));
  });

  it('navigates an admin to /teacher', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'ADMIN', mustChangePassword: false }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'admin@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'pw');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/teacher'));
  });

  it('navigates to /change-password when mustChangePassword is set', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: true }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'x@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'pw');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/change-password'));
  });

  it('shows an error message when login fails', async () => {
    loginMock.mockRejectedValue({ response: { data: { error: 'סיסמא שגויה' } } });
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'x@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'bad');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    expect(await screen.findByText('סיסמא שגויה')).toBeInTheDocument();
  });

  // A sleeping free-tier backend took longer than the request timeout to start,
  // and a login (a write) is never retried — so the page wakes it first.
  it('starts waking the backend as soon as the page opens', () => {
    renderWithProviders(<LoginPage />);
    expect(wakeMock).toHaveBeenCalled();
  });

  it('sends the login only after the backend is awake, and explains the wait', async () => {
    let wake!: () => void;
    wakeMock.mockReturnValue(new Promise<void>((res) => { wake = res; }));
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: false }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));

    expect(await screen.findByText(/השרת מתעורר/, {}, { timeout: 6000 })).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();

    wake();
    await waitFor(() => expect(loginMock).toHaveBeenCalledWith('a@b.com', 'secret'));
    await waitFor(() => expect(screen.queryByText(/השרת מתעורר/)).not.toBeInTheDocument());
  }, 15_000);

  it('returns to the page she asked for after signing in', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: false }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />, { initialEntries: ['/login?next=%2Fstudent%2Fquiz%2Fq1'] });
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/student/quiz/q1'));
  });

  it('ignores a return address that leaves the site', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: false }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />, { initialEntries: ['/login?next=https%3A%2F%2Fevil.com'] });
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/student'));
  });

  it('keeps the wanted page for after the temporary password is replaced', async () => {
    loginMock.mockResolvedValue({
      data: { data: { user: { role: 'STUDENT', mustChangePassword: true }, accessToken: 'tok' } },
    });
    renderWithProviders(<LoginPage />, { initialEntries: ['/login?next=%2Fstudent%2Fquiz%2Fq1'] });
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText('••••••••'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'כניסה למערכת' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/change-password?next=%2Fstudent%2Fquiz%2Fq1'));
  });

  it('forwards a session restored on the login page to the page she asked for', async () => {
    setAuthUser({ role: 'STUDENT' });
    renderWithProviders(<LoginPage />, { initialEntries: ['/login?next=%2Fstudent%2Fquiz%2Fq1'] });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/student/quiz/q1', { replace: true }));
  });

  it('hands the wanted page to the Google flow', async () => {
    const real = window.location;
    const loc = { href: '' };
    Object.defineProperty(window, 'location', { configurable: true, value: loc });
    try {
      renderWithProviders(<LoginPage />, { initialEntries: ['/login?next=%2Fstudent%2Fquiz%2Fq1'] });
      await userEvent.click(screen.getByRole('button', { name: /Google/ }));
      await waitFor(() => expect(loc.href).toBe('/api/auth/google?next=%2Fstudent%2Fquiz%2Fq1'));
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
    }
  });

  it.each([
    ['oauth_email_unverified', /לא מאומתת/],
    ['oauth_no_email', /לא התקבלה כתובת מייל/],
    ['oauth_cancelled', /ההתחברות בוטלה/],
    ['oauth_failed', /בגלל תקלה/],
  ])('explains the %s failure of a Google sign-in', async (code, message) => {
    renderWithProviders(<LoginPage />, { initialEntries: [`/login?error=${code}`] });
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('offers to email the teacher when the account is not registered', async () => {
    renderWithProviders(<LoginPage />, { initialEntries: ['/login?error=oauth_unregistered'] });
    const link = await screen.findByRole('link', { name: 'שליחת מייל למורה' });
    expect(link.getAttribute('href')).toMatch(/^mailto:teacher@example\.com\?subject=/);
  });
});
