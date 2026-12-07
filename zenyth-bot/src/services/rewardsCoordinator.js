import { DEFAULT_REWARDS_TIMEZONE, getCalendarDayKey } from './economyConstants.js';
import {
  ensureEconomyBaseline,
  grantMemberTokens,
  grantSeasonXp,
  isEligibleMessageForTokens
} from './economyService.js';
import { evaluateMemberAchievements, recordMissionProgress } from './missionService.js';

function hasRewardsStore(context) {
  return Boolean(
    context?.store?.tokenLedger &&
      context?.store?.missions &&
      context?.store?.missionProgress &&
      context?.store?.battlePassProgress
  );
}

/**
 * Safely process message-based token rewards (strictly cooldown-, length-, duplicate-hash-,
 * and daily-cap-gated) right after awardMessageXp succeeds.
 */
export async function handleEligibleMessageReward(context, message) {
  if (!hasRewardsStore(context)) return null;
  if (!message || message.author?.bot || !message.guild) return null;

  const userId = message.author.id;
  const nowMs = Date.now();
  if (!isEligibleMessageForTokens(userId, message.content, nowMs, 10)) {
    return null;
  }

  const state = context.configManager ? await context.configManager.getState() : {};
  if (state.features?.rewardsEnabled === false) return null;

  const rewardsCfg = state.rewards ?? {};
  const timezone = rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;
  const msgReward = Math.max(0, Number(rewardsCfg.messageTokenReward) || 2);
  const msgDailyCap = Math.max(0, Number(rewardsCfg.messageTokenDailyCap) || 20);
  const msgCooldownSec = Math.max(60, Number(rewardsCfg.messageTokenCooldownSeconds) || 300);
  const bucket = Math.floor(nowMs / (msgCooldownSec * 1000));

  let tokenRes = null;
  if (msgReward > 0) {
    tokenRes = await grantMemberTokens(context, {
      userId,
      amount: msgReward,
      source: 'message',
      txId: `msg_${userId}_${bucket}`,
      referenceId: `${getCalendarDayKey(nowMs, timezone)}:${bucket}`,
      note: 'Eligible server message activity',
      respectDailyCap: true,
      respectSourceCap: { limit: msgDailyCap },
      nowMs,
      timezone
    }).catch(() => null);
  }

  await recordMissionProgress(context, {
    userId,
    metric: 'message_eligible',
    increment: 1,
    nowMs
  }).catch(() => {});

  return tokenRes;
}

/**
 * Process verified 1v1 match rewards (match played tokens + winner bonus + Season XP + missions + achievements)
 * keyed deterministically on `match.matchId` to prevent duplicate payouts on retries/reconnects.
 */
export async function handleVerifiedMatchRewards(context, { match, nowMs = Date.now() }) {
  if (!hasRewardsStore(context) || !match?.matchId) return null;

  const state = context.configManager ? await context.configManager.getState() : {};
  if (state.features?.rewardsEnabled === false) return null;

  const rewardsCfg = state.rewards ?? {};
  const playedTokens = Math.max(0, Number(rewardsCfg.matchPlayedTokens) || 10);
  const victoryBonus = Math.max(0, Number(rewardsCfg.matchVictoryBonusTokens) || 15);
  const matchSxp = Math.max(0, Number(rewardsCfg.matchSeasonXp) || 25);
  const winSxp = Math.max(0, Number(rewardsCfg.matchWinSeasonXpBonus) || 15);
  const timezone = rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;

  const players = [match.player1Id, match.player2Id].filter(Boolean);
  for (const uid of players) {
    const isWinner = match.outcome === 'win' && match.winnerId === uid;
    if (playedTokens > 0) {
      await grantMemberTokens(context, {
        userId: uid,
        amount: playedTokens,
        source: 'match_played',
        txId: `match_played_${match.matchId}_${uid}`,
        referenceId: match.matchId,
        note: `Valid match played (${match.matchId})`,
        respectDailyCap: true,
        nowMs,
        timezone
      }).catch(() => {});
    }

    if (isWinner && victoryBonus > 0) {
      await grantMemberTokens(context, {
        userId: uid,
        amount: victoryBonus,
        source: 'match_victory',
        txId: `match_victory_${match.matchId}_${uid}`,
        referenceId: match.matchId,
        note: `Match victory bonus (${match.matchId})`,
        respectDailyCap: true,
        nowMs,
        timezone
      }).catch(() => {});
    }

    const totalSxp = matchSxp + (isWinner ? winSxp : 0);
    if (totalSxp > 0) {
      await grantSeasonXp(context, {
        userId: uid,
        amount: totalSxp,
        source: 'match',
        txId: `match_sxp_${match.matchId}_${uid}`,
        referenceId: match.matchId,
        note: isWinner ? 'Verified match win Season XP' : 'Verified match Season XP',
        nowMs
      }).catch(() => {});
    }

    await recordMissionProgress(context, {
      userId: uid,
      metric: 'match_played',
      increment: 1,
      nowMs
    }).catch(() => {});

    if (isWinner) {
      await recordMissionProgress(context, {
        userId: uid,
        metric: 'match_won',
        increment: 1,
        nowMs
      }).catch(() => {});
    }

    await evaluateMemberAchievements(context, { userId: uid, nowMs }).catch(() => {});
  }

  return true;
}

