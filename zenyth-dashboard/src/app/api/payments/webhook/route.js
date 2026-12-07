import { NextResponse } from 'next/server';
import { getDashboardServerEnv } from '../../../../lib/env';
import { processWebPaymentWebhook } from '../../../../lib/rewards-server';
import { checkRateLimit, getClientIp } from '../../../../lib/security';

export const dynamic = 'force-dynamic';

/**
 * Signed Payment Webhook Receiver.
 * Rejects unsigned/forged/expired requests and enforces transactional idempotency.
 */
export async function POST(request) {
  const rl = checkRateLimit(`api:payments:webhook:${getClientIp(request)}`, { limit: 60, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  let env;
  try {
    env = getDashboardServerEnv();
  } catch {
    return NextResponse.json({ error: 'Server configuration invalid' }, { status: 500 });
  }

  try {
    const rawBody = await request.text();
    const signatureHeader = request.headers.get('x-zenyth-signature') || request.headers.get('stripe-signature') || '';
    const res = await processWebPaymentWebhook({
      guildId: env.guildId,
      rawBody,
      signatureHeader,
      secret: process.env.PAYMENT_WEBHOOK_SECRET
    });
    return NextResponse.json(res, { status: res.status || (res.ok ? 200 : 400) });
  } catch (err) {
    console.error('[api/payments/webhook] Error:', err.message);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
