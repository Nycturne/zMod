import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { Field, getGuildRefs } from './firebase-admin.js';
import { serializeTimestamp } from './formatters.js';
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_MISSIONS,
  DEFAULT_REWARDS_TIMEZONE,
  DEFAULT_SHOP_ITEMS,
  DAILY_REWARD_SCHEDULE,
  STREAK_MILESTONES,
  buildDefaultSeasonTiers,
  computeBattlePassLevel,
  getCalendarDayKey,
  getCycleDayReward,
  getDaysBetweenKeys,
  getIsoWeekKey,
  getNextResetAtMs
} from './rewards-constants.js';

if (typeof window !== 'undefined') {
  throw new Error('rewards-server.js must only be imported on the server.');
}

const ALLOWED_COSMETIC_CATEGORIES = new Set([
  'role', 'title', 'badge', 'frame', 'color', 'event_ticket', 'streak_freeze'
]);
const FORBIDDEN_ITEM_TERMS = /\b(elo|win|rank|admin|mod|moderator|kick|ban|lootbox|loot_box|gacha|xp_boost|level_skip)\b/i;

function computeLevelFromXp(totalXp = 0, levelXpBase = 100) {
  return Math.floor(Math.sqrt(Math.max(0, Number(totalXp) || 0) / Math.max(1, Number(levelXpBase) || 100)));
}

function resolveRankTier(tiers, elo = 1000, xp = 0) {
  const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : [{ id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0 }];
  const sortedDesc = [...list].sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  return sortedDesc.find((t) => elo >= t.minElo && xp >= t.minXp) || sortedDesc[sortedDesc.length - 1];
}

export function getMissionPeriodMeta(type, nowMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE, season = null) {
  if (type === 'daily') {
    return { periodKey: getCalendarDayKey(nowMs, timezone), expiresAtMs: getNextResetAtMs(nowMs, timezone) };
  }
  if (type === 'weekly') {
    const dayKey = getCalendarDayKey(nowMs, timezone);
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7;
    return {
      periodKey: getIsoWeekKey(nowMs, timezone),
      expiresAtMs: getNextResetAtMs(nowMs, timezone) + (7 - dayNum) * 24 * 60 * 60 * 1000
    };
  }
  const seasonId = season?.seasonId || 'season_1';
  const endsMs = season?.endsAt?.toMillis?.() ?? (nowMs + 89 * 24 * 60 * 60 * 1000);
  return { periodKey: seasonId, expiresAtMs: endsMs };
}

export function getPremiumPaymentComplianceState(env = process.env, features = {}) {
  const paymentsEnabledFlag = String(env.PREMIUM_PAYMENTS_ENABLED || '').toLowerCase() === 'true';
  const regionComplianceVerified = String(env.PREMIUM_REGION_ELIGIBLE || '').toLowerCase() === 'true';
  const hasWebhookSecret = Boolean(env.PAYMENT_WEBHOOK_SECRET && env.PAYMENT_WEBHOOK_SECRET.trim().length >= 16);
  const featureFlagEnabled = features?.premiumShopEnabled === true;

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

  return { checkoutAllowed, provider: env.PAYMENT_PROVIDER_NAME || 'disabled_compliance_gate', blockReason };
}