/**
 * Process confirmed event attendance rewards (NEVER triggered by registration alone)
 * keyed deterministically on `event_${eventId}_${userId}`.
 */
export async function handleConfirmedEventRewards(context, { eventId, attendees = [], wasLive = false, nowMs = Date.now() }) {
  if (!hasRewardsStore(context) || !eventId) return null;
  if (!wasLive && attendees.length === 0) return null;

  const state = context.configManager ? await context.configManager.getState() : {};
  if (state.features?.rewardsEnabled === false) return null;

  const rewardsCfg = state.rewards ?? {};
  const eventTokens = Math.max(0, Number(rewardsCfg.eventAttendanceTokens) || 25);
  const eventSxp = Math.max(0, Number(rewardsCfg.eventSeasonXp) || 40);
  const timezone = rewardsCfg.timezone || DEFAULT_REWARDS_TIMEZONE;

  for (const uid of attendees) {
    if (eventTokens > 0) {
      await grantMemberTokens(context, {
        userId: uid,
        amount: eventTokens,
        source: 'event',
        txId: `event_${eventId}_${uid}`,
        referenceId: eventId,
        note: `Confirmed attendance for event ${eventId}`,
        respectDailyCap: true,
        nowMs,
        timezone
      }).catch(() => {});
    }
    if (eventSxp > 0) {
      await grantSeasonXp(context, {
        userId: uid,
        amount: eventSxp,
        source: 'event',
        txId: `event_sxp_${eventId}_${uid}`,
        referenceId: eventId,
        note: `Event attendance Season XP (${eventId})`,
        nowMs
      }).catch(() => {});
    }
    await recordMissionProgress(context, {
      userId: uid,
      metric: 'event_attended',
      increment: 1,
      nowMs
    }).catch(() => {});
    await evaluateMemberAchievements(context, { userId: uid, nowMs }).catch(() => {});
  }

  return true;
}

/**
 * Attach economy activity callbacks onto bot runtime context.
 */
export function attachEconomyHooks(context) {
  context.onEconomyActivity = async ({ userId, metric, amount = 1, nowMs = Date.now() }) => {
    if (!hasRewardsStore(context)) return;
    await recordMissionProgress(context, { userId, metric, increment: amount, nowMs });
    await evaluateMemberAchievements(context, { userId, nowMs });
  };
  context.onEconomyPurchase = async ({ userId, nowMs = Date.now() }) => {
    if (!hasRewardsStore(context)) return;
    await evaluateMemberAchievements(context, { userId, nowMs });
  };
  return context;
}

export async function initializeEconomyOnStartup(context) {
  attachEconomyHooks(context);
  if (hasRewardsStore(context)) {
    await ensureEconomyBaseline(context.store);
  }
}
