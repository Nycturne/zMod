import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../../lib/owner-guard';
import {
  rollbackMemberFromLogAsOwner,
  updateMemberProfileAndStatsAsOwner
} from '../../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const guard = await guardOwnerRequest(request, 'api:owner:member:patch', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  const { discordId } = await params;
  if (!/^\d{17,20}$/.test(discordId || '')) {
    return NextResponse.json({ error: 'Invalid Discord member ID' }, { status: 400 });
  }

  try {
    const patch = await request.json();
    const res = await updateMemberProfileAndStatsAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      targetDiscordId: discordId,
      patch
    });
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/owner/members/[id] PATCH] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Member update failed' }, { status: 400 });
  }
}

export async function POST(request, { params }) {
  const guard = await guardOwnerRequest(request, 'api:owner:member:rollback', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  const { discordId } = await params;
  if (!/^\d{17,20}$/.test(discordId || '')) {
    return NextResponse.json({ error: 'Invalid Discord member ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    if (body?.action !== 'rollback' || !body?.logId) {
      return NextResponse.json({ error: 'Provide { action: "rollback", logId }.' }, { status: 400 });
    }
    const res = await rollbackMemberFromLogAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      targetDiscordId: discordId,
      logId: String(body.logId)
    });
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/owner/members/[id] POST] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Rollback failed' }, { status: 400 });
  }
}
