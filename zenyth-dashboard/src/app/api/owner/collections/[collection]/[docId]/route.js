import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../../../lib/owner-guard';
import { updateCollectionDocAsOwner } from '../../../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

const ALLOWED_COLLECTIONS = new Set(['giveaways', 'events', 'tickets', 'moderation', 'suggestions', 'polls']);

export async function PATCH(request, { params }) {
  const guard = await guardOwnerRequest(request, 'api:owner:collections:patch', { requireOrigin: true });
  if (guard.errorResponse) return guard.errorResponse;

  const { collection, docId } = await params;
  if (!ALLOWED_COLLECTIONS.has(collection) || !docId) {
    return NextResponse.json({ error: 'Unsupported collection or missing document ID.' }, { status: 400 });
  }

  try {
    const patch = await request.json();
    const updated = await updateCollectionDocAsOwner(guard.env, {
      actorDiscordId: guard.user.discordId,
      collection,
      docId,
      patch
    });
    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    console.error(`[api/owner/collections/${collection}] Error:`, err.message);
    return NextResponse.json({ error: err.message || 'Collection update failed' }, { status: 400 });
  }
}
