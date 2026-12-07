import test from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';

import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';
import {
  clearMessageEligibilityCache,
  ensureEconomyBaseline,
  grantMemberTokens,
  grantSeasonXp,
  isEligibleMessageForTokens
} from '../src/services/economyService.js';
import { claimDailyReward, computeDailyStatus } from '../src/services/dailyRewardsService.js';
import {
  claimMissionReward,
  listMemberAchievements,
  listMemberMissions,
  recordMissionProgress
} from '../src/services/missionService.js';
import {
  assertItemSafeAndCosmeticOnly,
  expireTimedInventoryItems,
  purchaseTokenShopItem,
  refundTokenShopPurchase,
  toggleEquipInventoryItem
} from '../src/services/shopService.js';
import { claimBattlePassReward, getMemberBattlePassView } from '../src/services/battlePassService.js';
import {
  createPremiumCheckoutOrder,
  getPremiumPaymentComplianceState,
  processVerifiedPaymentWebhook,
  signPaymentWebhookPayload
} from '../src/services/paymentComplianceService.js';
import { attachEconomyHooks, handleConfirmedEventRewards, handleEligibleMessageReward } from '../src/services/rewardsCoordinator.js';
import { record1v1Match } from '../src/services/matchService.js';
import { startClanEvent, updateEventRegistration, endClanEvent } from '../src/services/eventService.js';
import { getCalendarDayKey, getNextResetAtMs } from '../src/services/economyConstants.js';

function createRewardsMockStore(initial = {}) {
  const collections = new Map();
  let autoId = 0;

  function cloneVal(val) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (val instanceof Timestamp) return Timestamp.fromMillis(val.toMillis());
    if (val instanceof Date) return new Date(val.getTime());
    if (Array.isArray(val)) return val.map(cloneVal);
    if (Object.getPrototypeOf(val) !== Object.prototype) return val;
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneVal(v);
    }
    return out;
  }

  function ensureMap(name) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  }

  for (const [col, docs] of Object.entries(initial)) {
    const map = ensureMap(col);
    for (const [id, data] of Object.entries(docs)) {
      map.set(id, cloneVal(data));
    }
  }

  function makeSnap(id, data, ref) {
    return {
      id,
      ref,
      exists: data !== undefined,
      data: () => (data ? cloneVal(data) : undefined),
      get: (field) => (data ? data[field] : undefined)
    };
  }

  function makeCol(colName) {
    const map = ensureMap(colName);

    const makeRef = (id) => ({
      id,
      async get() {
        return makeSnap(id, map.get(id), this);
      },
      async set(val, opts = {}) {
        const cur = map.get(id) ?? {};
        map.set(id, opts.merge ? { ...cur, ...cloneVal(val) } : cloneVal(val));
      },
      async update(val) {
        const cur = map.get(id);
        if (!cur) throw new Error(`Doc ${colName}/${id} missing`);
        map.set(id, { ...cur, ...cloneVal(val) });
      },
      async delete() {
        map.delete(id);
      }
    });

    const runQuery = (filters = [], orderByField = null, orderDir = 'asc', limitN = null) => ({
      where(field, op, val) {
        return runQuery([...filters, { field, op, val }], orderByField, orderDir, limitN);
      },
      orderBy(field, dir = 'asc') {
        return runQuery(filters, field, dir, limitN);
      },
      limit(n) {
        return runQuery(filters, orderByField, orderDir, n);
      },
      async get() {
        let rows = [...map.entries()].map(([id, data]) => ({ id, data }));
        for (const f of filters) {
          rows = rows.filter(({ data }) => {
            const v = data[f.field];
            if (f.op === '==') return v === f.val;
            if (f.op === '>') return v > f.val;
            if (f.op === '<=') {
              const lhs = v?.toMillis ? v.toMillis() : v;
              const rhs = f.val?.toMillis ? f.val.toMillis() : f.val;
              return lhs <= rhs;
            }
            return true;
          });
        }
        if (orderByField) {
          rows.sort((a, b) => {
            const av = a.data[orderByField]?.toMillis ? a.data[orderByField].toMillis() : (a.data[orderByField] ?? 0);
            const bv = b.data[orderByField]?.toMillis ? b.data[orderByField].toMillis() : (b.data[orderByField] ?? 0);
            return orderDir === 'desc' ? bv - av : av - bv;
          });
        }
        if (limitN) rows = rows.slice(0, limitN);
        const docs = rows.map(({ id, data }) => makeSnap(id, data, makeRef(id)));
        return { empty: docs.length === 0, docs };
      }
    });

    return {
      doc: (id = `auto_${++autoId}`) => makeRef(id),
      where: (f, op, v) => runQuery([{ field: f, op, val: v }]),
      orderBy: (f, dir) => runQuery([], f, dir),
      limit: (n) => runQuery([], null, 'asc', n),
      get: () => runQuery().get()
    };
  }

  return {
    guildId: '1527208292844179617',
    _collections: collections,
    members: makeCol('members'),
    activity: makeCol('activity'),
    matches: makeCol('matches'),
    events: makeCol('events'),
    logs: makeCol('logs'),
    tokenLedger: makeCol('tokenLedger'),
    missions: makeCol('missions'),
    missionProgress: makeCol('missionProgress'),
    achievements: makeCol('achievements'),
    achievementUnlocks: makeCol('achievementUnlocks'),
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
        const tx = {
          get: (ref) => ref.get(),
          set: (ref, val, opts) => ref.set(val, opts),
          update: (ref, val) => ref.update(val)
        };
        return fn(tx);
      }
    }
  };
}

