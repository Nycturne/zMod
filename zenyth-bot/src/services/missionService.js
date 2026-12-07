import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_MISSIONS,
  DEFAULT_REWARDS_TIMEZONE,
  getCalendarDayKey,
  getIsoWeekKey,
  getNextResetAtMs
} from './economyConstants.js';
import { buildMemberXpUpdate, grantSeasonXp } from './economyService.js';

export function getMissionPeriodMeta(missionType, nowMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE, season = null) {
  if (missionType === 'daily') {
    const periodKey = getCalendarDayKey(nowMs, timezone);
    const expiresAtMs = getNextResetAtMs(nowMs, timezone);
    return { periodKey, expiresAtMs };
  }
  if (missionType === 'weekly') {
    const periodKey = getIsoWeekKey(nowMs, timezone);
    // Calculate end of ISO week in timezone
    const dayKey = getCalendarDayKey(nowMs, timezone);
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7; // 1..7 (Mon..Sun)
    const daysLeftAfterToday = 7 - dayNum;
    const endOfTodayMs = getNextResetAtMs(nowMs, timezone);
    const expiresAtMs = endOfTodayMs + daysLeftAfterToday * 24 * 60 * 60 * 1000;
    return { periodKey, expiresAtMs };
  }
  const seasonId = season?.seasonId || 'season_1';
  const endsMs = season?.endsAt?.toMillis?.() ?? (nowMs + 89 * 24 * 60 * 60 * 1000);
  return { periodKey: seasonId, expiresAtMs: endsMs };
}

/**
 * Load active mission templates (falling back to defaults if not seeded yet).
 */
