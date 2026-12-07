import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import {
  DAILY_REWARD_SCHEDULE,
  DEFAULT_REWARDS_TIMEZONE,
  STREAK_MILESTONES,
  getCalendarDayKey,
  getCycleDayReward,
  getDaysBetweenKeys,
  getNextResetAtMs
} from './economyConstants.js';
import { buildMemberXpUpdate, grantSeasonXp } from './economyService.js';

/**
 * Inspect daily reward status for a member without mutating state.
 */
export function computeDailyStatus(memberData, nowMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE) {
  const todayKey = getCalendarDayKey(nowMs, timezone);
  const lastDay = memberData?.lastDailyClaimDay || null;
  const alreadyClaimedToday = lastDay === todayKey;
  const daysGap = lastDay ? getDaysBetweenKeys(lastDay, todayKey) : null;
  const currentStreak = Number(memberData?.streak) || 0;
  const streakFreezes = Number(memberData?.streakFreezes) || 0;

  let projectedNextStreak = 1;
  let freezeWouldSave = false;
  if (alreadyClaimedToday) {
    projectedNextStreak = currentStreak;
  } else if (daysGap === 1) {
    projectedNextStreak = currentStreak + 1;
  } else if (daysGap === 2 && currentStreak > 0 && streakFreezes > 0) {
    projectedNextStreak = currentStreak + 1;
    freezeWouldSave = true;
  }

  const nextReward = getCycleDayReward(Math.max(1, projectedNextStreak));
  const nextResetAtMs = getNextResetAtMs(nowMs, timezone);

  const unlockedSet = new Set(Array.isArray(memberData?.milestonesUnlocked) ? memberData.milestonesUnlocked : []);
  const nextMilestone = STREAK_MILESTONES.find((m) => !unlockedSet.has(m.id)) || null;

  return {
    timezone,
    todayKey,
    alreadyClaimedToday,
    currentStreak,
    longestStreak: Number(memberData?.longestStreak) || 0,
    totalDailyClaims: Number(memberData?.totalDailyClaims) || 0,
    streakFreezes,
    freezeWouldSave,
    nextResetAtMs,
    nextCycleDay: nextReward.day,
    nextReward,
    cycleSchedule: DAILY_REWARD_SCHEDULE,
    nextMilestone,
    milestonesUnlocked: [...unlockedSet]
  };
}

/**
 * Claim the daily reward atomically inside a Firestore transaction.
 * Prevents duplicate/concurrent claims and awards streak milestones cleanly.
 */
