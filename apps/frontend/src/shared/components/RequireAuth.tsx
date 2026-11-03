import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { ApiError } from '../api/http';
import type { AuthUser } from '../api/types';
import { isUnauthenticated, useCurrentUser } from '../auth/useCurrentUser';
import { useT } from '../i18n/translate';
import { LoadingPanel } from './QueryPanel';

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

  if (userQuery.isPending) return <LoadingPanel label={tr('Checking your session…')} />;

  if (userQuery.data === undefined) {
    if (!isUnauthenticated(userQuery.error)) {
      return (
        <wa-callout variant="danger" role="alert">
          <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
          {userQuery.error instanceof ApiError
            ? userQuery.error.getLocalizedMessage()
            : (userQuery.error?.message ?? tr('Session check failed'))}
        </wa-callout>
      );
    }
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/account?redirect=${redirect}`} replace />;
  }

  if (role !== undefined && userQuery.data.role !== role) {
    return (
      <wa-callout variant="warning">
        <wa-icon slot="icon" name="lock"></wa-icon>
        <strong>{tr('Not available for this account')}</strong>
        <p className="muted">
          {tr(
            role === 'ADMIN'
              ? 'This area is reserved for administrator accounts.'
              : 'This area is reserved for customer accounts.',
          )}
        </p>
      </wa-callout>
    );
  }

  return <Outlet />;
}
