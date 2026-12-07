import { NextResponse } from 'next/server';
import { currentUser } from './auth.js';
import { getDashboardServerEnv } from './env.js';
import { checkRateLimit, getClientIp, verifySameOrigin } from './security.js';

/**
 * Enforce rate limits, authenticated active Discord clan membership (`currentUser()`),
 * and same-origin CSRF validation for member reward API routes.
 */
export async function guardMemberRequest(request, rateKey, { requireOrigin = false, limit = 60 } = {}) {
  const rl = checkRateLimit(`${rateKey}:${getClientIp(request)}`, { limit, windowMs: 60_000 });
  if (!rl.allowed) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      )
    };
  }

  let env;
  try {
    env = getDashboardServerEnv();
  } catch {
    return {
      errorResponse: NextResponse.json({ error: 'Server configuration invalid' }, { status: 500 })
    };
  }

  if (requireOrigin && !verifySameOrigin(request, [env.redirectOrigin])) {
    return {
      errorResponse: NextResponse.json({ error: 'Invalid request origin' }, { status: 403 })
    };
  }

  const user = await currentUser();
  if (!user) {
    return { errorResponse: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  return { user, env };
}
