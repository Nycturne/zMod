import { NextResponse } from 'next/server';
import { currentUser } from '../../../lib/auth';
import { getDashboardServerEnv } from '../../../lib/env';
import { getRosterData } from '../../../lib/clan-data';
import { checkRateLimit, getClientIp } from '../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`api:roster:${ip}`, { limit: 60, windowMs: 60_000 });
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
    const page = searchParams.get('page') || '1';
    const pageSize = searchParams.get('pageSize') || '24';
    const search = searchParams.get('search') || '';
    const status = searchParams.get('status') || 'active';

    const data = await getRosterData(env.guildId, { page, pageSize, search, status });
    return NextResponse.json(data);
  } catch (err) {
    console.error('[api/roster] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load clan roster' }, { status: 500 });
  }
}