function makeContext(store, overrides = {}) {
  const ctx = {
    env: { guildId: store.guildId },
    store,
    configManager: {
      async getState() {
        return {
          general: {},
          xp: { startingElo: 1000, minElo: 100, eloKFactor: 32, matchWinXp: 50, matchLossXp: 20, matchDrawXp: 30, eventParticipationXp: 100, defaultWinPoints: 10, defaultDrawPoints: 5, levelXpBase: 100 },
          rankTiers: [{ id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0, roleId: null }],
          features: overrides.features ?? { rewardsEnabled: true, shopEnabled: true, battlePassEnabled: true, premiumShopEnabled: false, xpEnabled: true },
          rewards: overrides.rewards ?? {
            timezone: 'Asia/Kolkata',
            messageTokenReward: 2,
            messageTokenCooldownSeconds: 300,
            messageTokenDailyCap: 4,
            dailyTokenCap: 500,
            matchPlayedTokens: 10,
            matchVictoryBonusTokens: 15,
            eventAttendanceTokens: 25,
            matchSeasonXp: 25,
            matchWinSeasonXpBonus: 15,
            eventSeasonXp: 40,
            dailyClaimSeasonXp: 20,
            streakFreezeMaxHeld: 2,
            streakFreezeMonthlyLimit: 2
          }
        };
      }
    }
  };
  return attachEconomyHooks(ctx);
}

