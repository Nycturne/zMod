import { NextResponse } from 'next/server';
import { requireOwnerUser } from '../../../../lib/auth';
import { getDashboardServerEnv } from '../../../../lib/env';
import { getOwnerOverviewData } from '../../../../lib/owner-sync';
import { checkRateLimit, getClientIp } from '../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const rl = checkRateLimit(`api:owner:members:${getClientIp(request)}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const auth = await requireOwnerUser();
  if (auth.status === 401) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (auth.status === 403) {
    return NextResponse.json({ error: 'Forbidden: Owner authorization required' }, { status: 403 });
  }

  try {
    const env = getDashboardServerEnv();
    const data = await getOwnerOverviewData(env);
    return NextResponse.json(data);
  } catch (err) {
    console.error('[api/owner/members] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load owner member view' }, { status: 500 });
  }
}