export async function getActiveMissions(store) {
  const snap = await store.missions.where('active', '==', true).get();
  if (snap.empty) return [...DEFAULT_MISSIONS];
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

/**
 * Record verified metric progress (e.g. 'daily_claim', 'message_eligible', 'match_played',
 * 'match_won', 'event_attended') across all matching active missions atomically.
 */
export async function recordMissionProgress(context, {
  userId,
  metric,
  increment = 1,
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const step = Math.max(1, Math.round(Number(increment) || 1));
  const state = configManager ? await configManager.getState() : {};
  if (state.features?.rewardsEnabled === false) return [];

  const timezone = state.rewards?.timezone || DEFAULT_REWARDS_TIMEZONE;
  const [missions, seasonSnap] = await Promise.all([
    getActiveMissions(store),
    store.seasons.doc('season_1').get()
  ]);
  const season = seasonSnap.exists ? seasonSnap.data() : null;

  const matching = missions.filter((m) => m.metric === metric && m.active !== false);
  const updated = [];

  for (const mission of matching) {
    const { periodKey, expiresAtMs } = getMissionPeriodMeta(mission.type, nowMs, timezone, season);
    if (mission.type === 'seasonal' && season && season.status !== 'active') continue;
    const progressDocId = `${userId}__${mission.id}__${periodKey}`;
    const progressRef = store.missionProgress.doc(progressDocId);

    const res = await store.db.runTransaction(async (tx) => {
      const snap = await tx.get(progressRef);
      const prev = snap.exists ? snap.data() : {};
      const target = Math.max(1, Number(mission.target) || 1);
      const nextProgress = Math.min(target, (Number(prev.progress) || 0) + step);
      const completed = nextProgress >= target;

      tx.set(
        progressRef,
        {
          discordId: userId,
          missionId: mission.id,
          type: mission.type,
          periodKey,
          progress: nextProgress,
          target,
          completed,
          claimed: Boolean(prev.claimed),
          claimedAt: prev.claimedAt ?? null,
          expiresAt: Timestamp.fromMillis(expiresAtMs),
          updatedAt: Timestamp.fromMillis(nowMs)
        },
        { merge: true }
      );

      return {
        missionId: mission.id,
        title: mission.title,
        type: mission.type,
        progress: nextProgress,
        target,
        completed,
        claimed: Boolean(prev.claimed)
      };
    });

    updated.push(res);
  }

  return updated;
}

/**
 * Claim one completed mission's rewards (or all claimable completed missions) atomically.
 * Seasonal missions grant Battle Pass Season XP; Daily/Weekly missions grant Zenyth Tokens + optional XP.
 */
export async function claimMissionReward(context, {
  userId,
  missionId,
  nowMs = Date.now()
}) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  const features = state.features ?? {};
  if (features.rewardsEnabled === false) {
    return { claimed: false, reason: 'rewards_disabled', message: 'Rewards are currently disabled.' };
  }

  const timezone = state.rewards?.timezone || DEFAULT_REWARDS_TIMEZONE;
  const [missionSnap, seasonSnap] = await Promise.all([
    store.missions.doc(missionId).get(),
    store.seasons.doc('season_1').get()
  ]);

  const mission = missionSnap.exists
    ? { id: missionSnap.id, ...missionSnap.data() }
    : DEFAULT_MISSIONS.find((m) => m.id === missionId);

  if (!mission) {
    return { claimed: false, reason: 'not_found', message: `Mission \`${missionId}\` not found.` };
  }

  const season = seasonSnap.exists ? seasonSnap.data() : null;
  const { periodKey, expiresAtMs } = getMissionPeriodMeta(mission.type, nowMs, timezone, season);
  if (nowMs > expiresAtMs) {
    return { claimed: false, reason: 'expired', message: `Mission **${mission.title}** has expired.` };
  }

  const progressRef = store.missionProgress.doc(`${userId}__${mission.id}__${periodKey}`);
  const memberRef = store.members.doc(userId);
  const activityRef = store.activity.doc(userId);
  const txId = `mission_${userId}_${mission.id}_${periodKey}`;
  const ledgerRef = store.tokenLedger.doc(txId);

  const xpCfg = state.xp ?? {};
  const rankTiers = state.rankTiers ?? [];

  const outcome = await store.db.runTransaction(async (tx) => {
    const [progressSnap, memberSnap, activitySnap, ledgerSnap] = await Promise.all([
      tx.get(progressRef),
      tx.get(memberRef),
      tx.get(activityRef),
      tx.get(ledgerRef)
    ]);

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { claimed: false, reason: 'not_active_member', message: 'Active Zenyth membership required.' };
    }
    if (!progressSnap.exists) {
      return { claimed: false, reason: 'not_completed', message: `You have not made progress on **${mission.title}** yet.` };
    }

    const pData = progressSnap.data();
    const target = Math.max(1, Number(mission.target) || 1);
    if ((Number(pData.progress) || 0) < target || pData.completed !== true) {
      return {
        claimed: false,
        reason: 'not_completed',
        message: `Mission **${mission.title}** is at ${Number(pData.progress) || 0}/${target}.`
      };
    }

    if (pData.claimed === true || ledgerSnap.exists) {
      return {
        claimed: false,
        reason: 'already_claimed',
        message: `Reward for **${mission.title}** was already claimed for period \`${periodKey}\`.`
      };
    }

    const mData = memberSnap.data();
    const tokenReward = Math.max(0, Number(mission.tokenReward) || 0);
    const xpReward = Math.max(0, Number(mission.xpReward) || 0);
    const prevTokens = Math.max(0, Number(mData.tokens) || 0);
    const nextTokens = prevTokens + tokenReward;

    const memberPatch = {
      tokens: nextTokens,
      lifetimeTokensEarned: (Number(mData.lifetimeTokensEarned) || 0) + tokenReward,
      updatedAt: Field.serverTimestamp()
    };

    if (xpReward > 0) {
      const xpUpd = buildMemberXpUpdate(mData, xpReward, xpCfg, rankTiers);
      Object.assign(memberPatch, xpUpd.fields);
      const prevAct = activitySnap.exists ? activitySnap.data() : {};
      tx.set(
        activityRef,
        {
          discordId: userId,
          isMember: true,
          totalXp: xpUpd.nextXp,
          level: xpUpd.nextLevel,
          missionXp: (Number(prevAct.missionXp) || 0) + xpReward,
          lastActivityAt: Timestamp.fromMillis(nowMs),
          updatedAt: Field.serverTimestamp()
        },
        { merge: true }
      );
    }

    tx.update(memberRef, memberPatch);
    tx.update(progressRef, {
      claimed: true,
      claimedAt: Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs)
    });

    if (tokenReward > 0) {
      tx.set(ledgerRef, {
        txId,
        discordId: userId,
        type: 'credit',
        currency: 'tokens',
        amount: tokenReward,
        balanceAfter: nextTokens,
        source: 'mission',
        referenceId: `${mission.id}:${periodKey}`,
        dayKey: getCalendarDayKey(nowMs, timezone),
        note: `Mission reward: ${mission.title}`,
        createdAt: Timestamp.fromMillis(nowMs)
      });
    }

    return {
      claimed: true,
      missionId: mission.id,
      title: mission.title,
      type: mission.type,
      periodKey,
      tokensEarned: tokenReward,
      xpEarned: xpReward,
      seasonXpReward: Math.max(0, Number(mission.seasonXpReward) || 0),
      tokensBalance: nextTokens
    };
  });

  if (!outcome.claimed) return outcome;

  let seasonXpEarned = 0;
  if (outcome.seasonXpReward > 0) {
    const sxpRes = await grantSeasonXp(context, {
      userId,
      amount: outcome.seasonXpReward,
      source: 'mission',
      txId: `mission_sxp_${userId}_${mission.id}_${periodKey}`,
      seasonId: mission.seasonId || 'season_1',
      referenceId: mission.id,
      note: `Seasonal mission: ${mission.title}`,
      nowMs
    });
    if (sxpRes.granted) seasonXpEarned = sxpRes.amount;
  }

  return {
    ...outcome,
    seasonXpEarned
  };
}

