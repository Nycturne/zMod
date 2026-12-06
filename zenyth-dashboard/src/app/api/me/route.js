import { NextResponse } from 'next/server';
import { currentUser } from '../../../lib/auth';
import { getDashboardServerEnv } from '../../../lib/env';
import { fetchGuildRolesMap } from '../../../lib/discord';
import { getMemberLeaderboardPosition, getWebsiteDisplayConfig, sanitizeMemberRecord } from '../../../lib/clan-data';
import { checkRateLimit, getClientIp } from '../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`api:me:${ip}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  try {
    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const env = getDashboardServerEnv();
    const [rolesMap, leaderboardPosition, website] = await Promise.all([
      fetchGuildRolesMap(env),
      getMemberLeaderboardPosition(env.guildId, user, 'elo'),
      getWebsiteDisplayConfig(env.guildId)
    ]);

    const profile = sanitizeMemberRecord(user.discordId, user, rolesMap);
    return NextResponse.json({
      user: {
        ...profile,
        isOwner: Boolean(user.isOwner),
        adminPermissions: Array.isArray(user.adminPermissions) ? user.adminPermissions : [],
        leaderboardPosition
      },
      website
    });
  } catch (err) {
    console.error('[api/me] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}
