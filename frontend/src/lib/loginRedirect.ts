import { loginUrlFor } from '@/lib/returnTo';

const KEY = 'forced-login-redirects';
const WINDOW_MS = 30_000;
const MAX_REDIRECTS = 3;

/**
 * Sends the browser to the login page, remembering the page she is on so she returns to it after
 * signing in. Returns false, without navigating, when the page was already forced to the login
 * page several times in a short while: something keeps ending her session right after it is
 * restored, and reloading again would only repeat that forever. The caller then lets the in-app
 * guards show the login page.
 */
export function redirectToLogin(): boolean {
  const now = Date.now();
  let recent: number[] = [];
  try {
    recent = (JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as number[]).filter((t) => now - t < WINDOW_MS);
  } catch { /* storage blocked or unreadable: no history, no guard */ }
  if (recent.length >= MAX_REDIRECTS) return false;
  try { sessionStorage.setItem(KEY, JSON.stringify([...recent, now])); } catch { /* ignore */ }
  window.location.assign(loginUrlFor(window.location));
  return true;
}
