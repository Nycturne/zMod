import { NextResponse } from 'next/server';
import { requireOwnerUser } from '../../../../../../lib/auth';
import { getDashboardServerEnv } from '../../../../../../lib/env';
import { applyExplicitWebsiteRoleChanges, assignMemberRolesAsOwner } from '../../../../../../lib/owner-sync';
import { checkRateLimit, getClientIp, verifySameOrigin } from '../../../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const rl = checkRateLimit(`api:owner:roles:${getClientIp(request)}`, { limit: 30, windowMs: 60_000 });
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

  let env;
  try {
    env = getDashboardServerEnv();
  } catch {
    return NextResponse.json({ error: 'Server configuration invalid' }, { status: 500 });
  }

  if (!verifySameOrigin(request, [env.redirectOrigin])) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const { discordId } = await params;
  if (!/^\d{17,20}$/.test(discordId || '')) {
    return NextResponse.json({ error: 'Invalid Discord member ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const hasExplicitArrays = Array.isArray(body.addRoleIds) || Array.isArray(body.removeRoleIds);
    const result = hasExplicitArrays
      ? await applyExplicitWebsiteRoleChanges(env, {
          actorDiscordId: auth.user.discordId,
          targetDiscordId: discordId,
          addRoleIds: body.addRoleIds || [],
          removeRoleIds: body.removeRoleIds || [],
          explicitCompetitiveRankId: body.competitiveRankId ?? null
        })
      : await assignMemberRolesAsOwner(env, {
          actorDiscordId: auth.user.discordId,
          targetDiscordId: discordId,
          clanRoleKeys: body.clanRoleKeys,
          competitiveRankId: body.competitiveRankId ?? null
        });
    return NextResponse.json(result, { status: result.status });
  } catch (err) {
    console.error('[api/owner/members/roles] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Role update failed' }, { status: 400 });
  }
}
