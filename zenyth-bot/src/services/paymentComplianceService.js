import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import { assertItemSafeAndCosmeticOnly, listShopItems } from './shopService.js';

/**
 * Check whether live real-money premium checkout is enabled & compliance-verified.
 * Unless explicitly enabled with configured webhook signing secret AND compliance flag,
 * real-money checkout remains blocked cleanly.
 */
export function getPremiumPaymentComplianceState(env = process.env, guildFeatures = {}) {
  const paymentsEnabledFlag = String(env.PREMIUM_PAYMENTS_ENABLED || '').toLowerCase() === 'true';
  const regionComplianceVerified = String(env.PREMIUM_REGION_ELIGIBLE || '').toLowerCase() === 'true';
  const hasWebhookSecret = Boolean(env.PAYMENT_WEBHOOK_SECRET && env.PAYMENT_WEBHOOK_SECRET.trim().length >= 16);
  const featureFlagEnabled = guildFeatures?.premiumShopEnabled === true;

  const checkoutAllowed =
    paymentsEnabledFlag && regionComplianceVerified && hasWebhookSecret && featureFlagEnabled;

  let blockReason = null;
  if (!paymentsEnabledFlag || !regionComplianceVerified) {
    blockReason = 'Premium real-money checkout is disabled pending Discord Monetization / regional payment provider eligibility confirmation.';
  } else if (!hasWebhookSecret) {
    blockReason = 'Payment webhook signing secret is not configured on the server.';
  } else if (!featureFlagEnabled) {
    blockReason = 'Premium Cosmetic Shop feature toggle is disabled in guild configuration.';
  }

  return {
    checkoutAllowed,
    paymentsEnabledFlag,
    regionComplianceVerified,
    hasWebhookSecret,
    featureFlagEnabled,
    provider: env.PAYMENT_PROVIDER_NAME || 'disabled_compliance_gate',
    blockReason
  };
}

/**
 * Compute and timing-safe verify an HMAC-SHA256 webhook signature header (`t=<ts>,v1=<hex>` or `<hex>`).
 */
export function signPaymentWebhookPayload(rawBody, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return `t=${timestampSec},v1=${mac}`;
}