export function signPaymentWebhookPayload(rawBody, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const mac = crypto.createHmac('sha256', secret).update(`${timestampSec}.${rawBody}`).digest('hex');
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
  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k === 't') tsStr = v;
    if (k === 'v1') sigHex = v;
  }
  if (!tsStr || !sigHex || !/^\d+$/.test(tsStr) || !/^[a-f0-9]{64}$/i.test(sigHex)) return false;
  if (Math.abs(nowSec - Number(tsStr)) > toleranceSec) return false;

  const expectedHex = crypto.createHmac('sha256', secret).update(`${tsStr}.${rawBody}`).digest('hex');
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(sigHex.toLowerCase(), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function loadGuildEconomyContext(refs) {
  const [xpSnap, featuresSnap, rewardsSnap, tiersSnap, seasonSnap] = await Promise.all([
    refs.config.doc('xp').get(),
    refs.config.doc('features').get(),
    refs.config.doc('rewards').get(),
    refs.rankTiers.get(),
    refs.seasons.doc('season_1').get()
  ]);

  const defaultSeason = {
    seasonId: 'season_1',
    name: 'Season 1 · Obsidian Genesis',
    description: 'Earn Season XP through seasonal missions, matches, events, and daily streaks.',
    status: 'active',
    xpPerLevel: 100,
    maxLevel: 30,
    premiumPriceUsdCents: 999,
    tiers: buildDefaultSeasonTiers()
  };

  return {
    xpCfg: xpSnap.exists ? xpSnap.data() : { startingElo: 1000, levelXpBase: 100 },
    features: featuresSnap.exists ? featuresSnap.data() : {},
    rewardsCfg: rewardsSnap.exists ? rewardsSnap.data() : { timezone: DEFAULT_REWARDS_TIMEZONE, dailyClaimSeasonXp: 20, streakFreezeMaxHeld: 2, streakFreezeMonthlyLimit: 2 },
    rankTiers: tiersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    season: seasonSnap.exists ? { seasonId: seasonSnap.id, ...seasonSnap.data() } : defaultSeason
  };
}

export function computeDailyStatus(memberData, nowMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE) {
  const todayKey = getCalendarDayKey(nowMs, timezone);
  const lastDay = memberData?.lastDailyClaimDay || null;
  const alreadyClaimedToday = lastDay === todayKey;
  const daysGap = lastDay ? getDaysBetweenKeys(lastDay, todayKey) : null;
  const currentStreak = Number(memberData?.streak) || 0;
  const streakFreezes = Number(memberData?.streakFreezes) || 0;

  let projectedNextStreak = 1;
  let freezeWouldSave = false;
  if (alreadyClaimedToday) projectedNextStreak = currentStreak;
  else if (daysGap === 1) projectedNextStreak = currentStreak + 1;
  else if (daysGap === 2 && currentStreak > 0 && streakFreezes > 0) {
    projectedNextStreak = currentStreak + 1;
    freezeWouldSave = true;
  }

  const nextReward = getCycleDayReward(Math.max(1, projectedNextStreak));
  const unlockedSet = new Set(Array.isArray(memberData?.milestonesUnlocked) ? memberData.milestonesUnlocked : []);

  return {
    timezone,
    todayKey,
    alreadyClaimedToday,
    currentStreak,
    longestStreak: Number(memberData?.longestStreak) || 0,
    totalDailyClaims: Number(memberData?.totalDailyClaims) || 0,
    streakFreezes,
    freezeWouldSave,
    nextResetAtMs: getNextResetAtMs(nowMs, timezone),
    nextCycleDay: nextReward.day,
    nextReward,
    cycleSchedule: DAILY_REWARD_SCHEDULE,
    milestones: STREAK_MILESTONES.map((m) => ({
      ...m,
      unlocked: unlockedSet.has(m.id),
      progress: Math.min(m.days, currentStreak)
    }))
  };
}

export async function getMemberRewardsOverview(guildId, userId, nowMs = Date.now()) {
  const refs = getGuildRefs(guildId);
  const [ctx, memberSnap, ledgerSnap, missionsSnap, progressSnap, achSnap, unlocksSnap, tokenLeadersSnap] = await Promise.all([
    loadGuildEconomyContext(refs),
    refs.members.doc(userId).get(),
    refs.tokenLedger.where('discordId', '==', userId).orderBy('createdAt', 'desc').limit(25).get(),
    refs.missions.where('active', '==', true).get(),
    refs.missionProgress.where('discordId', '==', userId).get(),
    refs.achievements.get(),
    refs.achievementUnlocks.where('discordId', '==', userId).get(),
    refs.members.where('isMember', '==', true).orderBy('tokens', 'desc').limit(10).get()
  ]);

  if (!memberSnap.exists) return null;
  const m = memberSnap.data();
  const timezone = ctx.rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;
  const daily = computeDailyStatus(m, nowMs, timezone);

  const missionTemplates = missionsSnap.empty
    ? [...DEFAULT_MISSIONS]
    : missionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const progMap = new Map(progressSnap.docs.map((d) => [d.id, d.data()]));

  const missions = missionTemplates.map((tpl) => {
    const { periodKey, expiresAtMs } = getMissionPeriodMeta(tpl.type, nowMs, timezone, ctx.season);
    const pDoc = progMap.get(`${userId}__${tpl.id}__${periodKey}`) || null;
    const progress = pDoc ? Math.min(tpl.target, Number(pDoc.progress) || 0) : 0;
    const target = Math.max(1, Number(tpl.target) || 1);
    return {
      ...tpl,
      periodKey,
      progress,
      target,
      remaining: Math.max(0, target - progress),
      completed: progress >= target,
      claimed: Boolean(pDoc?.claimed),
      expiresAtMs
    };
  });

  const achCatalog = achSnap.empty ? [...DEFAULT_ACHIEVEMENTS] : achSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const unlockMap = new Map(unlocksSnap.docs.map((d) => [d.get('achievementId'), d.data()]));
  const achievements = achCatalog.map((a) => ({
    ...a,
    unlocked: unlockMap.has(a.id),
    unlockedAt: serializeTimestamp(unlockMap.get(a.id)?.unlockedAt)
  }));

  return {
    wallet: {
      discordId: userId,
      xp: Number(m.xp) || 0,
      tokens: Number(m.tokens) || 0,
      lifetimeTokensEarned: Number(m.lifetimeTokensEarned) || 0,
      lifetimeTokensSpent: Number(m.lifetimeTokensSpent) || 0,
      seasonXp: Number(m.seasonXp) || 0,
      streak: Number(m.streak) || 0,
      longestStreak: Number(m.longestStreak) || 0,
      streakFreezes: Number(m.streakFreezes) || 0,
      activeCosmetics: m.activeCosmetics || {}
    },
    daily,
    missions,
    achievements,
    transactions: ledgerSnap.docs.map((d) => {
      const data = d.data();
      return { id: d.id, ...data, createdAt: serializeTimestamp(data.createdAt) };
    }),
    tokenLeaderboard: tokenLeadersSnap.docs.map((d, idx) => {
      const data = d.data();
      return {
        rank: idx + 1,
        discordId: d.id,
        username: data.globalName || data.username || d.id,
        tokens: Number(data.tokens) || 0,
        streak: Number(data.streak) || 0
      };
    })
  };
}

export async function claimWebDailyReward(guildId, userId, nowMs = Date.now(), refsOverride = null) {
  const refs = refsOverride || getGuildRefs(guildId);
  const ctx = await loadGuildEconomyContext(refs);
  if (ctx.features?.rewardsEnabled === false) {
    return { claimed: false, reason: 'rewards_disabled', message: 'Daily rewards are currently disabled.' };
  }

  const timezone = ctx.rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;
  const todayKey = getCalendarDayKey(nowMs, timezone);
  const nextResetAtMs = getNextResetAtMs(nowMs, timezone);
  const txId = `daily_${userId}_${todayKey}`;

  const memberRef = refs.members.doc(userId);
  const activityRef = refs.activity.doc(userId);
  const claimLedgerRef = refs.tokenLedger.doc(txId);

  const txResult = await refs.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap, claimSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef),
      tx.get(claimLedgerRef)
    ]);

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { claimed: false, reason: 'not_active_member', message: 'Active Zenyth membership required.' };
    }

    const memberData = memberSnap.data();
    const lastDay = memberData.lastDailyClaimDay || null;
    if (claimSnap.exists || lastDay === todayKey) {
      return { claimed: false, reason: 'already_claimed', todayKey, nextResetAtMs, message: `Daily reward already claimed for ${todayKey} (${timezone}).` };
    }

    const prevStreak = Math.max(0, Number(memberData.streak) || 0);
    const prevLongest = Math.max(0, Number(memberData.longestStreak) || 0);
    const prevFreezes = Math.max(0, Number(memberData.streakFreezes) || 0);
    const prevMonthlyUsed = memberData.streakFreezeMonthKey === todayKey.slice(0, 7)
      ? Math.max(0, Number(memberData.streakFreezeMonthUsed) || 0)
      : 0;
    const monthlyLimit = Math.max(0, Number(ctx.rewardsCfg.streakFreezeMonthlyLimit) || 2);

    const daysGap = lastDay ? getDaysBetweenKeys(lastDay, todayKey) : null;
    let nextStreak = 1;
    let usedFreeze = false;
    if (daysGap === 1) nextStreak = prevStreak + 1;
    else if (daysGap === 2 && prevStreak > 0 && prevFreezes > 0 && prevMonthlyUsed < monthlyLimit) {
      nextStreak = prevStreak + 1;
      usedFreeze = true;
    }

    const longestStreak = Math.max(prevLongest, nextStreak);
    const cycleReward = getCycleDayReward(nextStreak);

    const prevMilestones = Array.isArray(memberData.milestonesUnlocked) ? memberData.milestonesUnlocked : [];
    const unlockedSet = new Set(prevMilestones);
    const newlyUnlocked = STREAK_MILESTONES.filter((m) => nextStreak >= m.days && !unlockedSet.has(m.id));
    const milestoneTokens = newlyUnlocked.reduce((acc, m) => acc + m.tokens, 0);
    const totalTokensGranted = cycleReward.tokens + milestoneTokens;

    const prevTokens = Math.max(0, Number(memberData.tokens) || 0);
    const nextTokens = prevTokens + totalTokensGranted;

    const nextXp = (Number(memberData.xp) || 0) + cycleReward.xp;
    const nextTier = resolveRankTier(ctx.rankTiers, memberData.elo ?? ctx.xpCfg.startingElo ?? 1000, nextXp);
    const nextLevel = computeLevelFromXp(nextXp, ctx.xpCfg.levelXpBase ?? 100);
    const totalDailyClaims = (Number(memberData.totalDailyClaims) || 0) + 1;
    const nextMilestones = [...unlockedSet, ...newlyUnlocked.map((m) => m.id)];

    tx.update(memberRef, {
      xp: nextXp,
      clanRankId: nextTier.id,
      clanRankName: nextTier.name,
      clanRankOrder: nextTier.order ?? 0,
      tokens: nextTokens,
      lifetimeTokensEarned: (Number(memberData.lifetimeTokensEarned) || 0) + totalTokensGranted,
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

    const prevAct = activitySnap.exists ? activitySnap.data() : {};
    tx.set(activityRef, {
      discordId: userId,
      isMember: true,
      totalXp: nextXp,
      level: nextLevel,
      dailyXp: (Number(prevAct.dailyXp) || 0) + cycleReward.xp,
      lastActivityAt: Timestamp.fromMillis(nowMs),
      updatedAt: Field.serverTimestamp()
    }, { merge: true });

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

    let running = prevTokens + cycleReward.tokens;
    for (const ms of newlyUnlocked) {
      running += ms.tokens;
      const msTxId = `milestone_${userId}_${ms.id}`;
      tx.set(refs.tokenLedger.doc(msTxId), {
        txId: msTxId,
        discordId: userId,
        type: 'credit',
        currency: 'tokens',
        amount: ms.tokens,
        balanceAfter: running,
        source: 'streak_milestone',
        referenceId: ms.id,
        dayKey: todayKey,
        note: `Streak milestone: ${ms.days} days (${ms.recognition})`,
        createdAt: Timestamp.fromMillis(nowMs)
      });
      const invId = `${userId}__milestone_${ms.id}`;
      tx.set(refs.inventory.doc(invId), {
        id: invId,
        discordId: userId,
        itemId: `milestone_${ms.id}`,
        itemName: ms.cosmeticValue,
        category: ms.cosmeticType,
        storeType: 'milestone',
        cosmeticValue: ms.cosmeticValue,
        quantity: 1,
        equipped: false,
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
      nextResetAtMs,
      cycleDay: cycleReward.day,
      cycleLabel: cycleReward.label,
      xpEarned: cycleReward.xp,
      tokensEarned: totalTokensGranted,
      tokensBalance: nextTokens,
      streak: nextStreak,
      longestStreak,
      usedFreeze,
      newlyUnlockedMilestones: newlyUnlocked
    };
  });

  if (!txResult.claimed) return txResult;

  // Record daily Season XP + weekly/seasonal daily_claim mission progress atomically
  const dailySxp = Number(ctx.rewardsCfg.dailyClaimSeasonXp) || 20;
  if (dailySxp > 0 && ctx.features?.battlePassEnabled !== false) {
    const sxpTxId = `daily_sxp_${userId}_${todayKey}`;
    const bpRef = refs.battlePassProgress.doc(`season_1__${userId}`);
    const sxpLedgerRef = refs.tokenLedger.doc(sxpTxId);
    await refs.db.runTransaction(async (tx) => {
      const [mSnap, bpSnap, lSnap] = await Promise.all([tx.get(memberRef), tx.get(bpRef), tx.get(sxpLedgerRef)]);
      if (lSnap.exists || !mSnap.exists) return;
      const prevSxp = bpSnap.exists ? Math.max(0, Number(bpSnap.get('seasonXp')) || 0) : 0;
      const nextSxp = Math.min(3000, prevSxp + dailySxp);
      const lvl = computeBattlePassLevel(nextSxp, 100, 30);
      tx.update(memberRef, { seasonXp: nextSxp, activeSeasonId: 'season_1', updatedAt: Field.serverTimestamp() });
      tx.set(bpRef, { seasonId: 'season_1', discordId: userId, seasonXp: nextSxp, level: lvl, updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
      tx.set(sxpLedgerRef, { txId: sxpTxId, discordId: userId, type: 'credit', currency: 'seasonXp', amount: dailySxp, balanceAfter: nextSxp, source: 'daily', referenceId: todayKey, dayKey: todayKey, note: 'Daily claim Battle Pass Season XP', createdAt: Timestamp.fromMillis(nowMs) });
    }).catch(() => {});
  }

  // Update weekly/seasonal daily_claim mission progress
  const missionsSnap = await refs.missions.where('active', '==', true).get();
  const missionList = missionsSnap.empty ? [...DEFAULT_MISSIONS] : missionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  for (const tpl of missionList.filter((m) => m.metric === 'daily_claim')) {
    const { periodKey, expiresAtMs } = getMissionPeriodMeta(tpl.type, nowMs, timezone, ctx.season);
    const pRef = refs.missionProgress.doc(`${userId}__${tpl.id}__${periodKey}`);
    await refs.db.runTransaction(async (tx) => {
      const snap = await tx.get(pRef);
      const prev = snap.exists ? snap.data() : {};
      const nextProg = Math.min(tpl.target, (Number(prev.progress) || 0) + 1);
      tx.set(pRef, {
        discordId: userId,
        missionId: tpl.id,
        type: tpl.type,
        periodKey,
        progress: nextProg,
        target: tpl.target,
        completed: nextProg >= tpl.target,
        claimed: Boolean(prev.claimed),
        expiresAt: Timestamp.fromMillis(expiresAtMs),
        updatedAt: Timestamp.fromMillis(nowMs)
      }, { merge: true });
    }).catch(() => {});
  }

  return txResult;
}

export async function claimWebMissionReward(guildId, userId, missionId, nowMs = Date.now(), refsOverride = null) {
  const refs = refsOverride || getGuildRefs(guildId);
  const ctx = await loadGuildEconomyContext(refs);
  const timezone = ctx.rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;

  const mSnap = await refs.missions.doc(missionId).get();
  const mission = mSnap.exists ? { id: mSnap.id, ...mSnap.data() } : DEFAULT_MISSIONS.find((m) => m.id === missionId);
  if (!mission) return { claimed: false, reason: 'not_found', message: 'Mission not found.' };

  const { periodKey, expiresAtMs } = getMissionPeriodMeta(mission.type, nowMs, timezone, ctx.season);
  if (nowMs > expiresAtMs) return { claimed: false, reason: 'expired', message: 'Mission period expired.' };

  const progressRef = refs.missionProgress.doc(`${userId}__${mission.id}__${periodKey}`);
  const memberRef = refs.members.doc(userId);
  const activityRef = refs.activity.doc(userId);
  const txId = `mission_${userId}_${mission.id}_${periodKey}`;
  const ledgerRef = refs.tokenLedger.doc(txId);
  const bpRef = refs.battlePassProgress.doc(`season_1__${userId}`);
  const sxpLedgerRef = refs.tokenLedger.doc(`mission_sxp_${userId}_${mission.id}_${periodKey}`);

  return refs.db.runTransaction(async (tx) => {
    const [pSnap, mSnapDoc, aSnap, lSnap, bpSnap, sxpSnap] = await Promise.all([
      tx.get(progressRef),
      tx.get(memberRef),
      tx.get(activityRef),
      tx.get(ledgerRef),
      tx.get(bpRef),
      tx.get(sxpLedgerRef)
    ]);

    if (!mSnapDoc.exists || mSnapDoc.get('isMember') !== true) {
      return { claimed: false, reason: 'not_active_member', message: 'Active membership required.' };
    }
    if (!pSnap.exists || pSnap.get('completed') !== true) {
      return { claimed: false, reason: 'not_completed', message: 'Mission requirements not yet met.' };
    }
    if (pSnap.get('claimed') === true || lSnap.exists || sxpSnap.exists) {
      return { claimed: false, reason: 'already_claimed', message: 'Mission already claimed for this period.' };
    }

    const mData = mSnapDoc.data();
    const tokenReward = Math.max(0, Number(mission.tokenReward) || 0);
    const xpReward = Math.max(0, Number(mission.xpReward) || 0);
    const sxpReward = Math.max(0, Number(mission.seasonXpReward) || 0);
    const nextTokens = Math.max(0, Number(mData.tokens) || 0) + tokenReward;

    const patch = {
      tokens: nextTokens,
      lifetimeTokensEarned: (Number(mData.lifetimeTokensEarned) || 0) + tokenReward,
      updatedAt: Field.serverTimestamp()
    };

    if (xpReward > 0) {
      const nextXp = (Number(mData.xp) || 0) + xpReward;
      const tier = resolveRankTier(ctx.rankTiers, mData.elo ?? 1000, nextXp);
      patch.xp = nextXp;
      patch.clanRankId = tier.id;
      patch.clanRankName = tier.name;
      patch.clanRankOrder = tier.order ?? 0;
      const prevAct = aSnap.exists ? aSnap.data() : {};
      tx.set(activityRef, {
        discordId: userId,
        isMember: true,
        totalXp: nextXp,
        level: computeLevelFromXp(nextXp, ctx.xpCfg.levelXpBase ?? 100),
        missionXp: (Number(prevAct.missionXp) || 0) + xpReward,
        updatedAt: Field.serverTimestamp()
      }, { merge: true });
    }

    if (sxpReward > 0) {
      const prevSxp = bpSnap.exists ? Math.max(0, Number(bpSnap.get('seasonXp')) || 0) : 0;
      const nextSxp = Math.min(3000, prevSxp + sxpReward);
      patch.seasonXp = nextSxp;
      patch.activeSeasonId = 'season_1';
      tx.set(bpRef, {
        seasonId: 'season_1',
        discordId: userId,
        seasonXp: nextSxp,
        level: computeBattlePassLevel(nextSxp, 100, 30),
        updatedAt: Timestamp.fromMillis(nowMs)
      }, { merge: true });
      tx.set(sxpLedgerRef, {
        txId: `mission_sxp_${userId}_${mission.id}_${periodKey}`,
        discordId: userId,
        type: 'credit',
        currency: 'seasonXp',
        amount: sxpReward,
        balanceAfter: nextSxp,
        source: 'mission',
        referenceId: `${mission.id}:${periodKey}`,
        dayKey: getCalendarDayKey(nowMs, timezone),
        note: `Seasonal mission: ${mission.title}`,
        createdAt: Timestamp.fromMillis(nowMs)
      });
    }

    tx.update(memberRef, patch);
    tx.update(progressRef, { claimed: true, claimedAt: Timestamp.fromMillis(nowMs), updatedAt: Timestamp.fromMillis(nowMs) });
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
      tokensEarned: tokenReward,
      xpEarned: xpReward,
      seasonXpEarned: sxpReward,
      tokensBalance: nextTokens
    };
  });
}

export async function listWebShopCatalog(guildId, userId) {
  const refs = getGuildRefs(guildId);
  const [ctx, memberSnap, itemsSnap, invSnap, purchasesSnap] = await Promise.all([
    loadGuildEconomyContext(refs),
    refs.members.doc(userId).get(),
    refs.shopItems.get(),
    refs.inventory.where('discordId', '==', userId).get(),
    refs.shopPurchases.where('discordId', '==', userId).orderBy('createdAt', 'desc').limit(30).get()
  ]);

  const rawItems = itemsSnap.empty ? [...DEFAULT_SHOP_ITEMS] : itemsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const activeItems = rawItems.filter((i) => i.active !== false).sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

  const compliance = getPremiumPaymentComplianceState(process.env, ctx.features);
  const member = memberSnap.exists ? memberSnap.data() : {};

  return {
    tokensBalance: Number(member.tokens) || 0,
    streakFreezes: Number(member.streakFreezes) || 0,
    activeCosmetics: member.activeCosmetics || {},
    tokenItems: activeItems.filter((i) => i.storeType === 'token'),
    premiumItems: activeItems.filter((i) => i.storeType === 'premium'),
    compliance,
    inventory: invSnap.docs
      .map((d) => ({ id: d.id, ...d.data(), acquiredAt: serializeTimestamp(d.data().acquiredAt), expiresAt: serializeTimestamp(d.data().expiresAt) }))
      .filter((i) => i.expired !== true),
    purchases: purchasesSnap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: serializeTimestamp(d.data().createdAt), refundedAt: serializeTimestamp(d.data().refundedAt) }))
  };
}

