import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import { computeLevelFromXp } from '../database/schema.js';
import { buildRankProgressionFields } from './memberSyncService.js';
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_MISSIONS,
  DEFAULT_REWARDS_TIMEZONE,
  DEFAULT_SHOP_ITEMS,
  getCalendarDayKey,
  getDefaultSeason1
} from './economyConstants.js';

const recentMessageSignatures = new Map();

/**
 * Compute an in-memory ephemeral normalized hash for spam/duplicate message detection
 * without storing message contents anywhere in Firestore.
 */
export function isEligibleMessageForTokens(userId, content, nowMs = Date.now(), minLength = 10) {
  const normalized = String(content ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (normalized.length < minLength) return false;
  // Exclude pure punctuation/emoji spam
  if (!/[a-z0-9]/i.test(normalized)) return false;

  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  const prev = recentMessageSignatures.get(userId);
  if (prev && prev.digest === digest && nowMs - prev.atMs < 10 * 60 * 1000) {
    return false;
  }
  recentMessageSignatures.set(userId, { digest, atMs: nowMs });
  if (recentMessageSignatures.size > 5000) {
    const firstKey = recentMessageSignatures.keys().next().value;
    if (firstKey) recentMessageSignatures.delete(firstKey);
  }
  return true;
}

export function clearMessageEligibilityCache() {
  recentMessageSignatures.clear();
}

/**
 * Ensure default missions, achievements, token/premium shop items, and active Season 1
 * exist in Firestore without overwriting administrator customizations.
 */
export async function ensureEconomyBaseline(store) {
  const ops = [];

  for (const mission of DEFAULT_MISSIONS) {
    const ref = store.missions.doc(mission.id);
    ops.push(
      ref.get().then((snap) => {
        if (!snap.exists) {
          return ref.set({
            ...mission,
            createdAt: Field.serverTimestamp(),
            updatedAt: Field.serverTimestamp()
          });
        }
        return null;
      })
    );
  }

  for (const ach of DEFAULT_ACHIEVEMENTS) {
    const ref = store.achievements.doc(ach.id);
    ops.push(
      ref.get().then((snap) => {
        if (!snap.exists) {
          return ref.set({
            ...ach,
            createdAt: Field.serverTimestamp(),
            updatedAt: Field.serverTimestamp()
          });
        }
        return null;
      })
    );
  }

  for (const item of DEFAULT_SHOP_ITEMS) {
    const ref = store.shopItems.doc(item.id);
    ops.push(
      ref.get().then((snap) => {
        if (!snap.exists) {
          return ref.set({
            ...item,
            soldCount: 0,
            createdAt: Field.serverTimestamp(),
            updatedAt: Field.serverTimestamp()
          });
        }
        return null;
      })
    );
  }

  const s1Ref = store.seasons.doc('season_1');
  ops.push(
    s1Ref.get().then((snap) => {
      if (!snap.exists) {
        return s1Ref.set({
          ...getDefaultSeason1(),
          createdAt: Field.serverTimestamp(),
          updatedAt: Field.serverTimestamp()
        });
      }
      return null;
    })
  );

  await Promise.all(ops);
}

/**
 * Compute daily earned tokens cleanly from tokenLedger for cap enforcement.
 */
async function getDailyTokensEarnedBySource(store, userId, dayKey, sourceFilter = null) {
  let query = store.tokenLedger
    .where('discordId', '==', userId)
    .where('dayKey', '==', dayKey);
  if (sourceFilter) {
    query = query.where('source', '==', sourceFilter);
  }
  const snap = await query.get();
  let sum = 0;
  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.currency === 'tokens' && d.type === 'credit') {
      sum += Number(d.amount) || 0;
    }
  }
  return sum;
}

/**
 * Atomically grant Zenyth Tokens with deterministic idempotency (`txId`),
 * preventing duplicate payouts and optionally applying a daily cap.
 */
