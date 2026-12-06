import { NextResponse } from 'next/server';
import { requireOwnerUser } from '../../../../../../lib/auth';
import { getDashboardServerEnv } from '../../../../../../lib/env';
import { retryMemberRoleSyncAsOwner } from '../../../../../../lib/owner-sync';
import { checkRateLimit, getClientIp, verifySameOrigin } from '../../../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const rl = checkRateLimit(`api:owner:retry:${getClientIp(request)}`, { limit: 30, windowMs: 60_000 });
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

  const env = getDashboardServerEnv();
  if (!verifySameOrigin(request, [env.redirectOrigin])) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const { discordId } = await params;
  if (!/^\d{17,20}$/.test(discordId || '')) {
    return NextResponse.json({ error: 'Invalid Discord member ID' }, { status: 400 });
  }

  try {
    const result = await retryMemberRoleSyncAsOwner(env, {
      actorDiscordId: auth.user.discordId,
      targetDiscordId: discordId
    });
    return NextResponse.json(result, { status: result.status });
  } catch (err) {
    console.error('[api/owner/members/retry-sync] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Retry failed' }, { status: 400 });
  }
}
