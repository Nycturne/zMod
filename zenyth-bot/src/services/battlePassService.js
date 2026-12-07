import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import {
  DEFAULT_REWARDS_TIMEZONE,
  computeBattlePassLevel,
  getCalendarDayKey,
  getDefaultSeason1
} from './economyConstants.js';

export async function getActiveSeason(store, seasonId = 'season_1') {
  const snap = await store.seasons.doc(seasonId).get();
  if (snap.exists) {
    return { seasonId: snap.id, ...snap.data() };
  }
  return getDefaultSeason1();
}

export async function getMemberBattlePassView(store, userId, seasonId = 'season_1') {
  const [season, progressSnap, memberSnap, allSeasonsSnap] = await Promise.all([
    getActiveSeason(store, seasonId),
    store.battlePassProgress.doc(`${seasonId}__${userId}`).get(),
    store.members.doc(userId).get(),
    store.seasons.get()
  ]);

  const progress = progressSnap.exists
    ? progressSnap.data()
    : {
        seasonId: season.seasonId,
        discordId: userId,
        seasonXp: 0,
        level: 0,
        hasPremium: memberSnap.exists ? Boolean(memberSnap.get('battlePassPremium')) : false,
        claimedFreeLevels: [],
        claimedPremiumLevels: []
      };

  const seasonXp = Number(progress.seasonXp) || 0;
  const xpPerLevel = Math.max(1, Number(season.xpPerLevel) || 100);
  const maxLevel = Math.max(1, Number(season.maxLevel) || 30);
  const level = computeBattlePassLevel(seasonXp, xpPerLevel, maxLevel);
  const nextLevelXp = level >= maxLevel ? maxLevel * xpPerLevel : (level + 1) * xpPerLevel;
  const currentLevelBaseXp = level * xpPerLevel;

  const claimedFree = new Set(Array.isArray(progress.claimedFreeLevels) ? progress.claimedFreeLevels : []);
  const claimedPremium = new Set(Array.isArray(progress.claimedPremiumLevels) ? progress.claimedPremiumLevels : []);
  const hasPremium = Boolean(progress.hasPremium || memberSnap.get?.('battlePassPremium'));

  const tiers = (season.tiers || []).map((t) => ({
    ...t,
    unlocked: level >= t.level,
    freeClaimed: claimedFree.has(t.level),
    premiumClaimed: claimedPremium.has(t.level),
    canClaimFree: level >= t.level && !claimedFree.has(t.level) && Boolean(t.freeReward),
    canClaimPremium: hasPremium && level >= t.level && !claimedPremium.has(t.level) && Boolean(t.premiumReward)
  }));

  const seasonHistory = allSeasonsSnap.docs
    .map((d) => ({ seasonId: d.id, ...d.data() }))
    .filter((s) => s.status === 'archived');

  return {
    season,
    seasonXp,
    level,
    maxLevel,
    xpPerLevel,
    currentLevelProgressXp: seasonXp - currentLevelBaseXp,
    xpNeededForNextLevel: level >= maxLevel ? 0 : nextLevelXp - seasonXp,
    hasPremium,
    tiers,
    claimedFreeLevels: [...claimedFree],
    claimedPremiumLevels: [...claimedPremium],
    seasonHistory
  };
}

/**
 * Claim a specific Battle Pass tier reward (or all currently claimable unlocked rewards) atomically.
 * Prevents duplicate claims across Free and Premium tracks.
 */