export async function grantMemberTokens(context, {
  userId,
  amount,
  source,
  txId,
  referenceId = null,
  note = '',
  respectDailyCap = false,
  respectSourceCap = null,
  nowMs = Date.now(),
  timezone = DEFAULT_REWARDS_TIMEZONE
}) {
  const { store, configManager } = context;
  const requested = Math.max(0, Math.round(Number(amount) || 0));
  if (!requested) return { granted: false, reason: 'zero_amount', amount: 0 };
  if (!txId || typeof txId !== 'string') {
    throw new Error('txId is required for idempotent token grants.');
  }

  const state = configManager ? await configManager.getState() : {};
  const rewardsCfg = state.rewards ?? {};
  const features = state.features ?? {};
  if (features.rewardsEnabled === false) {
    return { granted: false, reason: 'rewards_disabled', amount: 0 };
  }

  const tz = rewardsCfg.timezone || timezone || DEFAULT_REWARDS_TIMEZONE;
  const dayKey = getCalendarDayKey(nowMs, tz);

  let finalAmount = requested;
  if (respectDailyCap || respectSourceCap) {
    if (respectSourceCap && respectSourceCap.limit > 0) {
      const usedSource = await getDailyTokensEarnedBySource(store, userId, dayKey, source);
      finalAmount = Math.min(finalAmount, Math.max(0, respectSourceCap.limit - usedSource));
    }
    if (respectDailyCap && (Number(rewardsCfg.dailyTokenCap) || 500) > 0) {
      const usedDay = await getDailyTokensEarnedBySource(store, userId, dayKey, null);
      finalAmount = Math.min(finalAmount, Math.max(0, (Number(rewardsCfg.dailyTokenCap) || 500) - usedDay));
    }
  }

  if (finalAmount <= 0) {
    return { granted: false, reason: 'daily_cap_reached', amount: 0 };
  }

  const memberRef = store.members.doc(userId);
  const ledgerRef = store.tokenLedger.doc(txId);

  return store.db.runTransaction(async (tx) => {
    const [memberSnap, ledgerSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(ledgerRef)
    ]);

    if (ledgerSnap.exists) {
      return {
        granted: false,
        duplicate: true,
        reason: 'duplicate_tx',
        txId,
        amount: 0,
        tokens: memberSnap.exists ? Number(memberSnap.get('tokens')) || 0 : 0
      };
    }

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { granted: false, reason: 'not_active_member', amount: 0 };
    }

    const prevTokens = Math.max(0, Number(memberSnap.get('tokens')) || 0);
    const nextTokens = prevTokens + finalAmount;
    const prevLifetime = Math.max(0, Number(memberSnap.get('lifetimeTokensEarned')) || 0);

    tx.update(memberRef, {
      tokens: nextTokens,
      lifetimeTokensEarned: prevLifetime + finalAmount,
      updatedAt: Field.serverTimestamp()
    });

    tx.set(ledgerRef, {
      txId,
      discordId: userId,
      type: 'credit',
      currency: 'tokens',
      amount: finalAmount,
      balanceAfter: nextTokens,
      source,
      referenceId,
      dayKey,
      note: String(note ?? '').slice(0, 200),
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return {
      granted: true,
      txId,
      amount: finalAmount,
      tokens: nextTokens,
      dayKey
    };
  });
}

/**
 * Atomically award Battle Pass Season XP (completely separate from normal XP & Tokens).
 */
