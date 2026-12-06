import { NextResponse } from 'next/server';
import { getDashboardServerEnv } from '../../../../lib/env';
import {
  createServerSession,
  ensureSyncedGuildMember,
  getSessionCookieOptions,
  writeDashboardAuditLog
} from '../../../../lib/auth';
import {
  exchangeOAuthCode,
  fetchDiscordUser,
  verifyGuildMemberWithBot
} from '../../../../lib/discord';
import {
  checkRateLimit,
  getClientIp,
  timingSafeEqualStrings
} from '../../../../lib/security';

export const dynamic = 'force-dynamic';

function redirectWithCleanState(requestUrl, targetPath, stateCookieName) {
  const res = NextResponse.redirect(new URL(targetPath, requestUrl));
  res.cookies.delete({ name: stateCookieName, path: '/' });
  return res;
}

export async function GET(request) {
  const url = new URL(request.url);
  const ip = getClientIp(request);
  const rl = checkRateLimit(`auth:callback:${ip}`, { limit: 20, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many authentication callbacks. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  let env;
  try {
    env = getDashboardServerEnv();
  } catch (err) {
    console.error('[auth/callback] Server configuration error:', err.message);
    return NextResponse.redirect(new URL('/login?error=server_config', url));
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expectedState = request.cookies.get(env.oauthStateCookieName)?.value;

  if (!code || !state || !expectedState || !timingSafeEqualStrings(state, expectedState)) {
    return redirectWithCleanState(url, '/login?error=oauth_state', env.oauthStateCookieName);
  }

  try {
    const tokenPayload = await exchangeOAuthCode(env, code);
    if (!tokenPayload?.access_token) {
      return redirectWithCleanState(url, '/login?error=oauth_token', env.oauthStateCookieName);
    }

    const discordUser = await fetchDiscordUser(tokenPayload.access_token);
    if (!discordUser?.id) {
      return redirectWithCleanState(url, '/login?error=discord_user', env.oauthStateCookieName);
    }

    const guildMember = await verifyGuildMemberWithBot(env, discordUser.id);
    if (!guildMember) {
      await writeDashboardAuditLog(env.guildId, {
        action: 'login_rejected_non_member',
        actorId: discordUser.id,
        details: { username: discordUser.username }
      }).catch(() => {});
      return redirectWithCleanState(url, '/login?error=not_member', env.oauthStateCookieName);
    }

    await ensureSyncedGuildMember(env.guildId, discordUser, guildMember, env);
    const session = await createServerSession(env.guildId, discordUser.id, env.sessionTtlMs);

    await writeDashboardAuditLog(env.guildId, {
      action: 'login_success',
      actorId: discordUser.id,
      details: { username: discordUser.username }
    }).catch(() => {});

    const response = redirectWithCleanState(url, '/dashboard', env.oauthStateCookieName);
    response.cookies.set(env.sessionCookieName, session.rawToken, getSessionCookieOptions(env));
    return response;
  } catch (err) {
    console.error('[auth/callback] Unexpected authentication error:', err);
    return redirectWithCleanState(url, '/login?error=oauth_failed', env.oauthStateCookieName);
  }
}