export async function purchaseWebTokenShopItem(guildId, userId, itemId, nowMs = Date.now(), refsOverride = null) {
  const refs = refsOverride || getGuildRefs(guildId);
  const ctx = await loadGuildEconomyContext(refs);
  if (ctx.features?.shopEnabled === false) {
    return { purchased: false, reason: 'shop_disabled', message: 'Token Shop is currently disabled.' };
  }

  const itemSnap = await refs.shopItems.doc(itemId).get();
  const item = itemSnap.exists ? { id: itemSnap.id, ...itemSnap.data() } : DEFAULT_SHOP_ITEMS.find((i) => i.id === itemId);
  if (!item || item.active === false) return { purchased: false, reason: 'not_found', message: 'Item not found.' };
  if (item.storeType !== 'token') return { purchased: false, reason: 'wrong_store', message: 'Premium items cannot be bought with tokens.' };
  if (!ALLOWED_COSMETIC_CATEGORIES.has(item.category) || FORBIDDEN_ITEM_TERMS.test(`${item.id} ${item.name} ${item.description}`)) {
    throw new Error('Item violates cosmetic-only economy policy.');
  }

  const price = Math.max(1, Math.round(Number(item.priceTokens) || 0));
  const purchaseId = `pur_${userId}_${item.id}_${crypto.randomUUID().slice(0, 8)}`;
  const priorSnap = await refs.shopPurchases.where('discordId', '==', userId).get();
  const maxFreezes = Math.max(1, Number(ctx.rewardsCfg.streakFreezeMaxHeld) || 2);

  return refs.db.runTransaction(async (tx) => {
    const memberRef = refs.members.doc(userId);
    const shopRef = refs.shopItems.doc(item.id);
    const invRef = refs.inventory.doc(`${userId}__${item.id}`);
    const purRef = refs.shopPurchases.doc(purchaseId);

    const [mSnap, sSnap, iSnap, pSnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(shopRef),
      tx.get(invRef),
      tx.get(purRef)
    ]);

    if (pSnap.exists) return { purchased: false, reason: 'duplicate', message: 'Duplicate purchase.' };
    if (!mSnap.exists || mSnap.get('isMember') !== true) return { purchased: false, reason: 'not_member', message: 'Active membership required.' };

    const liveItem = sSnap.exists ? sSnap.data() : item;
    if (liveItem.stock !== null && liveItem.stock !== undefined && Number(liveItem.stock) <= 0) {
      return { purchased: false, reason: 'out_of_stock', message: 'Item out of stock.' };
    }

    const completedCount = priorSnap.docs.filter((d) => d.get('itemId') === item.id && d.get('status') === 'completed').length;
    if (liveItem.maxPerMember && completedCount >= Number(liveItem.maxPerMember)) {
      return { purchased: false, reason: 'limit_reached', message: `Purchase limit (${liveItem.maxPerMember}) reached.` };
    }

    const mData = mSnap.data();
    if (item.category === 'streak_freeze' && (Number(mData.streakFreezes) || 0) >= maxFreezes) {
      return { purchased: false, reason: 'max_freezes', message: `Max ${maxFreezes} Streak Freeze(s) already held.` };
    }

    const prevTokens = Math.max(0, Number(mData.tokens) || 0);
    if (prevTokens < price) {
      return { purchased: false, reason: 'insufficient_tokens', message: `Insufficient tokens (${prevTokens} ZT / ${price} ZT needed).` };
    }

    const nextTokens = prevTokens - price;
    const mPatch = {
      tokens: nextTokens,
      lifetimeTokensSpent: (Number(mData.lifetimeTokensSpent) || 0) + price,
      updatedAt: Field.serverTimestamp()
    };
    if (item.category === 'streak_freeze') mPatch.streakFreezes = (Number(mData.streakFreezes) || 0) + 1;
    tx.update(memberRef, mPatch);

    if (sSnap.exists) {
      const sPatch = { soldCount: (Number(liveItem.soldCount) || 0) + 1, updatedAt: Field.serverTimestamp() };
      if (liveItem.stock !== null && liveItem.stock !== undefined) sPatch.stock = Math.max(0, Number(liveItem.stock) - 1);
      tx.update(shopRef, sPatch);
    }

    const isStackable = item.category === 'streak_freeze' || item.category === 'event_ticket';
    const expiresAt = item.durationHours ? Timestamp.fromMillis(nowMs + Number(item.durationHours) * 3600 * 1000) : null;
    const prevQty = iSnap.exists && !iSnap.get('expired') ? Math.max(0, Number(iSnap.get('quantity')) || 0) : 0;

    tx.set(invRef, {
      id: `${userId}__${item.id}`,
      discordId: userId,
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      storeType: 'token',
      cosmeticValue: item.cosmeticValue ?? item.name,
      quantity: isStackable ? prevQty + 1 : 1,
      equipped: iSnap.exists ? Boolean(iSnap.get('equipped')) : false,
      permanent: !item.durationHours,
      expiresAt,
      expired: false,
      purchaseId,
      acquiredAt: Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs)
    }, { merge: true });

    tx.set(purRef, {
      purchaseId,
      discordId: userId,
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      storeType: 'token',
      quantity: 1,
      tokensSpent: price,
      status: 'completed',
      createdAt: Timestamp.fromMillis(nowMs)
    });

    tx.set(refs.tokenLedger.doc(`spend_${purchaseId}`), {
      txId: `spend_${purchaseId}`,
      discordId: userId,
      type: 'debit',
      currency: 'tokens',
      amount: price,
      balanceAfter: nextTokens,
      source: 'shop_purchase',
      referenceId: purchaseId,
      dayKey: getCalendarDayKey(nowMs, ctx.rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE),
      note: `Purchased ${item.name}`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return { purchased: true, purchaseId, item, tokensSpent: price, tokensBalance: nextTokens };
  });
}

