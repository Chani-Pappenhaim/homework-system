// Pages a visitor must never be sent back to after signing in: they would bounce her again.
const AUTH_PAGES = ['/login', '/auth/callback'];

const MAX_LENGTH = 512;

/**
 * Returns `raw` when it is a path inside this site (e.g. "/student/quiz/abc?x=1"), otherwise
 * null. Anything that could lead to another origin or to an auth page is refused, so a
 * return address can never turn the sign-in flow into an open redirect.
 */
export function sanitizeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  // Backslashes are read as slashes by browsers; control characters can split a header.
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  const pathname = raw.split(/[?#]/)[0]!.toLowerCase().replace(/\/+$/, '');
  if (AUTH_PAGES.includes(pathname)) return null;
  return raw;
}