test('Asia/Kolkata daily cycle rewards 7 days, blocks duplicates, recovers 1 missed day with Streak Freeze, preserves longestStreak, and unlocks milestones once', async () => {
  const store = createRewardsMockStore({
    members: {
      u1: { discordId: 'u1', isMember: true, xp: 0, elo: 1000, tokens: 0, streakFreezes: 1, clanRankId: 'unranked' }
    }
  });
  await ensureEconomyBaseline(store);
  const context = makeContext(store);

  // Day 1: 2026-12-01 10:00 IST (04:30 UTC)
  const day1Ms = Date.UTC(2026, 11, 1, 4, 30, 0);
  const c1 = await claimDailyReward(context, { userId: 'u1', nowMs: day1Ms });
  assert.equal(c1.claimed, true);
  assert.equal(c1.cycleDay, 1);
  assert.equal(c1.xpEarned, 50);
  assert.equal(c1.baseTokensEarned, 10);
  assert.equal(c1.streak, 1);

  // Duplicate claim same Asia/Kolkata calendar day (23:50 IST = 18:20 UTC) must fail
  const dup = await claimDailyReward(context, { userId: 'u1', nowMs: Date.UTC(2026, 11, 1, 18, 20, 0) });
  assert.equal(dup.claimed, false);
  assert.equal(dup.reason, 'already_claimed');

  // Next reset calculation crosses 00:00 IST cleanly
  const nextReset = getNextResetAtMs(Date.UTC(2026, 11, 1, 18, 20, 0), 'Asia/Kolkata');
  assert.equal(getCalendarDayKey(nextReset, 'Asia/Kolkata'), '2026-12-02');

  // Miss Dec 2 completely; claim Dec 3 -> consumes 1 Streak Freeze to preserve streak (Day 2!)
  const day3Ms = Date.UTC(2026, 11, 3, 5, 0, 0);
  const c2 = await claimDailyReward(context, { userId: 'u1', nowMs: day3Ms });
  assert.equal(c2.claimed, true);
  assert.equal(c2.usedFreeze, true);
  assert.equal(c2.streak, 2);
  assert.equal(c2.xpEarned, 60);
  assert.equal(c2.baseTokensEarned, 15);
  assert.equal((await store.members.doc('u1').get()).get('streakFreezes'), 0);

  // Continue days 3..7 (Dec 4..Dec 8)
  for (let i = 0; i < 5; i += 1) {
    const ms = Date.UTC(2026, 11, 4 + i, 5, 0, 0);
    const res = await claimDailyReward(context, { userId: 'u1', nowMs: ms });
    assert.equal(res.claimed, true);
    if (res.streak === 7) {
      assert.equal(res.cycleDay, 7);
      assert.equal(res.xpEarned, 200);
      assert.equal(res.baseTokensEarned, 75);
      assert.equal(res.milestoneTokensEarned, 100); // 7-day milestone bonus!
      assert.equal(res.newlyUnlockedMilestones[0].id, 'streak_7');
    }
  }

  // Miss 2 full days (no freeze left) -> streak resets to 1, longestStreak stays 7!
  const resetDayMs = Date.UTC(2026, 11, 11, 5, 0, 0);
  const resetRes = await claimDailyReward(context, { userId: 'u1', nowMs: resetDayMs });
  assert.equal(resetRes.streak, 1);
  assert.equal(resetRes.longestStreak, 7);

  // XP, Tokens & Season XP remained strictly separate
  const mAfter = (await store.members.doc('u1').get()).data();
  assert.ok(mAfter.xp > 0);
  assert.ok(mAfter.tokens > 0);
  assert.ok(mAfter.seasonXp > 0);
});

test('Anti-spam message filter, verified match/event token rewards, idempotency, and registration-only guard work cleanly', async () => {
  clearMessageEligibilityCache();
  assert.equal(isEligibleMessageForTokens('u1', 'hi'), false);
  assert.equal(isEligibleMessageForTokens('u1', '!!!!!!!!!!!!'), false);
  assert.equal(isEligibleMessageForTokens('u1', 'Great clan practice tonight team!', 1000), true);
  assert.equal(isEligibleMessageForTokens('u1', 'Great clan practice tonight team!', 2000), false); // duplicate text blocked

  const store = createRewardsMockStore({
    members: {
      p1: { discordId: 'p1', isMember: true, xp: 100, elo: 1000, points: 0, wins: 0, losses: 0, draws: 0, matchesPlayed: 0, clanRankId: 'unranked' },
      p2: { discordId: 'p2', isMember: true, xp: 100, elo: 1000, points: 0, wins: 0, losses: 0, draws: 0, matchesPlayed: 0, clanRankId: 'unranked' }
    },
    events: {
      ev1: { id: 'ev1', title: 'Scrim Night', hostId: 'p1', channelId: 'ch1', registrations: [], attendees: [], status: 'scheduled', xpReward: 100, startsAt: Timestamp.fromMillis(Date.now() + 60_000) }
    }
  });
  await ensureEconomyBaseline(store);
  const context = makeContext(store);

  // Registration alone MUST NOT award event tokens
  await updateEventRegistration(context, 'ev1', 'p1', 'register');
  assert.equal((await store.members.doc('p1').get()).get('tokens') ?? 0, 0);

  // Starting + completing event confirms attendance -> grants 25 ZT & 40 Season XP once
  await startClanEvent(context, 'ev1', 'p1');
  await endClanEvent(context, 'ev1', 'p1', null);
  assert.equal((await store.members.doc('p1').get()).get('tokens'), 25);
  assert.equal((await store.members.doc('p1').get()).get('seasonXp'), 40);

  // Duplicate confirmed event reward attempt is blocked idempotently
  await handleConfirmedEventRewards(context, { eventId: 'ev1', attendees: ['p1'], wasLive: true });
  assert.equal((await store.members.doc('p1').get()).get('tokens'), 25);

  // Verified 1v1 match grants p1 (winner): 10 + 15 = 25 ZT + ach_first_match (30 ZT); p2: 10 ZT + ach_first_match (30 ZT)
  await record1v1Match(context, { player1Id: 'p1', player2Id: 'p2', outcome: 'win', matchRefKey: 'm_verified_1', recordedBy: 'mod1' });
  assert.equal((await store.members.doc('p1').get()).get('tokens'), 25 + 25 + 30);
  assert.equal((await store.members.doc('p2').get()).get('tokens'), 10 + 30);

  // Message token daily cap of 4 ZT enforced cleanly
  clearMessageEligibilityCache();
  await handleEligibleMessageReward(context, { author: { id: 'p2', bot: false }, guild: { id: store.guildId }, content: 'First meaningful strategic discussion message.' });
  await new Promise((r) => setTimeout(r, 2));
  clearMessageEligibilityCache();
  const capped = await grantMemberTokens(context, {
    userId: 'p2',
    amount: 10,
    source: 'message',
    txId: 'msg_test_cap',
    respectDailyCap: true,
    respectSourceCap: { limit: 4 }
  });
  assert.equal(capped.amount, 2); // 4 daily cap - 2 already granted = 2
});

