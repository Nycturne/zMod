import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../lib/owner-guard';
import { runOwnerAction } from '../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const guard = await guardOwnerRequest(request, 'api:owner:actions:post', { requireOrigin: true, limit: 20 });
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const body = await request.json();
    const result = await runOwnerAction(guard.env, {
      actorDiscordId: guard.user.discordId,
      action: body.action,
      payload: {
        ...(body.payload ?? {}),
        authorName: guard.user.globalName || guard.user.username
      }
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error('[api/owner/actions POST] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Owner action failed' }, { status: 400 });
  }
}
