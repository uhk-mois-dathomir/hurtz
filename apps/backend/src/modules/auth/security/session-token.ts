import { randomBytes } from 'node:crypto';

import { sha256Hex } from '../../../common/security/hash';

const SESSION_TOKEN_BYTES = 32;

export function createSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return sha256Hex(token);
}
