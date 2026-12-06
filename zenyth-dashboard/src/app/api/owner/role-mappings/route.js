import { NextResponse } from 'next/server';
import { requireOwnerUser } from '../../../../lib/auth';
import { getDashboardServerEnv } from '../../../../lib/env';
import { Field, getGuildRefs } from '../../../../lib/firebase-admin';
import { resolveRoleMappingsWithMap } from '../../../../lib/role-mappings';
import { fetchGuildRolesMap } from '../../../../lib/discord';
import { checkRateLimit, getClientIp, verifySameOrigin } from '../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const rl = checkRateLimit(`api:owner:mappings:${getClientIp(request)}`, { limit: 20, windowMs: 60_000 });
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

  try {
    const body = await request.json();
    const rolesMap = await fetchGuildRolesMap(env);
    const normalized = resolveRoleMappingsWithMap(body, rolesMap);
    const refs = getGuildRefs(env.guildId);

    await refs.config.doc('roleMappings').set(
      {
        ...normalized,
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    await refs.logs.doc().set({
      category: 'config',
      action: 'owner_role_mappings_updated',
      actorId: auth.user.discordId,
      targetId: null,
      details: { updatedBy: auth.user.discordId },
      createdAt: Field.serverTimestamp()
    });

    return NextResponse.json({ ok: true, roleMappings: normalized });
  } catch (err) {
    console.error('[api/owner/role-mappings] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Failed saving role mappings' }, { status: 400 });
  }
}
