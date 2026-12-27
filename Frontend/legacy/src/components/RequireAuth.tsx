import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth-context';
import { AppShell } from './AppShell';
import { LogoMark } from './icons';

function SessionLoadingScreen() {
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <div className="auth-loading__card">
        <LogoMark size={40} />
        <span className="auth-loading__spinner" aria-hidden="true" />
        <span className="auth-loading__text">Checking your session...</span>
      </div>
    </div>
  );
}

/**
 * Gate for the six authenticated routes. Unauthenticated visitors are sent to
 * /login with their intended destination preserved in location state.
 */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingScreen />;
  }

  if (status !== 'authenticated') {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  return <AppShell />;
}