export function verifyPaymentWebhookSignature({
  rawBody,
  signatureHeader,
  secret,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300
}) {
  if (!secret || typeof secret !== 'string' || secret.length < 16) return false;
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;

  let tsStr = null;
  let sigHex = null;
  if (signatureHeader.includes('v1=')) {
    for (const part of signatureHeader.split(',')) {
      const [k, v] = part.split('=').map((s) => s.trim());
      if (k === 't') tsStr = v;
      if (k === 'v1') sigHex = v;
    }
  }

  if (!tsStr || !sigHex || !/^\d+$/.test(tsStr) || !/^[a-f0-9]{64}$/i.test(sigHex)) {
    return false;
  }

  const tsNum = Number(tsStr);
  if (Math.abs(nowSec - tsNum) > toleranceSec) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${tsStr}.${rawBody}`)
    .digest('hex');

  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(sigHex.toLowerCase(), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Create a server-side premium order (always priced from server catalog, never client prices).
 * Blocked cleanly when compliance gate is not enabled.
 */
export async function createPremiumCheckoutOrder(context, {
  userId,
  productType,
  productId,
  env = process.env,
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  const compliance = getPremiumPaymentComplianceState(env, state.features);

  if (!compliance.checkoutAllowed) {
    return {
      created: false,
      status: 403,
      reason: 'compliance_blocked',
      message: compliance.blockReason
    };
  }

  let catalogPriceCents = 0;
  let productName = '';
  let category = 'frame';
  let cosmeticValue = null;

  if (productType === 'battlepass_premium') {
    const seasonSnap = await store.seasons.doc(productId || 'season_1').get();
    if (!seasonSnap.exists) {
      return { created: false, status: 404, reason: 'season_not_found', message: 'Battle Pass season not found.' };
    }
    const season = seasonSnap.data();
    catalogPriceCents = Math.max(100, Number(season.premiumPriceUsdCents) || 999);
    productName = `${season.name} · Premium Battle Pass`;
  } else if (productType === 'premium_item') {
    const items = await listShopItems(store, { storeType: 'premium', activeOnly: true });
    const item = items.find((i) => i.id === productId);
    if (!item || !item.priceUsdCents) {
      return { created: false, status: 404, reason: 'item_not_found', message: 'Premium cosmetic item not found.' };
    }
    assertItemSafeAndCosmeticOnly(item);
    catalogPriceCents = Math.max(100, Number(item.priceUsdCents));
    productName = item.name;
    category = item.category;
    cosmeticValue = item.cosmeticValue || item.name;
  } else {
    return { created: false, status: 400, reason: 'invalid_product_type', message: 'Invalid premium product type.' };
  }

  const orderId = `ord_${userId}_${crypto.randomUUID().slice(0, 12)}`;
  const orderRecord = {
    orderId,
    discordId: userId,
    productType,
    productId,
    productName,
    category,
    cosmeticValue,
    amountCents: catalogPriceCents,
    currency: 'USD',
    status: 'pending',
    provider: compliance.provider,
    receiptNumber: null,
    grantedInventoryId: null,
    createdAt: Timestamp.fromMillis(nowMs),
    updatedAt: Timestamp.fromMillis(nowMs)
  };

  await store.paymentOrders.doc(orderId).set(orderRecord);
  return {
    created: true,
    status: 201,
    order: orderRecord
  };
}

/**
 * Process a verified server-side payment webhook event idempotently:
 * - payment.succeeded -> fulfill cosmetic / Battle Pass Premium + generate receipt + increment metrics
 * - payment.refunded / payment.chargeback -> revoke granted item / premium flag + update metrics
 */
export async function processVerifiedPaymentWebhook(context, {
  rawBody,
  signatureHeader,
  secret = process.env.PAYMENT_WEBHOOK_SECRET,
  nowMs = Date.now()
}) {
  const verified = verifyPaymentWebhookSignature({
    rawBody,
    signatureHeader,
    secret,
    nowSec: Math.floor(nowMs / 1000)
  });

  if (!verified) {
    return { ok: false, status: 401, reason: 'invalid_signature', message: 'Invalid or expired webhook signature.' };
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, reason: 'invalid_json', message: 'Malformed webhook payload.' };
  }

  const eventId = String(payload?.eventId || '').trim();
  const eventType = String(payload?.eventType || '').trim();
  const orderId = String(payload?.orderId || '').trim();
  if (!eventId || !eventType || !orderId) {
    return { ok: false, status: 400, reason: 'missing_fields', message: 'eventId, eventType, and orderId are required.' };
  }

  const { store } = context;
  const webhookRef = store.paymentWebhooks.doc(eventId);
  const orderRef = store.paymentOrders.doc(orderId);
  const metricsRef = store.monetizationMetrics.doc('summary');

  return store.db.runTransaction(async (tx) => {
    const [whSnap, ordSnap, metricsSnap] = await Promise.all([
      tx.get(webhookRef),
      tx.get(orderRef),
      tx.get(metricsRef)
    ]);

    if (whSnap.exists) {
      return { ok: true, status: 200, duplicate: true, eventId, message: 'Webhook already processed (idempotent).' };
    }
    if (!ordSnap.exists) {
      return { ok: false, status: 404, reason: 'order_not_found', message: `Order ${orderId} not found.` };
    }

    const order = ordSnap.data();
    const memberRef = store.members.doc(order.discordId);
    const invId = order.productType === 'premium_item' ? `${order.discordId}__${order.productId}` : null;
    const invRef = invId ? store.inventory.doc(invId) : null;
    const bpRef = order.productType === 'battlepass_premium'
      ? store.battlePassProgress.doc(`${order.productId || 'season_1'}__${order.discordId}`)
      : null;

    const memberSnap = await tx.get(memberRef);
    const invSnap = invRef ? await tx.get(invRef) : null;
    const bpSnap = bpRef ? await tx.get(bpRef) : null;

    const metrics = metricsSnap.exists
      ? metricsSnap.data()
      : { totalPaidOrders: 0, totalGrossCents: 0, totalRefunds: 0, totalChargebacks: 0 };

    if (eventType === 'payment.succeeded') {
      if (Number(payload.amountCents) !== Number(order.amountCents)) {
        return { ok: false, status: 400, reason: 'amount_mismatch', message: 'Webhook amount does not match server order price.' };
      }

      const receiptNumber = order.receiptNumber || `RCPT-${orderId.toUpperCase()}`;
      if (order.status !== 'paid') {
        if (order.productType === 'battlepass_premium' && bpRef) {
          if (memberSnap.exists) {
            tx.update(memberRef, { battlePassPremium: true, updatedAt: Field.serverTimestamp() });
          }
          tx.set(
            bpRef,
            {
              seasonId: order.productId || 'season_1',
              discordId: order.discordId,
              hasPremium: true,
              seasonXp: bpSnap?.exists ? Number(bpSnap.get('seasonXp')) || 0 : 0,
              updatedAt: Timestamp.fromMillis(nowMs)
            },
            { merge: true }
          );
        } else if (order.productType === 'premium_item' && invRef) {
          tx.set(
            invRef,
            {
              id: invId,
              discordId: order.discordId,
              itemId: order.productId,
              itemName: order.productName,
              category: order.category,
              storeType: 'premium',
              cosmeticValue: order.cosmeticValue || order.productName,
              roleId: null,
              quantity: 1,
              equipped: false,
              permanent: true,
              expiresAt: null,
              expired: false,
              purchaseId: orderId,
              acquiredAt: Timestamp.fromMillis(nowMs),
              updatedAt: Timestamp.fromMillis(nowMs)
            },
            { merge: true }
          );
        }

        tx.set(
          metricsRef,
          {
            totalPaidOrders: (Number(metrics.totalPaidOrders) || 0) + 1,
            totalGrossCents: (Number(metrics.totalGrossCents) || 0) + Number(order.amountCents),
            updatedAt: Timestamp.fromMillis(nowMs)
          },
          { merge: true }
        );
      }

      tx.update(orderRef, {
        status: 'paid',
        receiptNumber,
        providerEventId: eventId,
        grantedInventoryId: invId,
        updatedAt: Timestamp.fromMillis(nowMs)
      });
    } else if (eventType === 'payment.refunded' || eventType === 'payment.chargeback') {
      const nextStatus = eventType === 'payment.chargeback' ? 'chargeback' : 'refunded';
      if (order.productType === 'battlepass_premium' && bpRef) {
        if (memberSnap.exists) {
          tx.update(memberRef, { battlePassPremium: false, updatedAt: Field.serverTimestamp() });
        }
        tx.set(bpRef, { hasPremium: false, updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
      } else if (invRef && invSnap?.exists) {
        tx.update(invRef, {
          quantity: 0,
          equipped: false,
          expired: true,
          revokedReason: nextStatus,
          updatedAt: Timestamp.fromMillis(nowMs)
        });
      }

      tx.update(orderRef, {
        status: nextStatus,
        providerEventId: eventId,
        updatedAt: Timestamp.fromMillis(nowMs)
      });

      tx.set(
        metricsRef,
        {
          totalRefunds: (Number(metrics.totalRefunds) || 0) + (nextStatus === 'refunded' ? 1 : 0),
          totalChargebacks: (Number(metrics.totalChargebacks) || 0) + (nextStatus === 'chargeback' ? 1 : 0),
          updatedAt: Timestamp.fromMillis(nowMs)
        },
        { merge: true }
      );
    } else {
      return { ok: false, status: 400, reason: 'unsupported_event', message: `Unsupported webhook event: ${eventType}` };
    }

    tx.set(webhookRef, {
      eventId,
      eventType,
      orderId,
      signatureVerified: true,
      processedAt: Timestamp.fromMillis(nowMs)
    });

    return { ok: true, status: 200, duplicate: false, eventId, eventType, orderId };
  });
}