export async function claimBattlePassReward(context, {
  userId,
  level,
  track = 'free',
  seasonId = 'season_1',
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  if (state.features?.battlePassEnabled === false) {
    return { claimed: false, reason: 'battlepass_disabled', message: 'Battle Pass is currently disabled.' };
  }
  if (track !== 'free' && track !== 'premium') {
    return { claimed: false, reason: 'invalid_track', message: 'Track must be "free" or "premium".' };
  }

  const targetLevel = Math.floor(Number(level) || 0);
  const season = await getActiveSeason(store, seasonId);
  const tier = (season.tiers || []).find((t) => t.level === targetLevel);
  if (!tier) {
    return { claimed: false, reason: 'invalid_level', message: `Battle Pass tier ${targetLevel} does not exist.` };
  }

  const reward = track === 'free' ? tier.freeReward : tier.premiumReward;
  if (!reward) {
    return { claimed: false, reason: 'no_reward', message: `No ${track} reward exists on tier ${targetLevel}.` };
  }

  const memberRef = store.members.doc(userId);
  const progressRef = store.battlePassProgress.doc(`${season.seasonId}__${userId}`);
  const txId = `bp_${season.seasonId}_${track}_${targetLevel}_${userId}`;
  const ledgerRef = store.tokenLedger.doc(txId);

  return store.db.runTransaction(async (tx) => {
    const [memberSnap, progressSnap, ledgerSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(progressRef),
      tx.get(ledgerRef)
    ]);

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { claimed: false, reason: 'not_active_member', message: 'Active Zenyth membership required.' };
    }

    const pData = progressSnap.exists
      ? progressSnap.data()
      : { seasonXp: Number(memberSnap.get('seasonXp')) || 0, claimedFreeLevels: [], claimedPremiumLevels: [], hasPremium: Boolean(memberSnap.get('battlePassPremium')) };

    const xpPerLevel = Math.max(1, Number(season.xpPerLevel) || 100);
    const maxLevel = Math.max(1, Number(season.maxLevel) || 30);
    const currentLevel = computeBattlePassLevel(Number(pData.seasonXp) || 0, xpPerLevel, maxLevel);
    const hasPremium = Boolean(pData.hasPremium || memberSnap.get('battlePassPremium'));

    if (currentLevel < targetLevel) {
      return {
        claimed: false,
        reason: 'level_not_reached',
        message: `You are Battle Pass Level **${currentLevel}**; reach Level **${targetLevel}** first.`
      };
    }

    if (track === 'premium' && !hasPremium) {
      return {
        claimed: false,
        reason: 'premium_required',
        message: 'Premium Battle Pass entitlement is required for Premium track rewards.'
      };
    }

    const claimedField = track === 'free' ? 'claimedFreeLevels' : 'claimedPremiumLevels';
    const prevClaimed = Array.isArray(pData[claimedField]) ? pData[claimedField] : [];
    if (prevClaimed.includes(targetLevel) || ledgerSnap.exists) {
      return {
        claimed: false,
        reason: 'already_claimed',
        message: `Tier ${targetLevel} (${track}) reward was already claimed.`
      };
    }

    const tokensToAdd = Math.max(0, Number(reward.amount) || 0);
    const prevTokens = Math.max(0, Number(memberSnap.get('tokens')) || 0);
    const nextTokens = prevTokens + tokensToAdd;

    if (tokensToAdd > 0) {
      tx.update(memberRef, {
        tokens: nextTokens,
        lifetimeTokensEarned: (Number(memberSnap.get('lifetimeTokensEarned')) || 0) + tokensToAdd,
        updatedAt: Field.serverTimestamp()
      });

      tx.set(ledgerRef, {
        txId,
        discordId: userId,
        type: 'credit',
        currency: 'tokens',
        amount: tokensToAdd,
        balanceAfter: nextTokens,
        source: 'battlepass_reward',
        referenceId: `${season.seasonId}:${track}:${targetLevel}`,
        dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
        note: `Battle Pass ${season.name} Tier ${targetLevel} (${track})`,
        createdAt: Timestamp.fromMillis(nowMs)
      });
    } else {
      tx.set(ledgerRef, {
        txId,
        discordId: userId,
        type: 'credit',
        currency: 'cosmetic',
        amount: 1,
        balanceAfter: prevTokens,
        source: 'battlepass_reward',
        referenceId: `${season.seasonId}:${track}:${targetLevel}`,
        dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
        note: `Battle Pass Cosmetic Tier ${targetLevel} (${track}): ${reward.label}`,
        createdAt: Timestamp.fromMillis(nowMs)
      });
    }

    if (reward.type && reward.type !== 'tokens' && reward.cosmeticValue) {
      const invId = `${userId}__bp_${season.seasonId}_${track}_${targetLevel}`;
      tx.set(store.inventory.doc(invId), {
        id: invId,
        discordId: userId,
        itemId: `bp_${season.seasonId}_${track}_${targetLevel}`,
        itemName: reward.cosmeticValue,
        category: reward.type,
        storeType: 'battlepass',
        cosmeticValue: reward.cosmeticValue,
        roleId: null,
        quantity: 1,
        equipped: false,
        permanent: true,
        expiresAt: null,
        expired: false,
        purchaseId: txId,
        acquiredAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs)
      });
    }

    tx.set(
      progressRef,
      {
        seasonId: season.seasonId,
        discordId: userId,
        seasonXp: Number(pData.seasonXp) || 0,
        level: currentLevel,
        hasPremium,
        [claimedField]: [...prevClaimed, targetLevel].sort((a, b) => a - b),
        updatedAt: Timestamp.fromMillis(nowMs)
      },
      { merge: true }
    );

    return {
      claimed: true,
      seasonId: season.seasonId,
      level: targetLevel,
      track,
      reward,
      tokensEarned: tokensToAdd,
      tokensBalance: nextTokens
    };
  });
}

export async function claimAllAvailableBattlePassRewards(context, { userId, seasonId = 'season_1', nowMs = Date.now() }) {
  const view = await getMemberBattlePassView(context.store, userId, seasonId);
  const results = [];
  for (const t of view.tiers) {
    if (t.canClaimFree) {
      const res = await claimBattlePassReward(context, { userId, level: t.level, track: 'free', seasonId, nowMs });
      if (res.claimed) results.push(res);
    }
    if (t.canClaimPremium) {
      const res = await claimBattlePassReward(context, { userId, level: t.level, track: 'premium', seasonId, nowMs });
      if (res.claimed) results.push(res);
    }
  }
  return results;
}
