import { queryKeys } from '../api/query-keys';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { getCurrentUser } from '../../features/auth/api/auth.api';
import { ApiError } from '../api/http';
import type { AuthUser } from '../api/types';

export const CURRENT_USER_QUERY_KEY = [queryKeys.authUser] as const;

/**
 * The session cookie is httpOnly, so the server is the only source of truth about
 * who is signed in. A 401 is an answer, not a failure, and must not be retried.
 */
export function useCurrentUser(): UseQueryResult<AuthUser, Error> {
  return useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: getCurrentUser,
    retry: false,
    staleTime: 60_000,
  });
}

export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