/**
 * Claim all completed, unclaimed active missions for a member in one pass.
 */
export async function claimAllCompletedMissions(context, { userId, nowMs = Date.now() }) {
  const list = await listMemberMissions(context, { userId, nowMs });
  const claimable = list.filter((m) => m.completed && !m.claimed);
  const results = [];
  for (const item of claimable) {
    const res = await claimMissionReward(context, { userId, missionId: item.id, nowMs });
    if (res.claimed) results.push(res);
  }
  return results;
}

/**
 * List active daily, weekly, and seasonal missions merged with the member's progress & expiry.
 */
export async function listMemberMissions(context, { userId, nowMs = Date.now(), type = null }) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  const timezone = state.rewards?.timezone || DEFAULT_REWARDS_TIMEZONE;

  const [missions, seasonSnap, progressSnap] = await Promise.all([
    getActiveMissions(store),
    store.seasons.doc('season_1').get(),
    store.missionProgress.where('discordId', '==', userId).get()
  ]);

  const season = seasonSnap.exists ? seasonSnap.data() : null;
  const progressMap = new Map(progressSnap.docs.map((doc) => [doc.id, doc.data()]));

  const filtered = type ? missions.filter((m) => m.type === type) : missions;
  return filtered.map((m) => {
    const { periodKey, expiresAtMs } = getMissionPeriodMeta(m.type, nowMs, timezone, season);
    const pDoc = progressMap.get(`${userId}__${m.id}__${periodKey}`) || null;
    const progress = pDoc ? Math.min(m.target, Number(pDoc.progress) || 0) : 0;
    const target = Math.max(1, Number(m.target) || 1);
    const completed = progress >= target;
    return {
      ...m,
      periodKey,
      progress,
      target,
      remaining: Math.max(0, target - progress),
      completed,
      claimed: Boolean(pDoc?.claimed),
      expiresAtMs
    };
  });
}

/**
 * Evaluate and atomically unlock any newly satisfied one-time achievements for a member.
 */