export async function grantSeasonXp(context, {
  userId,
  amount,
  source,
  txId,
  seasonId = 'season_1',
  referenceId = null,
  note = '',
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const safeAmount = Math.max(0, Math.round(Number(amount) || 0));
  if (!safeAmount) return { granted: false, reason: 'zero_amount', amount: 0 };

  const state = configManager ? await configManager.getState() : {};
  if (state.features?.battlePassEnabled === false) {
    return { granted: false, reason: 'battlepass_disabled', amount: 0 };
  }

  const memberRef = store.members.doc(userId);
  const seasonRef = store.seasons.doc(seasonId);
  const progressRef = store.battlePassProgress.doc(`${seasonId}__${userId}`);
  const ledgerRef = store.tokenLedger.doc(txId);

  return store.db.runTransaction(async (tx) => {
    const [memberSnap, seasonSnap, progressSnap, ledgerSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(seasonRef),
      tx.get(progressRef),
      tx.get(ledgerRef)
    ]);

    if (ledgerSnap.exists) {
      return { granted: false, duplicate: true, txId, amount: 0 };
    }
    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { granted: false, reason: 'not_active_member', amount: 0 };
    }

    const seasonData = seasonSnap.exists ? seasonSnap.data() : getDefaultSeason1();
    if (seasonData.status !== 'active') {
      return { granted: false, reason: 'season_inactive', amount: 0 };
    }

    const xpPerLevel = Math.max(1, Number(seasonData.xpPerLevel) || 100);
    const maxLevel = Math.max(1, Number(seasonData.maxLevel) || 30);
    const maxSeasonXp = xpPerLevel * maxLevel;

    const prevSeasonXp = progressSnap.exists ? Math.max(0, Number(progressSnap.get('seasonXp')) || 0) : 0;
    const nextSeasonXp = Math.min(maxSeasonXp, prevSeasonXp + safeAmount);
    const nextLevel = Math.min(maxLevel, Math.floor(nextSeasonXp / xpPerLevel));
    const prevLevel = Math.min(maxLevel, Math.floor(prevSeasonXp / xpPerLevel));

    tx.update(memberRef, {
      seasonXp: nextSeasonXp,
      activeSeasonId: seasonId,
      updatedAt: Field.serverTimestamp()
    });

    tx.set(
      progressRef,
      {
        seasonId,
        discordId: userId,
        seasonXp: nextSeasonXp,
        level: nextLevel,
        hasPremium: progressSnap.exists
          ? Boolean(progressSnap.get('hasPremium'))
          : Boolean(memberSnap.get('battlePassPremium')),
        claimedFreeLevels: progressSnap.exists ? (progressSnap.get('claimedFreeLevels') ?? []) : [],
        claimedPremiumLevels: progressSnap.exists ? (progressSnap.get('claimedPremiumLevels') ?? []) : [],
        updatedAt: Timestamp.fromMillis(nowMs)
      },
      { merge: true }
    );

    tx.set(ledgerRef, {
      txId,
      discordId: userId,
      type: 'credit',
      currency: 'seasonXp',
      amount: safeAmount,
      balanceAfter: nextSeasonXp,
      source,
      referenceId,
      dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
      note: String(note ?? '').slice(0, 200),
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return {
      granted: true,
      txId,
      amount: safeAmount,
      seasonXp: nextSeasonXp,
      level: nextLevel,
      leveledUp: nextLevel > prevLevel
    };
  });
}

/**
 * Helper to apply non-competitive XP + ledger inside an existing transaction if needed,
 * or query a member's wallet snapshot and recent ledger history.
 */
export async function getMemberWalletSummary(store, userId, limit = 15) {
  const [memberSnap, ledgerSnap] = await Promise.all([
    store.members.doc(userId).get(),
    store.tokenLedger
      .where('discordId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get()
  ]);

  if (!memberSnap.exists) return null;
  const m = memberSnap.data();

  return {
    discordId: userId,
    xp: Number(m.xp) || 0,
    tokens: Number(m.tokens) || 0,
    lifetimeTokensEarned: Number(m.lifetimeTokensEarned) || 0,
    lifetimeTokensSpent: Number(m.lifetimeTokensSpent) || 0,
    seasonXp: Number(m.seasonXp) || 0,
    activeSeasonId: m.activeSeasonId || 'season_1',
    battlePassPremium: Boolean(m.battlePassPremium),
    streak: Number(m.streak) || 0,
    longestStreak: Number(m.longestStreak) || 0,
    streakFreezes: Number(m.streakFreezes) || 0,
    lastDailyClaimDay: m.lastDailyClaimDay || null,
    totalDailyClaims: Number(m.totalDailyClaims) || 0,
    milestonesUnlocked: Array.isArray(m.milestonesUnlocked) ? m.milestonesUnlocked : [],
    activeCosmetics: m.activeCosmetics || {},
    recentTransactions: ledgerSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
  };
}

/**
 * Compute XP + rank tier update object cleanly when granting normal XP inside rewards flows.
 */
export function buildMemberXpUpdate(memberData, addXp, xpConfig = {}, rankTiers = []) {
  const nextXp = (Number(memberData.xp) || 0) + Math.max(0, Math.round(Number(addXp) || 0));
  const prog = buildRankProgressionFields(memberData, memberData.elo ?? xpConfig.startingElo ?? 1000, nextXp, rankTiers);
  const nextLevel = computeLevelFromXp(nextXp, xpConfig.levelXpBase ?? 100);
  return {
    nextXp,
    nextTier: prog.calculatedTier,
    nextLevel,
    fields: {
      xp: nextXp,
      ...prog.fields
    }
  };
}