export async function claimDailyReward(context, {
  userId,
  guild = null,
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  const features = state.features ?? {};
  if (features.rewardsEnabled === false) {
    return { claimed: false, reason: 'rewards_disabled', message: 'Daily rewards are currently disabled.' };
  }

  const rewardsCfg = state.rewards ?? {};
  const xpCfg = state.xp ?? {};
  const rankTiers = state.rankTiers ?? [];
  const timezone = rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;
  const todayKey = getCalendarDayKey(nowMs, timezone);
  const nextResetAtMs = getNextResetAtMs(nowMs, timezone);
  const txId = `daily_${userId}_${todayKey}`;

  const memberRef = store.members.doc(userId);
  const activityRef = store.activity.doc(userId);
  const claimLedgerRef = store.tokenLedger.doc(txId);

  const txResult = await store.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap, claimSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef),
      tx.get(claimLedgerRef)
    ]);

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return {
        claimed: false,
        reason: 'not_active_member',
        message: 'You must be an active, synced Zenyth member to claim daily rewards.'
      };
    }

    const memberData = memberSnap.data();
    const lastDay = memberData.lastDailyClaimDay || null;

    if (claimSnap.exists || lastDay === todayKey) {
      return {
        claimed: false,
        reason: 'already_claimed',
        todayKey,
        nextResetAtMs,
        streak: Number(memberData.streak) || 0,
        longestStreak: Number(memberData.longestStreak) || 0,
        message: `You already claimed today's daily reward (${todayKey} ${timezone}). Next reset <t:${Math.floor(nextResetAtMs / 1000)}:R>.`
      };
    }

    const prevStreak = Math.max(0, Number(memberData.streak) || 0);
    const prevLongest = Math.max(0, Number(memberData.longestStreak) || 0);
    const prevFreezes = Math.max(0, Number(memberData.streakFreezes) || 0);
    const prevMonthlyUsed = Number(memberData.streakFreezeMonthKey) === todayKey.slice(0, 7)
      ? Math.max(0, Number(memberData.streakFreezeMonthUsed) || 0)
      : 0;
    const monthlyLimit = Math.max(0, Number(rewardsCfg.streakFreezeMonthlyLimit) || 2);

    const daysGap = lastDay ? getDaysBetweenKeys(lastDay, todayKey) : null;
    let nextStreak = 1;
    let usedFreeze = false;
    let streakReset = Boolean(lastDay && daysGap !== 1);

    if (daysGap === 1) {
      nextStreak = prevStreak + 1;
      streakReset = false;
    } else if (daysGap === 2 && prevStreak > 0 && prevFreezes > 0 && prevMonthlyUsed < monthlyLimit) {
      nextStreak = prevStreak + 1;
      usedFreeze = true;
      streakReset = false;
    }

    const longestStreak = Math.max(prevLongest, nextStreak);
    const cycleReward = getCycleDayReward(nextStreak);

    // Check newly reached streak milestones
    const prevMilestones = Array.isArray(memberData.milestonesUnlocked) ? memberData.milestonesUnlocked : [];
    const unlockedSet = new Set(prevMilestones);
    const newlyUnlockedMilestones = STREAK_MILESTONES.filter(
      (m) => nextStreak >= m.days && !unlockedSet.has(m.id)
    );

    const milestoneTokens = newlyUnlockedMilestones.reduce((acc, m) => acc + m.tokens, 0);
    const totalTokensGranted = cycleReward.tokens + milestoneTokens;

    const prevTokens = Math.max(0, Number(memberData.tokens) || 0);
    const nextTokens = prevTokens + totalTokensGranted;
    const prevLifetimeEarned = Math.max(0, Number(memberData.lifetimeTokensEarned) || 0);
    const totalDailyClaims = (Number(memberData.totalDailyClaims) || 0) + 1;

    const xpUpdate = buildMemberXpUpdate(memberData, cycleReward.xp, xpCfg, rankTiers);
    const prevTierId = memberData.clanRankId ?? null;

    const updatedCosmetics = { ...(memberData.activeCosmetics || {}) };
    const nextMilestones = [...unlockedSet, ...newlyUnlockedMilestones.map((m) => m.id)];

    // Prepare reads? None left; all writes follow cleanly!
    tx.update(memberRef, {
      ...xpUpdate.fields,
      tokens: nextTokens,
      lifetimeTokensEarned: prevLifetimeEarned + totalTokensGranted,
      streak: nextStreak,
      longestStreak,
      lastDailyClaimDay: todayKey,
      lastDailyClaimAt: Timestamp.fromMillis(nowMs),
      totalDailyClaims,
      streakFreezes: usedFreeze ? prevFreezes - 1 : prevFreezes,
      streakFreezeMonthKey: todayKey.slice(0, 7),
      streakFreezeMonthUsed: usedFreeze ? prevMonthlyUsed + 1 : prevMonthlyUsed,
      milestonesUnlocked: nextMilestones,
      updatedAt: Field.serverTimestamp()
    });

    const prevActivity = activitySnap.exists ? activitySnap.data() : {};
    tx.set(
      activityRef,
      {
        discordId: userId,
        isMember: true,
        totalXp: xpUpdate.nextXp,
        level: xpUpdate.nextLevel,
        dailyXp: (Number(prevActivity.dailyXp) || 0) + cycleReward.xp,
        lastActivityAt: Timestamp.fromMillis(nowMs),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    tx.set(claimLedgerRef, {
      txId,
      discordId: userId,
      type: 'credit',
      currency: 'tokens',
      amount: cycleReward.tokens,
      balanceAfter: prevTokens + cycleReward.tokens,
      source: 'daily',
      referenceId: `day_${cycleReward.day}`,
      dayKey: todayKey,
      note: `${cycleReward.label} (Streak ${nextStreak})`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    let runningTokens = prevTokens + cycleReward.tokens;
    for (const ms of newlyUnlockedMilestones) {
      runningTokens += ms.tokens;
      const msTxId = `milestone_${userId}_${ms.id}`;
      tx.set(store.tokenLedger.doc(msTxId), {
        txId: msTxId,
        discordId: userId,
        type: 'credit',
        currency: 'tokens',
        amount: ms.tokens,
        balanceAfter: runningTokens,
        source: 'streak_milestone',
        referenceId: ms.id,
        dayKey: todayKey,
        note: `Streak milestone unlocked: ${ms.days} days (${ms.recognition})`,
        createdAt: Timestamp.fromMillis(nowMs)
      });

      const invId = `${userId}__milestone_${ms.id}`;
      tx.set(store.inventory.doc(invId), {
        id: invId,
        discordId: userId,
        itemId: `milestone_${ms.id}`,
        itemName: ms.cosmeticValue,
        category: ms.cosmeticType,
        storeType: 'milestone',
        cosmeticValue: ms.cosmeticValue,
        roleId: null,
        quantity: 1,
        equipped: !updatedCosmetics[ms.cosmeticType],
        permanent: true,
        expiresAt: null,
        expired: false,
        purchaseId: msTxId,
        acquiredAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs)
      });
    }

    return {
      claimed: true,
      txId,
      todayKey,
      timezone,
      nextResetAtMs,
      cycleDay: cycleReward.day,
      cycleLabel: cycleReward.label,
      xpEarned: cycleReward.xp,
      baseTokensEarned: cycleReward.tokens,
      milestoneTokensEarned: milestoneTokens,
      tokensEarned: totalTokensGranted,
      tokensBalance: nextTokens,
      xpTotal: xpUpdate.nextXp,
      level: xpUpdate.nextLevel,
      tierChanged: prevTierId !== xpUpdate.nextTier.id,
      streak: nextStreak,
      longestStreak,
      totalDailyClaims,
      usedFreeze,
      streakReset,
      newlyUnlockedMilestones,
      nextMilestone: STREAK_MILESTONES.find((m) => !nextMilestones.includes(m.id)) || null
    };
  });

  if (!txResult.claimed) {
    return txResult;
  }

  const seasonXpAmt = Number(rewardsCfg.dailyClaimSeasonXp) || 20;
  let seasonResult = null;
  if (seasonXpAmt > 0 && features.battlePassEnabled !== false) {
    seasonResult = await grantSeasonXp(context, {
      userId,
      amount: seasonXpAmt,
      source: 'daily',
      txId: `daily_sxp_${userId}_${todayKey}`,
      referenceId: todayKey,
      note: 'Daily claim Battle Pass Season XP',
      nowMs
    }).catch(() => null);
  }

  // Optional mission & achievement evaluation injected lazily to avoid circular imports
  if (typeof context.onEconomyActivity === 'function') {
    await context.onEconomyActivity({
      userId,
      metric: 'daily_claim',
      amount: 1,
      totalDailyClaims: txResult.totalDailyClaims,
      nowMs
    }).catch(() => {});
  }

  return {
    ...txResult,
    seasonXpEarned: seasonResult?.granted ? seasonResult.amount : 0,
    seasonLevel: seasonResult?.level ?? null
  };
}