export async function equipWebInventoryItem(guildId, userId, itemId, equip = true) {
  const refs = getGuildRefs(guildId);
  const invRef = refs.inventory.doc(`${userId}__${itemId}`);
  const memberRef = refs.members.doc(userId);

  return refs.db.runTransaction(async (tx) => {
    const [invSnap, memberSnap] = await Promise.all([tx.get(invRef), tx.get(memberRef)]);
    if (!invSnap.exists || invSnap.get('expired') === true) {
      throw new Error('Cosmetic item not found in active inventory.');
    }
    if (!memberSnap.exists) throw new Error('Member profile not found.');

    const inv = invSnap.data();
    const key = inv.category === 'color' ? 'profileColor' : inv.category;
    if (!['title', 'badge', 'frame', 'profileColor'].includes(key)) {
      throw new Error(`Items of type "${inv.category}" cannot be equipped.`);
    }

    const activeCosmetics = { ...(memberSnap.get('activeCosmetics') || {}) };
    activeCosmetics[key] = equip ? inv.cosmeticValue : null;

    tx.update(invRef, { equipped: Boolean(equip), updatedAt: Field.serverTimestamp() });
    tx.update(memberRef, { activeCosmetics, updatedAt: Field.serverTimestamp() });
    return { itemId, equipped: Boolean(equip), activeCosmetics };
  });
}

