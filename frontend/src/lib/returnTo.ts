import type { UserDTO } from '@/types';

/** Query parameter that carries the page a visitor wanted before she was asked to sign in. */
export const RETURN_PARAM = 'next';

// Pages that must never be a destination after signing in: they would send her straight back.
const AUTH_PAGES = ['/login', '/auth/callback'];
const MAX_LENGTH = 512;

/**
 * Returns `raw` when it is a path inside this site, otherwise null. Anything that could lead to
 * another origin or to an auth page is refused, so a return address can never act as an open redirect.
 */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  const pathname = raw.split(/[?#]/)[0]!.toLowerCase().replace(/\/+$/, '');
  if (AUTH_PAGES.includes(pathname)) return null;
  return raw;
}

interface LocationLike { pathname: string; search?: string; hash?: string }

/** The login address that brings her back to `from` once she has signed in. */
export function loginUrlFor(from: LocationLike): string {
  const target = safeReturnPath(`${from.pathname}${from.search ?? ''}${from.hash ?? ''}`);
  // The site root only redirects to the login page, so it is not worth remembering.
  if (!target || target === '/') return '/login';
  return `/login?${RETURN_PARAM}=${encodeURIComponent(target)}`;
}

/** The home page of a signed-in user's role. */
export function homePathFor(user: Pick<UserDTO, 'role'>): string {
  return user.role === 'ADMIN' ? '/teacher' : '/student';
}

/**
 * Where a user goes right after signing in: a temporary password comes first (the page she
 * wanted is kept for afterwards), then the page she asked for, otherwise her home page.
 */
export function pathAfterLogin(user: Pick<UserDTO, 'role' | 'mustChangePassword'>, next: string | null): string {
  if (user.mustChangePassword) {
    return next ? `/change-password?${RETURN_PARAM}=${encodeURIComponent(next)}` : '/change-password';
  }
  return next ?? homePathFor(user);
}
