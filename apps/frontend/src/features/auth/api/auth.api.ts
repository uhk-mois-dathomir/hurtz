import type { z } from 'zod';

import { apiFetch, apiSend } from '../../../shared/api/http';
import {
  AuthControllerChangePasswordBody,
  ConnectedAppsControllerListResponse,
} from '../../../shared/api/generated/hurtz.zod';
import { authUserSchema, type AuthUser } from '../../../shared/api/types';

export type ChangePasswordInput = z.infer<typeof AuthControllerChangePasswordBody>;
export type ConnectedApp = z.infer<typeof ConnectedAppsControllerListResponse>[number];

export function getCurrentUser(): Promise<AuthUser> {
  return apiFetch('/api/auth/me', authUserSchema);
}

export function login(email: string, password: string): Promise<AuthUser> {
  return apiFetch('/api/auth/login', authUserSchema, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function register(fullName: string, email: string, password: string): Promise<AuthUser> {
  return apiFetch('/api/auth/register', authUserSchema, {
    method: 'POST',
    body: JSON.stringify({ fullName, email, password }),
  });
}

export function logout(): Promise<void> {
  return apiSend('/api/auth/logout', { method: 'POST' });
}

/** Both endpoints answer 204 and invalidate every session, including this one. */
export function changePassword(input: ChangePasswordInput): Promise<void> {
  return apiSend('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function logoutAllSessions(): Promise<void> {
  return apiSend('/api/auth/logout-all', { method: 'POST' });
}

export function getConnectedApps(): Promise<ConnectedApp[]> {
  return apiFetch('/api/auth/connected-apps', ConnectedAppsControllerListResponse);
}

export function disconnectApp(clientId: string): Promise<void> {
  return apiSend('/api/auth/connected-apps/' + encodeURIComponent(clientId), { method: 'DELETE' });
}