export async function getWebBattlePassOverview(guildId, userId, seasonId = 'season_1') {
  const refs = getGuildRefs(guildId);
  const [ctx, progressSnap, memberSnap, allSeasonsSnap] = await Promise.all([
    loadGuildEconomyContext(refs),
    refs.battlePassProgress.doc(`${seasonId}__${userId}`).get(),
    refs.members.doc(userId).get(),
    refs.seasons.get()
  ]);

  const season = ctx.season;
  const pData = progressSnap.exists
    ? progressSnap.data()
    : { seasonXp: memberSnap.exists ? Number(memberSnap.get('seasonXp')) || 0 : 0, hasPremium: Boolean(memberSnap.get?.('battlePassPremium')), claimedFreeLevels: [], claimedPremiumLevels: [] };

  const seasonXp = Number(pData.seasonXp) || 0;
  const xpPerLevel = Math.max(1, Number(season.xpPerLevel) || 100);
  const maxLevel = Math.max(1, Number(season.maxLevel) || 30);
  const level = computeBattlePassLevel(seasonXp, xpPerLevel, maxLevel);
  const claimedFree = new Set(Array.isArray(pData.claimedFreeLevels) ? pData.claimedFreeLevels : []);
  const claimedPremium = new Set(Array.isArray(pData.claimedPremiumLevels) ? pData.claimedPremiumLevels : []);
  const hasPremium = Boolean(pData.hasPremium || memberSnap.get?.('battlePassPremium'));

  return {
    season: {
      ...season,
      startsAt: serializeTimestamp(season.startsAt),
      endsAt: serializeTimestamp(season.endsAt)
    },
    seasonXp,
    level,
    maxLevel,
    xpPerLevel,
    currentLevelProgressXp: seasonXp - level * xpPerLevel,
    hasPremium,
    compliance: getPremiumPaymentComplianceState(process.env, ctx.features),
    tiers: (season.tiers || []).map((t) => ({
      ...t,
      unlocked: level >= t.level,
      freeClaimed: claimedFree.has(t.level),
      premiumClaimed: claimedPremium.has(t.level),
      canClaimFree: level >= t.level && !claimedFree.has(t.level) && Boolean(t.freeReward),
      canClaimPremium: hasPremium && level >= t.level && !claimedPremium.has(t.level) && Boolean(t.premiumReward)
    })),
    seasonHistory: allSeasonsSnap.docs
      .map((d) => ({ seasonId: d.id, ...d.data(), startsAt: serializeTimestamp(d.data().startsAt), endsAt: serializeTimestamp(d.data().endsAt) }))
      .filter((s) => s.status === 'archived')
  };
}

