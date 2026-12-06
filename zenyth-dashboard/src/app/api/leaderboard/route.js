import { NextResponse } from 'next/server';
import { currentUser } from '../../../lib/auth';
import { getDashboardServerEnv } from '../../../lib/env';
import { getLeaderboardData } from '../../../lib/clan-data';
import { checkRateLimit, getClientIp } from '../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`api:leaderboard:${ip}`, { limit: 60, windowMs: 60_000 });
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
    const { searchParams } = new URL(request.url);
    const by = searchParams.get('by') || 'elo';
    const page = searchParams.get('page') || '1';
    const pageSize = searchParams.get('pageSize') || '20';

    const data = await getLeaderboardData(env.guildId, { by, page, pageSize });
    return NextResponse.json(data);
  } catch (err) {
    console.error('[api/leaderboard] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load leaderboard' }, { status: 500 });
  }
}