test('Missions, Seasonal Battle Pass, Achievements, Token Shop & Refunds enforce atomicity and anti-pay-to-win policy', async () => {
  const store = createRewardsMockStore({
    members: {
      u1: { discordId: 'u1', isMember: true, xp: 200, elo: 1000, tokens: 500, streakFreezes: 0, clanRankId: 'unranked' }
    }
  });
  await ensureEconomyBaseline(store);
  const context = makeContext(store);

  // Reject unsafe shop item containing pay-to-win terms
  assert.throws(() => assertItemSafeAndCosmeticOnly({ id: 'bad_elo', category: 'title', name: '+100 ELO Boost', description: 'Pay to win' }));

  // Daily mission progression & single claim enforcement
  await recordMissionProgress(context, { userId: 'u1', metric: 'match_played', increment: 1 });
  const claimRes = await claimMissionReward(context, { userId: 'u1', missionId: 'daily_match_participant' });
  assert.equal(claimRes.claimed, true);
  assert.equal(claimRes.tokensEarned, 25);
  const dupClaim = await claimMissionReward(context, { userId: 'u1', missionId: 'daily_match_participant' });
  assert.equal(dupClaim.claimed, false);
  assert.equal(dupClaim.reason, 'already_claimed');

  // Token Shop purchase & equip & refund
  const pur = await purchaseTokenShopItem(context, { userId: 'u1', itemId: 'item_title_nightblade' });
  assert.equal(pur.purchased, true);
  assert.equal(pur.tokensBalance, 525 - 120);

  await toggleEquipInventoryItem(context.store, { userId: 'u1', itemId: 'item_title_nightblade', equip: true });
  assert.equal((await store.members.doc('u1').get()).get('activeCosmetics').title, 'Nightblade');

  // Timed role expires cleanly during scheduler sweep (405 - 250 = 155 ZT left)
  const pastPur = await purchaseTokenShopItem(context, {
    userId: 'u1',
    itemId: 'item_role_patron_7d',
    nowMs: Date.now() - 200 * 3600 * 1000
  });
  assert.equal(pastPur.purchased, true);
  const expired = await expireTimedInventoryItems(context, Date.now());
  assert.equal(expired, 1);

  // Cannot exceed balance (155 ZT < 300 ZT)
  const tooExpensive = await purchaseTokenShopItem(context, { userId: 'u1', itemId: 'item_frame_monochrome' });
  assert.equal(tooExpensive.purchased, false);
  assert.equal(tooExpensive.reason, 'insufficient_tokens');

  // Refund credits tokens back and marks purchase refunded
  const refundRes = await refundTokenShopPurchase(context, { purchaseId: pur.purchaseId, actorId: 'owner1', reason: 'Test refund' });
  assert.equal(refundRes.refunded, true);
  assert.equal((await store.shopPurchases.doc(pur.purchaseId).get()).get('status'), 'refunded');

  // Battle Pass: Grant Season XP separately and claim Tier 1 Free; Premium track denied without entitlement
  await grantSeasonXp(context, { userId: 'u1', amount: 150, source: 'mission', txId: 'bp_test_sxp' });
  const bpView = await getMemberBattlePassView(store, 'u1', 'season_1');
  assert.equal(bpView.level, 1);

  const freeClaim = await claimBattlePassReward(context, { userId: 'u1', level: 1, track: 'free' });
  assert.equal(freeClaim.claimed, true);
  const premDenied = await claimBattlePassReward(context, { userId: 'u1', level: 1, track: 'premium' });
  assert.equal(premDenied.claimed, false);
  assert.equal(premDenied.reason, 'premium_required');

  const ach = await listMemberAchievements(store, 'u1');
  assert.ok(ach.length >= 8);
});