export async function claimWebBattlePassReward(guildId, userId, level, track = 'free', seasonId = 'season_1', nowMs = Date.now(), refsOverride = null) {
  const refs = refsOverride || getGuildRefs(guildId);
  const ctx = await loadGuildEconomyContext(refs);
  if (ctx.features?.battlePassEnabled === false) return { claimed: false, reason: 'disabled', message: 'Battle Pass is disabled.' };
  if (track !== 'free' && track !== 'premium') return { claimed: false, reason: 'invalid_track', message: 'Invalid track.' };

  const targetLevel = Math.floor(Number(level) || 0);
  const tier = (ctx.season.tiers || []).find((t) => t.level === targetLevel);
  if (!tier) return { claimed: false, reason: 'invalid_level', message: 'Invalid tier level.' };
  const reward = track === 'free' ? tier.freeReward : tier.premiumReward;
  if (!reward) return { claimed: false, reason: 'no_reward', message: 'No reward on that tier.' };

  const memberRef = refs.members.doc(userId);
  const progressRef = refs.battlePassProgress.doc(`${seasonId}__${userId}`);
  const txId = `bp_${seasonId}_${track}_${targetLevel}_${userId}`;
  const ledgerRef = refs.tokenLedger.doc(txId);

  return refs.db.runTransaction(async (tx) => {
    const [mSnap, pSnap, lSnap] = await Promise.all([tx.get(memberRef), tx.get(progressRef), tx.get(ledgerRef)]);
    if (!mSnap.exists || mSnap.get('isMember') !== true) return { claimed: false, reason: 'not_member', message: 'Active membership required.' };

    const pData = pSnap.exists ? pSnap.data() : { seasonXp: Number(mSnap.get('seasonXp')) || 0, claimedFreeLevels: [], claimedPremiumLevels: [], hasPremium: Boolean(mSnap.get('battlePassPremium')) };
    const currentLevel = computeBattlePassLevel(Number(pData.seasonXp) || 0, ctx.season.xpPerLevel || 100, ctx.season.maxLevel || 30);
    const hasPremium = Boolean(pData.hasPremium || mSnap.get('battlePassPremium'));

    if (currentLevel < targetLevel) return { claimed: false, reason: 'locked', message: `Reach Battle Pass Level ${targetLevel} first.` };
    if (track === 'premium' && !hasPremium) return { claimed: false, reason: 'premium_required', message: 'Premium Battle Pass required.' };

    const field = track === 'free' ? 'claimedFreeLevels' : 'claimedPremiumLevels';
    const prev = Array.isArray(pData[field]) ? pData[field] : [];
    if (prev.includes(targetLevel) || lSnap.exists) return { claimed: false, reason: 'already_claimed', message: 'Tier already claimed.' };

    const addTokens = Math.max(0, Number(reward.amount) || 0);
    const nextTokens = Math.max(0, Number(mSnap.get('tokens')) || 0) + addTokens;

    if (addTokens > 0) {
      tx.update(memberRef, {
        tokens: nextTokens,
        lifetimeTokensEarned: (Number(mSnap.get('lifetimeTokensEarned')) || 0) + addTokens,
        updatedAt: Field.serverTimestamp()
      });
    }

    tx.set(ledgerRef, {
      txId,
      discordId: userId,
      type: 'credit',
      currency: addTokens > 0 ? 'tokens' : 'cosmetic',
      amount: addTokens > 0 ? addTokens : 1,
      balanceAfter: nextTokens,
      source: 'battlepass_reward',
      referenceId: `${seasonId}:${track}:${targetLevel}`,
      dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
      note: `Battle Pass Tier ${targetLevel} (${track}): ${reward.label}`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    if (reward.type && reward.type !== 'tokens' && reward.cosmeticValue) {
      const invId = `${userId}__bp_${seasonId}_${track}_${targetLevel}`;
      tx.set(refs.inventory.doc(invId), {
        id: invId,
        discordId: userId,
        itemId: `bp_${seasonId}_${track}_${targetLevel}`,
        itemName: reward.cosmeticValue,
        category: reward.type,
        storeType: 'battlepass',
        cosmeticValue: reward.cosmeticValue,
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

    tx.set(progressRef, {
      seasonId,
      discordId: userId,
      seasonXp: Number(pData.seasonXp) || 0,
      level: currentLevel,
      hasPremium,
      [field]: [...prev, targetLevel].sort((a, b) => a - b),
      updatedAt: Timestamp.fromMillis(nowMs)
    }, { merge: true });

    return { claimed: true, level: targetLevel, track, reward, tokensEarned: addTokens, tokensBalance: nextTokens };
  });
}

export async function processWebPaymentWebhook({ guildId, rawBody, signatureHeader, secret = process.env.PAYMENT_WEBHOOK_SECRET, nowMs = Date.now(), refsOverride = null }) {
  const verified = verifyPaymentWebhookSignature({ rawBody, signatureHeader, secret, nowSec: Math.floor(nowMs / 1000) });
  if (!verified) return { ok: false, status: 401, reason: 'invalid_signature', message: 'Invalid webhook signature.' };

  let payload;
  try { payload = JSON.parse(rawBody); } catch { return { ok: false, status: 400, reason: 'invalid_json', message: 'Malformed JSON.' }; }

  const eventId = String(payload?.eventId || '').trim();
  const eventType = String(payload?.eventType || '').trim();
  const orderId = String(payload?.orderId || '').trim();
  if (!eventId || !eventType || !orderId) return { ok: false, status: 400, reason: 'missing_fields', message: 'Missing required webhook fields.' };

  const refs = refsOverride || getGuildRefs(guildId);
  const webhookRef = refs.paymentWebhooks.doc(eventId);
  const orderRef = refs.paymentOrders.doc(orderId);
  const metricsRef = refs.monetizationMetrics.doc('summary');

  return refs.db.runTransaction(async (tx) => {
    const [whSnap, ordSnap, metSnap] = await Promise.all([tx.get(webhookRef), tx.get(orderRef), tx.get(metricsRef)]);
    if (whSnap.exists) return { ok: true, status: 200, duplicate: true, eventId };
    if (!ordSnap.exists) return { ok: false, status: 404, reason: 'order_not_found', message: 'Order not found.' };

    const order = ordSnap.data();
    const mRef = refs.members.doc(order.discordId);
    const invId = order.productType === 'premium_item' ? `${order.discordId}__${order.productId}` : null;
    const invRef = invId ? refs.inventory.doc(invId) : null;
    const bpRef = order.productType === 'battlepass_premium' ? refs.battlePassProgress.doc(`${order.productId || 'season_1'}__${order.discordId}`) : null;

    const [mSnap, invSnap, bpSnap] = await Promise.all([
      tx.get(mRef),
      invRef ? tx.get(invRef) : Promise.resolve(null),
      bpRef ? tx.get(bpRef) : Promise.resolve(null)
    ]);

    const metrics = metSnap.exists ? metSnap.data() : { totalPaidOrders: 0, totalGrossCents: 0, totalRefunds: 0, totalChargebacks: 0 };

    if (eventType === 'payment.succeeded') {
      if (Number(payload.amountCents) !== Number(order.amountCents)) {
        return { ok: false, status: 400, reason: 'amount_mismatch', message: 'Price integrity check failed.' };
      }
      if (order.status !== 'paid') {
        if (order.productType === 'battlepass_premium' && bpRef) {
          if (mSnap.exists) tx.update(mRef, { battlePassPremium: true, updatedAt: Field.serverTimestamp() });
          tx.set(bpRef, { seasonId: order.productId || 'season_1', discordId: order.discordId, hasPremium: true, seasonXp: bpSnap?.exists ? Number(bpSnap.get('seasonXp')) || 0 : 0, updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
        } else if (invRef) {
          tx.set(invRef, {
            id: invId,
            discordId: order.discordId,
            itemId: order.productId,
            itemName: order.productName,
            category: order.category,
            storeType: 'premium',
            cosmeticValue: order.cosmeticValue || order.productName,
            quantity: 1,
            equipped: false,
            permanent: true,
            expiresAt: null,
            expired: false,
            purchaseId: orderId,
            acquiredAt: Timestamp.fromMillis(nowMs),
            updatedAt: Timestamp.fromMillis(nowMs)
          }, { merge: true });
        }
        tx.set(metricsRef, {
          totalPaidOrders: (Number(metrics.totalPaidOrders) || 0) + 1,
          totalGrossCents: (Number(metrics.totalGrossCents) || 0) + Number(order.amountCents),
          updatedAt: Timestamp.fromMillis(nowMs)
        }, { merge: true });
      }
      tx.update(orderRef, { status: 'paid', receiptNumber: order.receiptNumber || `RCPT-${orderId.toUpperCase()}`, providerEventId: eventId, updatedAt: Timestamp.fromMillis(nowMs) });
    } else if (eventType === 'payment.refunded' || eventType === 'payment.chargeback') {
      const nextStatus = eventType === 'payment.chargeback' ? 'chargeback' : 'refunded';
      if (order.productType === 'battlepass_premium' && bpRef) {
        if (mSnap.exists) tx.update(mRef, { battlePassPremium: false, updatedAt: Field.serverTimestamp() });
        tx.set(bpRef, { hasPremium: false, updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
      } else if (invRef && invSnap?.exists) {
        tx.update(invRef, { quantity: 0, equipped: false, expired: true, revokedReason: nextStatus, updatedAt: Timestamp.fromMillis(nowMs) });
      }
      tx.update(orderRef, { status: nextStatus, providerEventId: eventId, updatedAt: Timestamp.fromMillis(nowMs) });
      tx.set(metricsRef, {
        totalRefunds: (Number(metrics.totalRefunds) || 0) + (nextStatus === 'refunded' ? 1 : 0),
        totalChargebacks: (Number(metrics.totalChargebacks) || 0) + (nextStatus === 'chargeback' ? 1 : 0),
        updatedAt: Timestamp.fromMillis(nowMs)
      }, { merge: true });
    } else {
      return { ok: false, status: 400, reason: 'unsupported_event', message: 'Unsupported event type.' };
    }

    tx.set(webhookRef, { eventId, eventType, orderId, signatureVerified: true, processedAt: Timestamp.fromMillis(nowMs) });
    return { ok: true, status: 200, duplicate: false, eventId, eventType, orderId };
  });
}

export async function refundWebTokenShopPurchase(guildId, { purchaseId, actorId, reason = 'Owner refund' }, nowMs = Date.now(), refsOverride = null) {
  const refs = refsOverride || getGuildRefs(guildId);
  const purRef = refs.shopPurchases.doc(purchaseId);

  return refs.db.runTransaction(async (tx) => {
    const pSnap = await tx.get(purRef);
    if (!pSnap.exists) throw new Error('Purchase record not found.');
    const p = pSnap.data();
    if (p.status !== 'completed') throw new Error(`Purchase is already ${p.status}.`);

    const mRef = refs.members.doc(p.discordId);
    const invRef = refs.inventory.doc(`${p.discordId}__${p.itemId}`);
    const ledRef = refs.tokenLedger.doc(`refund_${purchaseId}`);
    const [mSnap, invSnap, ledSnap] = await Promise.all([tx.get(mRef), tx.get(invRef), tx.get(ledRef)]);
    if (ledSnap.exists) throw new Error('Refund already applied.');
    if (!mSnap.exists) throw new Error('Member not found.');

    const refundAmt = Math.max(0, Number(p.tokensSpent) || 0);
    const nextTokens = Math.max(0, Number(mSnap.get('tokens')) || 0) + refundAmt;

    const mPatch = {
      tokens: nextTokens,
      lifetimeTokensSpent: Math.max(0, (Number(mSnap.get('lifetimeTokensSpent')) || 0) - refundAmt),
      updatedAt: Field.serverTimestamp()
    };
    if (p.category === 'streak_freeze') mPatch.streakFreezes = Math.max(0, (Number(mSnap.get('streakFreezes')) || 0) - 1);

    tx.update(mRef, mPatch);
    tx.update(purRef, { status: 'refunded', refundedAt: Timestamp.fromMillis(nowMs), refundedBy: actorId, refundReason: reason });

    if (invSnap.exists) {
      const nextQty = Math.max(0, Number(invSnap.get('quantity')) || 1) - 1;
      tx.update(invRef, nextQty <= 0 ? { quantity: 0, equipped: false, expired: true, updatedAt: Timestamp.fromMillis(nowMs) } : { quantity: nextQty, updatedAt: Timestamp.fromMillis(nowMs) });
    }

    tx.set(ledRef, {
      txId: `refund_${purchaseId}`,
      discordId: p.discordId,
      type: 'refund',
      currency: 'tokens',
      amount: refundAmt,
      balanceAfter: nextTokens,
      source: 'shop_refund',
      referenceId: purchaseId,
      dayKey: getCalendarDayKey(nowMs, DEFAULT_REWARDS_TIMEZONE),
      note: `Refund: ${p.itemName} (${reason})`,
      createdAt: Timestamp.fromMillis(nowMs)
    });

    return { refunded: true, purchaseId, refundAmount: refundAmt, tokensBalance: nextTokens };
  });
}
