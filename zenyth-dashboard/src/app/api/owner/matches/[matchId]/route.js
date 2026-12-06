import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../../lib/owner-guard';
import { updateOrVoidMatchAsOwner } from '../../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const guard = await guardOwnerRequest(request, 'api:owner:matches:patch', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  const { matchId } = await params;
  if (!matchId) {
    return NextResponse.json({ error: 'Match ID is required.' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const match = await updateOrVoidMatchAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      matchId,
      action: body.action,
      note: body.note
    });
    return NextResponse.json({ ok: true, match });
  } catch (err) {
    console.error('[api/owner/matches PATCH] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Match operation failed' }, { status: 400 });
  }
}
