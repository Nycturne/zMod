import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../lib/owner-guard';
import { deleteRankTierAsOwner, upsertRankTierAsOwner } from '../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const guard = await guardOwnerRequest(request, 'api:owner:rank-tiers:post', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const tier = await request.json();
    const saved = await upsertRankTierAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      tier
    });
    return NextResponse.json({ ok: true, tier: saved });
  } catch (err) {
    console.error('[api/owner/rank-tiers POST] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Failed saving rank tier' }, { status: 400 });
  }
}

export async function DELETE(request) {
  const guard = await guardOwnerRequest(request, 'api:owner:rank-tiers:delete', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const tierId = searchParams.get('id')?.trim();
    if (!tierId) {
      return NextResponse.json({ error: 'Tier id query parameter is required.' }, { status: 400 });
    }
    const res = await deleteRankTierAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      tierId
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    console.error('[api/owner/rank-tiers DELETE] Error:', err.message);
    return NextResponse.json({ error: err.message || 'Failed deleting rank tier' }, { status: 400 });
  }
}
