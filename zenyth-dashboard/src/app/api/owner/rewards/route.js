import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../lib/owner-guard';
import { getGuildRefs } from '../../../../lib/firebase-admin';
import { refundWebTokenShopPurchase } from '../../../../lib/rewards-server';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, env } = await guardOwnerRequest(request, 'api:owner:rewards:get');
  if (errorResponse) return errorResponse;

  try {
    const refs = getGuildRefs(env.guildId);
    const [metricsSnap, recentOrders, recentPurchases] = await Promise.all([
      refs.monetizationMetrics.doc('summary').get(),
      refs.paymentOrders.orderBy('createdAt', 'desc').limit(25).get(),
      refs.shopPurchases.orderBy('createdAt', 'desc').limit(25).get()
    ]);

    return NextResponse.json({
      metrics: metricsSnap.exists
        ? metricsSnap.data()
        : { totalPaidOrders: 0, totalGrossCents: 0, totalRefunds: 0, totalChargebacks: 0 },
      orders: recentOrders.docs.map((d) => ({ id: d.id, ...d.data() })),
      purchases: recentPurchases.docs.map((d) => ({ id: d.id, ...d.data() }))
    });
  } catch (err) {
    console.error('[api/owner/rewards] GET error:', err.message);
    return NextResponse.json({ error: 'Failed to load owner rewards metrics' }, { status: 500 });
  }
}

export async function POST(request) {
  const { errorResponse, user, env } = await guardOwnerRequest(request, 'api:owner:rewards:post', {
    requireOrigin: true
  });
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json().catch(() => ({}));
    if (body?.action === 'refund_purchase') {
      const purchaseId = String(body?.purchaseId || '').trim();
      const reason = String(body?.reason || 'Owner-issued refund').trim();
      if (!purchaseId) {
        return NextResponse.json({ error: 'purchaseId is required' }, { status: 400 });
      }
      const res = await refundWebTokenShopPurchase(env.guildId, {
        purchaseId,
        actorId: user.discordId,
        reason
      });
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: 'Unknown owner rewards action' }, { status: 400 });
  } catch (err) {
    console.error('[api/owner/rewards] POST error:', err.message);
    return NextResponse.json({ error: err.message || 'Owner rewards action failed' }, { status: 400 });
  }
}
