import { NextResponse } from 'next/server';
import { getDashboardServerEnv } from '../../../../lib/env';
import { generateOpaqueToken, getOAuthStateCookieOptions } from '../../../../lib/auth';
import { buildDiscordAuthorizeUrl } from '../../../../lib/discord';
import { checkRateLimit, getClientIp } from '../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`auth:discord:${ip}`, { limit: 20, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  let env;
  try {
    env = getDashboardServerEnv();
  } catch (err) {
    console.error('[auth/discord] Server configuration error:', err.message);
    return NextResponse.redirect(new URL('/login?error=server_config', request.url));
  }

  const state = generateOpaqueToken(24);
  const authorizeUrl = buildDiscordAuthorizeUrl(env, state);
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(env.oauthStateCookieName, state, getOAuthStateCookieOptions(env));
  return response;
}
