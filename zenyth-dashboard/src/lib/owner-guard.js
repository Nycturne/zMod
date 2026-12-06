import { NextResponse } from 'next/server';
import { requireOwnerUser } from './auth';
import { getDashboardServerEnv } from './env';
import { checkRateLimit, getClientIp, verifySameOrigin } from './security';

/**
 * Enforce rate limit, session auth, exclusive ZENYTH_OWNER_DISCORD_ID verification,
 * and same-origin CSRF validation for mutating owner API requests.
 */
export async function guardOwnerRequest(request, rateKey, { requireOrigin = false, limit = 40 } = {}) {
  const rl = checkRateLimit(`${rateKey}:${getClientIp(request)}`, { limit, windowMs: 60_000 });
  if (!rl.allowed) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      )
    };
  }

  const auth = await requireOwnerUser();
  if (auth.status === 401) {
    return { errorResponse: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (auth.status === 403) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Owner authorization required' },
        { status: 403 }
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

  return { user: auth.user, env };
}
