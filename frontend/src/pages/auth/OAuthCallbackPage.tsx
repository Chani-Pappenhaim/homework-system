import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { RETURN_PARAM, pathAfterLogin, safeReturnPath } from '@/lib/returnTo';
import { authApi } from '@/api/auth.api';
import useAuthStore from '@/store/authStore';
import { usePageTitle } from '@/hooks/usePageTitle';

export default function OAuthCallbackPage() {
  usePageTitle('מתחבר…');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const setAccessToken = useAuthStore((s) => s.setAccessToken);

  useEffect(() => {
    const token = params.get('token');
    if (!token) { navigate('/login'); return; }

    // The token must be in the store first: the API client reads it from there, and without it
    // the call goes out unauthenticated and depends on the refresh cookie, which some browsers
    // do not send for a cross-site request.
    setAccessToken(token);
    authApi.me()
      .then((res) => {
        const user = res.data.data.user;
        setAuth(user, token);
        navigate(pathAfterLogin(user, safeReturnPath(params.get(RETURN_PARAM))));
      })
      .catch(() => navigate('/login?error=oauth_failed'));
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-graph" dir="rtl">
      <div className="flex flex-col items-center gap-4">
        <div className="size-10 animate-spin rounded-full border-2 border-rule border-t-clay" />
        <p className="text-sm text-ink-soft">מתחברת...</p>
      </div>
    </div>
  );
}
