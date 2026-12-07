import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeBattlePassLevel,
  getCalendarDayKey,
  getCycleDayReward,
  getNextResetAtMs
} from '../src/lib/rewards-constants.js';
import {
  claimWebBattlePassReward,
  claimWebDailyReward,
  claimWebMissionReward,
  getPremiumPaymentComplianceState,
  processWebPaymentWebhook,
  purchaseWebTokenShopItem,
  refundWebTokenShopPurchase,
  signPaymentWebhookPayload
} from '../src/lib/rewards-server.js';

function createDashboardMockRefs() {
  const cols = new Map();
  function colMap(name) {
    if (!cols.has(name)) cols.set(name, new Map());
    return cols.get(name);
  }
  function makeSnap(id, data, ref) {
    return {
      id,
      ref,
      exists: data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
      get: (f) => (data ? data[f] : undefined)
    };
  }
  function makeCol(name) {
    const map = colMap(name);
    const makeRef = (id) => ({
      id,
      async get() { return makeSnap(id, map.get(id), this); },
      async set(v, opts = {}) {
        const cur = map.get(id) ?? {};
        map.set(id, opts.merge ? { ...cur, ...structuredClone(v) } : structuredClone(v));
      },
      async update(v) {
        const cur = map.get(id);
        if (!cur) throw new Error(`${name}/${id} not found`);
        map.set(id, { ...cur, ...structuredClone(v) });
      }
    });
    const runQ = (filters = []) => ({
      where(f, op, v) { return runQ([...filters, { f, op, v }]); },
      async get() {
        let rows = [...map.entries()].map(([id, data]) => ({ id, data }));
        for (const q of filters) {
          rows = rows.filter(({ data }) => (q.op === '==' ? data[q.f] === q.v : true));
        }
        const docs = rows.map(({ id, data }) => makeSnap(id, data, makeRef(id)));
        return { empty: docs.length === 0, docs };
      }
    });
    return {
      doc: (id) => makeRef(id),
      where: (f, op, v) => runQ([{ f, op, v }]),
      get: () => runQ([]).get()
    };
  }
  return {
    members: makeCol('members'),
    activity: makeCol('activity'),
    config: makeCol('config'),
    rankTiers: makeCol('rankTiers'),
    tokenLedger: makeCol('tokenLedger'),
    missions: makeCol('missions'),
    missionProgress: makeCol('missionProgress'),
    shopItems: makeCol('shopItems'),
    inventory: makeCol('inventory'),
    shopPurchases: makeCol('shopPurchases'),
    seasons: makeCol('seasons'),
    battlePassProgress: makeCol('battlePassProgress'),
    paymentOrders: makeCol('paymentOrders'),
    paymentWebhooks: makeCol('paymentWebhooks'),
    monetizationMetrics: makeCol('monetizationMetrics'),
    db: {
      async runTransaction(fn) {
        return fn({ get: (r) => r.get(), set: (r, v, o) => r.set(v, o), update: (r, v) => r.update(v) });
      }
    }
  };
}

test('Asia/Kolkata calendar reset math calculates exact IST midnight boundary', () => {
  // 2026-12-07 23:55 IST = 2026-12-07 18:25 UTC
  const beforeMidnight = Date.UTC(2026, 11, 7, 18, 25, 0);
  // 2026-12-08 00:05 IST = 2026-12-07 18:35 UTC
  const afterMidnight = Date.UTC(2026, 11, 7, 18, 35, 0);

  assert.equal(getCalendarDayKey(beforeMidnight, 'Asia/Kolkata'), '2026-12-07');
  assert.equal(getCalendarDayKey(afterMidnight, 'Asia/Kolkata'), '2026-12-08');
  assert.equal(getNextResetAtMs(beforeMidnight, 'Asia/Kolkata'), Date.UTC(2026, 11, 7, 18, 30, 0));
  assert.equal(getCycleDayReward(7).tokens, 75);
  assert.equal(computeBattlePassLevel(350, 100, 30), 3);
});

