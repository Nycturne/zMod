import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../../lib/member-guard';
import {
  equipWebInventoryItem,
  getPremiumPaymentComplianceState,
  listWebShopCatalog,
  purchaseWebTokenShopItem
} from '../../../../lib/rewards-server';
import { getGuildRefs } from '../../../../lib/firebase-admin';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:shop:get', { limit: 60 });
  if (errorResponse) return errorResponse;

  try {
    const catalog = await listWebShopCatalog(env.guildId, user.discordId);
    return NextResponse.json(catalog);
  } catch (err) {
    console.error('[api/rewards/shop] GET error:', err.message);
    return NextResponse.json({ error: 'Failed to load shop catalog' }, { status: 500 });
  }
}

export async function POST(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:shop:post', {
    requireOrigin: true,
    limit: 30
  });
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || 'buy').trim();
    const itemId = String(body?.itemId || '').trim();

    if (action === 'premium_checkout') {
      const refs = getGuildRefs(env.guildId);
      const featuresSnap = await refs.config.doc('features').get();
      const compliance = getPremiumPaymentComplianceState(process.env, featuresSnap.exists ? featuresSnap.data() : {});
      if (!compliance.checkoutAllowed) {
        return NextResponse.json(
          { error: compliance.blockReason, reason: 'compliance_blocked' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: 'External checkout provider session initialization requires provider keys.', reason: 'provider_unconfigured' },
        { status: 503 }
      );
    }

    if (!itemId) {
      return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
    }

    if (action === 'equip') {
      const res = await equipWebInventoryItem(env.guildId, user.discordId, itemId, body?.equip !== false);
      return NextResponse.json(res);
    }

    const res = await purchaseWebTokenShopItem(env.guildId, user.discordId, itemId);
    if (!res.purchased) {
      return NextResponse.json(res, { status: 400 });
    }
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/rewards/shop] POST error:', err.message);
    return NextResponse.json({ error: err.message || 'Shop operation failed' }, { status: 500 });
  }
}