export async function evaluateMemberAchievements(context, { userId, nowMs = Date.now() }) {
  const { store, configManager } = context;
  const state = configManager ? await configManager.getState() : {};
  if (state.features?.rewardsEnabled === false) return [];

  const timezone = state.rewards?.timezone || DEFAULT_REWARDS_TIMEZONE;
  const dayKey = getCalendarDayKey(nowMs, timezone);

  const [achSnap, memberSnap, purchasesSnap, eventsAttendedSnap, unlocksSnap, bpSnap] = await Promise.all([
    store.achievements.get(),
    store.members.doc(userId).get(),
    store.shopPurchases.where('discordId', '==', userId).get(),
    store.events.where('status', '==', 'completed').get(),
    store.achievementUnlocks.where('discordId', '==', userId).get(),
    store.battlePassProgress.doc(`season_1__${userId}`).get()
  ]);

  if (!memberSnap.exists || memberSnap.get('isMember') !== true) return [];

  const catalog = achSnap.empty
    ? [...DEFAULT_ACHIEVEMENTS]
    : achSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

  const unlockedIds = new Set(unlocksSnap.docs.map((doc) => doc.get('achievementId')));
  const member = memberSnap.data();

  let eventsAttended = 0;
  for (const evDoc of eventsAttendedSnap.docs) {
    const attendees = evDoc.get('attendees') ?? [];
    if (Array.isArray(attendees) && attendees.includes(userId)) eventsAttended += 1;
  }

  const metricValues = {
    totalDailyClaims: Number(member.totalDailyClaims) || 0,
    matchesPlayed: Number(member.matchesPlayed) || 0,
    wins: Number(member.wins) || 0,
    eventsAttended,
    shopPurchasesCount: purchasesSnap.docs.filter((d) => d.get('status') === 'completed').length,
    seasonLevel: bpSnap.exists ? Number(bpSnap.get('level')) || 0 : 0
  };

  const newlyUnlocked = [];
  for (const ach of catalog) {
    if (unlockedIds.has(ach.id)) continue;
    const current = metricValues[ach.metric] ?? 0;
    if (current < (Number(ach.target) || 1)) continue;

    const unlockRef = store.achievementUnlocks.doc(`${userId}__${ach.id}`);
    const txId = `ach_${userId}_${ach.id}`;
    const ledgerRef = store.tokenLedger.doc(txId);
    const memberRef = store.members.doc(userId);

    const granted = await store.db.runTransaction(async (tx) => {
      const [uSnap, mSnap, lSnap] = await Promise.all([
        tx.get(unlockRef),
        tx.get(memberRef),
        tx.get(ledgerRef)
      ]);
      if (uSnap.exists || lSnap.exists || !mSnap.exists) return null;

      const rewardTokens = Math.max(0, Number(ach.tokenReward) || 0);
      const nextTokens = Math.max(0, Number(mSnap.get('tokens')) || 0) + rewardTokens;

      tx.update(memberRef, {
        tokens: nextTokens,
        lifetimeTokensEarned: (Number(mSnap.get('lifetimeTokensEarned')) || 0) + rewardTokens,
        updatedAt: Field.serverTimestamp()
      });

      tx.set(unlockRef, {
        id: `${userId}__${ach.id}`,
        discordId: userId,
        achievementId: ach.id,
        name: ach.name,
        category: ach.category,
        tokensEarned: rewardTokens,
        cosmeticType: ach.cosmeticType || null,
        cosmeticValue: ach.cosmeticValue || null,
        unlockedAt: Timestamp.fromMillis(nowMs)
      });

      if (rewardTokens > 0) {
        tx.set(ledgerRef, {
          txId,
          discordId: userId,
          type: 'credit',
          currency: 'tokens',
          amount: rewardTokens,
          balanceAfter: nextTokens,
          source: 'achievement',
          referenceId: ach.id,
          dayKey,
          note: `Achievement unlocked: ${ach.name}`,
          createdAt: Timestamp.fromMillis(nowMs)
        });
      }

      if (ach.cosmeticType && ach.cosmeticValue) {
        const invId = `${userId}__ach_${ach.id}`;
        tx.set(store.inventory.doc(invId), {
          id: invId,
          discordId: userId,
          itemId: `ach_${ach.id}`,
          itemName: ach.cosmeticValue,
          category: ach.cosmeticType,
          storeType: 'achievement',
          cosmeticValue: ach.cosmeticValue,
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

      return { ...ach, tokensEarned: rewardTokens };
    });

    if (granted) newlyUnlocked.push(granted);
  }

  return newlyUnlocked;
}

export async function listMemberAchievements(store, userId) {
  const [achSnap, unlocksSnap] = await Promise.all([
    store.achievements.get(),
    store.achievementUnlocks.where('discordId', '==', userId).get()
  ]);

  const catalog = achSnap.empty
    ? [...DEFAULT_ACHIEVEMENTS]
    : achSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const unlockMap = new Map(unlocksSnap.docs.map((doc) => [doc.get('achievementId'), doc.data()]));

  return catalog.map((ach) => {
    const u = unlockMap.get(ach.id);
    return {
      ...ach,
      unlocked: Boolean(u),
      unlockedAt: u?.unlockedAt ?? null
    };
  });
}
