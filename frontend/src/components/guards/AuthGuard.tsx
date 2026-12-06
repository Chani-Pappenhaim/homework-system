import { Navigate, Outlet, useLocation } from 'react-router-dom';
import useAuthStore from '@/store/authStore';
import { FullPageSpinner } from '@/components/ui/full-page-spinner';
import { loginUrlFor } from '@/lib/returnTo';

interface Props { children?: React.ReactNode }

export default function AuthGuard({ children }: Props) {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const location = useLocation();

  // Wait for the session bootstrap to finish before deciding to redirect,
  // so a valid session isn't treated as logged-out on the first render.
  if (status === 'loading') return <FullPageSpinner />;
  if (!user) return <Navigate to={loginUrlFor(location)} replace />;
  return children ? <>{children}</> : <Outlet />;
}
