import { parseCookie } from 'cookie';
import type { CookieOptions } from 'express';

export const AUTH_COOKIE_NAME = 'hurtz_session';

export function buildSessionCookieOptions(secure: boolean, expires?: Date): CookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    ...(expires !== undefined ? { expires } : {}),
  };
}

export function readSessionCookie(header: string | undefined): string | null {
  if (header === undefined) return null;

  // Keep the first value, even if it has malformed percent encoding.
  const token = parseCookie(header, { decode: (value) => value })[AUTH_COOKIE_NAME];
  if (token === undefined) return null;

  try {
    return decodeURIComponent(token);
  } catch {
    return null;
  }
}
