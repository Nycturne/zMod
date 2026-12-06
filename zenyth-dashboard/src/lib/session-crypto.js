import { createHash, randomBytes } from 'node:crypto';

export function generateOpaqueToken(byteLength = 32) {
  return randomBytes(byteLength).toString('hex');
}

export function hashSessionToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function getSessionCookieOptions(env) {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: env.sessionMaxAgeSec
  };
}

export function getOAuthStateCookieOptions(env) {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 600
  };
}
