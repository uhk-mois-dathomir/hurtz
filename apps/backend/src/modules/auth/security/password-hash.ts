import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

function scryptAsync(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const FORMAT_PREFIX = 'scrypt';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derivedKey = await scryptAsync(password, salt, KEY_BYTES);
  const hash = Buffer.from(derivedKey);

  return [FORMAT_PREFIX, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [prefix, saltValue, hashValue] = storedHash.split('$');
  if (prefix !== FORMAT_PREFIX || saltValue === undefined || hashValue === undefined) {
    return false;
  }

  let salt: Buffer;
  let expectedHash: Buffer;
  try {
    salt = Buffer.from(saltValue, 'base64url');
    expectedHash = Buffer.from(hashValue, 'base64url');
  } catch {
    return false;
  }

  if (salt.length !== SALT_BYTES || expectedHash.length !== KEY_BYTES) {
    return false;
  }

  const derivedKey = await scryptAsync(password, salt, KEY_BYTES);
  const actualHash = Buffer.from(derivedKey);

  return timingSafeEqual(actualHash, expectedHash);
}
