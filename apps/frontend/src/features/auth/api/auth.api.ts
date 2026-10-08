import { apiFetch } from '../../../shared/api/http';
import { authUserSchema, type AuthUser } from '../../../shared/api/types';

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

export async function logout(): Promise<void> {
  const response = await fetch('/api/auth/logout', { method: 'POST' });
  if (!response.ok) throw new Error('Could not sign out');
}
