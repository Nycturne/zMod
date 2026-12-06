import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../lib/owner-guard';
import { updateConfigSectionAsOwner } from '../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function PATCH(request) {
  const guard = await guardOwnerRequest(request, 'api:owner:config:patch', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const body = await request.json();
    const config = await updateConfigSectionAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      section: body.section,
      patch: body.patch
    });
    return NextResponse.json({ ok: true, section: body.section, config });
  } catch (err) {
    console.error('[api/owner/config PATCH] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Config update failed' }, { status: 400 });
  }
}
