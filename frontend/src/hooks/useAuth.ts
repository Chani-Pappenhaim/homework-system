import { useEffect } from 'react';
import { authApi } from '@/api/auth.api';
import useAuthStore from '@/store/authStore';

// Pauses before the second and third attempt at restoring the session.
export const RESTORE_RETRY_DELAYS_MS = [1500, 4000];

/** A failure of the connection or the server, as opposed to the server saying there is no session. */
function isTransientFailure(err: any): boolean {
  if (!err?.isAxiosError) return false;
  const status = err.response?.status;
  return !status || status >= 500;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `attempt`, repeating it after a short pause while it fails for a transient reason, so a
 * dropped connection or a waking server does not look like a signed-out visitor.
 */
async function withRetry<T>(attempt: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      const pause = RESTORE_RETRY_DELAYS_MS[i];
      if (pause === undefined || !isTransientFailure(err)) throw err;
      await sleep(pause);
    }
  }
}

/**
 * Restores the session from the httpOnly refresh cookie on a cold load.
 * Must always land on status 'ready', success or failure, or the guards spin.
 */
export function useBootstrapAuth() {
  const { accessToken, setAuth, setAccessToken, setReady } = useAuthStore();

  useEffect(() => {
    if (accessToken) { setReady(); return; }
    withRetry(() => authApi.refresh())
      .then(async (r) => {
        const token = r.data.data.accessToken;
        // Store the token before calling /me — the axios interceptor reads it
        // from the store at request time, so /me would otherwise go out
        // unauthenticated and log a spurious 401 before the retry logic saves it.
        setAccessToken(token);
        const me = await withRetry(() => authApi.me());
        setAuth(me.data.data.user, token);
      })
      .catch(() => setReady());
  }, []);
}