test('Compliance gate blocks unverified premium checkout; HMAC webhook signature, idempotency & chargeback revocation work', async () => {
  const store = createRewardsMockStore({
    members: {
      buyer1: { discordId: 'buyer1', isMember: true, xp: 0, elo: 1000, tokens: 0, battlePassPremium: false }
    }
  });
  await ensureEconomyBaseline(store);

  // 1. Compliance gate blocks live checkout when disabled
  const blockedCtx = makeContext(store, { features: { premiumShopEnabled: false, rewardsEnabled: true } });
  const blockedOrder = await createPremiumCheckoutOrder(blockedCtx, {
    userId: 'buyer1',
    productType: 'battlepass_premium',
    productId: 'season_1',
    env: { PREMIUM_PAYMENTS_ENABLED: 'false', PREMIUM_REGION_ELIGIBLE: 'false' }
  });
  assert.equal(blockedOrder.created, false);
  assert.equal(blockedOrder.status, 403);
  assert.equal(getPremiumPaymentComplianceState({}).checkoutAllowed, false);

  // 2. When explicitly compliance-enabled in sandbox test, server prices from catalog and creates order
  const secret = 'zenyth_test_webhook_signing_secret_32bytes';
  const enabledEnv = {
    PREMIUM_PAYMENTS_ENABLED: 'true',
    PREMIUM_REGION_ELIGIBLE: 'true',
    PAYMENT_WEBHOOK_SECRET: secret,
    PAYMENT_PROVIDER_NAME: 'test_provider'
  };
  const enabledCtx = makeContext(store, { features: { premiumShopEnabled: true, rewardsEnabled: true, battlePassEnabled: true } });
  const orderRes = await createPremiumCheckoutOrder(enabledCtx, {
    userId: 'buyer1',
    productType: 'battlepass_premium',
    productId: 'season_1',
    env: enabledEnv
  });
  assert.equal(orderRes.created, true);
  assert.equal(orderRes.order.amountCents, 999);

  // 3. Forged signature rejected
  const rawSuccess = JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', orderId: orderRes.order.orderId, amountCents: 999 });
  const forged = await processVerifiedPaymentWebhook(enabledCtx, { rawBody: rawSuccess, signatureHeader: 't=123,v1=deadbeef', secret });
  assert.equal(forged.ok, false);
  assert.equal(forged.status, 401);

  // 4. Valid HMAC signature fulfills Battle Pass Premium & creates receipt
  const sig = signPaymentWebhookPayload(rawSuccess, secret);
  const okRes = await processVerifiedPaymentWebhook(enabledCtx, { rawBody: rawSuccess, signatureHeader: sig, secret });
  assert.equal(okRes.ok, true);
  assert.equal((await store.members.doc('buyer1').get()).get('battlePassPremium'), true);
  assert.match((await store.paymentOrders.doc(orderRes.order.orderId).get()).get('receiptNumber'), /^RCPT-/);

  // 5. Replay same webhook eventId is idempotent
  const replay = await processVerifiedPaymentWebhook(enabledCtx, { rawBody: rawSuccess, signatureHeader: sig, secret });
  assert.equal(replay.duplicate, true);
  assert.equal((await store.monetizationMetrics.doc('summary').get()).get('totalPaidOrders'), 1);

  // 6. Chargeback revokes Premium entitlement cleanly
  const rawChargeback = JSON.stringify({ eventId: 'evt_2', eventType: 'payment.chargeback', orderId: orderRes.order.orderId });
  const cbSig = signPaymentWebhookPayload(rawChargeback, secret);
  const cbRes = await processVerifiedPaymentWebhook(enabledCtx, { rawBody: rawChargeback, signatureHeader: cbSig, secret });
  assert.equal(cbRes.ok, true);
  assert.equal((await store.members.doc('buyer1').get()).get('battlePassPremium'), false);
  assert.equal((await store.monetizationMetrics.doc('summary').get()).get('totalChargebacks'), 1);
});
