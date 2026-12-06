import { timingSafeEqual } from 'node:crypto';

const buckets = new Map();
const MAX_BUCKETS = 5000;

/**
 * Constant-time UTF-8 string comparison for OAuth state and token verification.
 */
export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Sliding-window in-memory rate limiter with bounded bucket storage.
 */
export function checkRateLimit(key, { limit = 60, windowMs = 60_000, nowMs = Date.now() } = {}) {
  const safeLimit = Math.max(1, limit);
  const safeWindow = Math.max(1000, windowMs);
  const existing = buckets.get(key) ?? [];
  const active = existing.filter((ts) => nowMs - ts < safeWindow);

  if (active.length >= safeLimit) {
    buckets.set(key, active);
    const retryAfterSec = Math.max(1, Math.ceil((safeWindow - (nowMs - active[0])) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  active.push(nowMs);
  buckets.set(key, active);
  if (buckets.size > MAX_BUCKETS) {
    const oldest = buckets.keys().next().value;
    if (oldest) buckets.delete(oldest);
  }

  return { allowed: true, remaining: safeLimit - active.length, retryAfterSec: 0 };
}

export function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * Verify Origin/Referer headers on state-changing requests for CSRF defense-in-depth.
 */
export function verifySameOrigin(request, allowedOrigins = []) {
  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');
  const host = request.headers.get('host');

  const expectedOrigins = new Set(allowedOrigins.filter(Boolean));
  if (host) {
    expectedOrigins.add(`https://${host}`);
    expectedOrigins.add(`http://${host}`);
  }

  if (originHeader) {
    return expectedOrigins.has(originHeader);
  }
  if (refererHeader) {
    try {
      return expectedOrigins.has(new URL(refererHeader).origin);
    } catch {
      return false;
    }
  }
  // If neither Origin nor Referer is sent (e.g. non-browser CLI with cookie), allow only if no mismatch
  return true;
}