test('Dashboard transactional daily claim, shop purchase/refund, Battle Pass, and webhook verification behave identically to bot', async () => {
  const refs = createDashboardMockRefs();
  await refs.members.doc('u1').set({ discordId: 'u1', isMember: true, xp: 0, elo: 1000, tokens: 0, seasonXp: 0 });
  await refs.missionProgress.doc('u1__daily_match_participant__2026-12-07').set({
    discordId: 'u1',
    missionId: 'daily_match_participant',
    type: 'daily',
    periodKey: '2026-12-07',
    progress: 1,
    target: 1,
    completed: true,
    claimed: false
  });

  const nowMs = Date.UTC(2026, 11, 7, 5, 0, 0); // 10:30 IST
  const d1 = await claimWebDailyReward('1527208292844179617', 'u1', nowMs, refs);
  assert.equal(d1.claimed, true);
  assert.equal(d1.tokensEarned, 10);

  const dDup = await claimWebDailyReward('1527208292844179617', 'u1', nowMs + 60_000, refs);
  assert.equal(dDup.claimed, false);
  assert.equal(dDup.reason, 'already_claimed');

  const mClaim = await claimWebMissionReward('1527208292844179617', 'u1', 'daily_match_participant', nowMs, refs);
  assert.equal(mClaim.claimed, true);
  assert.equal(mClaim.tokensEarned, 25);

  await refs.members.doc('u1').update({ tokens: 200 });
  const pur = await purchaseWebTokenShopItem('1527208292844179617', 'u1', 'item_title_nightblade', nowMs, refs);
  assert.equal(pur.purchased, true);
  assert.equal(pur.tokensBalance, 80);

  const refRes = await refundWebTokenShopPurchase('1527208292844179617', { purchaseId: pur.purchaseId, actorId: 'owner1' }, nowMs, refs);
  assert.equal(refRes.tokensBalance, 200);

  // Seasonal mission grants Battle Pass Season XP -> unlocks Battle Pass Level 1+ Free
  await refs.missionProgress.doc('u1__season_challenger__season_1').set({
    discordId: 'u1',
    missionId: 'season_challenger',
    type: 'seasonal',
    periodKey: 'season_1',
    progress: 15,
    target: 15,
    completed: true,
    claimed: false
  });
  const sMissionRes = await claimWebMissionReward('1527208292844179617', 'u1', 'season_challenger', nowMs, refs);
  assert.equal(sMissionRes.claimed, true);
  assert.equal(sMissionRes.seasonXpEarned, 300);

  const bpRes = await claimWebBattlePassReward('1527208292844179617', 'u1', 1, 'free', 'season_1', nowMs, refs);
  assert.equal(bpRes.claimed, true);

  // Compliance check defaults disabled
  assert.equal(getPremiumPaymentComplianceState({}).checkoutAllowed, false);

  // Webhook fulfillment & refund
  const secret = 'dashboard_webhook_secret_key_1234';
  await refs.paymentOrders.doc('ord_web_1').set({
    orderId: 'ord_web_1',
    discordId: 'u1',
    productType: 'premium_item',
    productId: 'prem_frame_celestial',
    productName: 'Celestial Eclipse Frame',
    category: 'frame',
    cosmeticValue: 'Celestial Eclipse Frame',
    amountCents: 499,
    status: 'pending'
  });

  const body1 = JSON.stringify({ eventId: 'web_evt_1', eventType: 'payment.succeeded', orderId: 'ord_web_1', amountCents: 499 });
  const sig1 = signPaymentWebhookPayload(body1, secret, Math.floor(nowMs / 1000));
  const wh1 = await processWebPaymentWebhook({ guildId: '1527208292844179617', rawBody: body1, signatureHeader: sig1, secret, nowMs, refsOverride: refs });
  assert.equal(wh1.ok, true);
  assert.equal((await refs.inventory.doc('u1__prem_frame_celestial').get()).exists, true);
});
