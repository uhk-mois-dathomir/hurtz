import { useT } from '../i18n/translate';
import { ApiError } from '../api/http';
import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { isUnauthenticated, useCurrentUser } from '../auth/useCurrentUser';
import type { AuthUser } from '../api/types';

interface RequireAuthProps {
  /** Omit to require only a signed-in account. */
  readonly role?: AuthUser['role'];
}

/**
 * Hides routes the account may not use. The backend enforces the same rules, so
 * this only keeps the UI honest; it is never the security boundary.
 */
export function RequireAuth({ role }: RequireAuthProps) {
  const tr = useT();
  const location = useLocation();
  const userQuery = useCurrentUser();

  if (userQuery.isPending) {
    return <div className="panel">{tr('Checking your session…')}</div>;
  }

  if (userQuery.data === undefined) {
    if (!isUnauthenticated(userQuery.error)) {
      return (
        <div className="error-panel">
          {userQuery.error instanceof ApiError
            ? userQuery.error.getLocalizedMessage()
            : (userQuery.error?.message ?? tr('Session check failed'))}
        </div>
      );
    }
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/account?redirect=${redirect}`} replace />;
  }

  if (role !== undefined && userQuery.data.role !== role) {
    return (
      <section className="panel stack-md">
        <h1>{tr('Not available for this account')}</h1>
        <p className="muted">
          This area requires the {role.toLowerCase()} role. You are signed in as{' '}
          {userQuery.data.role.toLowerCase()}.
        </p>
      </section>
    );
  }

  return <Outlet />;
}
