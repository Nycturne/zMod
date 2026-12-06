import { Field } from '../database/firebase.js';
import { computeLevelFromXp, resolveRankTier } from '../database/schema.js';
import { syncMemberRankRole } from './memberSyncService.js';

/**
 * Award cooldown-gated message XP without storing message content.
 * Only recalculates rank roles when XP is actually granted and tier changes.
 */
export async function awardMessageXp(context, message) {
  if (!message || message.author?.bot || !message.guild) return { awarded: false, reason: 'ignored' };
  if (message.guildId !== context.env.guildId) return { awarded: false, reason: 'wrong_guild' };

  const { store, configManager } = context;
  const { xp: xpConfig, rankTiers, features } = await configManager.getState();
  if (features?.xpEnabled === false) return { awarded: false, reason: 'disabled' };

  const userId = message.author.id;
  const memberRef = store.members.doc(userId);
  const activityRef = store.activity.doc(userId);
  const nowMs = Date.now();
  const cooldownMs = Math.max(1, Number(xpConfig.messageCooldownSeconds) || 60) * 1000;
  const xpAmount = Math.max(0, Number(xpConfig.messageXpAmount) || 0);

  if (xpAmount === 0) return { awarded: false, reason: 'disabled' };

  const outcome = await store.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef)
    ]);

    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { awarded: false, reason: 'unsynced_member' };
    }

    const lastMs = activitySnap.exists
      ? activitySnap.get('lastMessageAt')?.toMillis?.() ?? 0
      : 0;

    if (nowMs - lastMs < cooldownMs) {
      return { awarded: false, reason: 'cooldown' };
    }

    const memberData = memberSnap.data();
    const prevXp = Number(memberData.xp) || 0;
    const nextXp = prevXp + xpAmount;
    const prevTierId = memberData.clanRankId ?? null;
    const nextTier = resolveRankTier(rankTiers, memberData.elo ?? xpConfig.startingElo, nextXp);
    const nextLevel = computeLevelFromXp(nextXp, xpConfig.levelXpBase);

    tx.update(memberRef, {
      xp: nextXp,
      clanRankId: nextTier.id,
      clanRankName: nextTier.name,
      clanRankOrder: nextTier.order ?? 0,
      updatedAt: Field.serverTimestamp()
    });

    const prevActivity = activitySnap.exists ? activitySnap.data() : {};
    tx.set(
      activityRef,
      {
        discordId: userId,
        isMember: true,
        totalXp: nextXp,
        level: nextLevel,
        messageCount: (Number(prevActivity.messageCount) || 0) + 1,
        messageXp: (Number(prevActivity.messageXp) || 0) + xpAmount,
        eventXp: Number(prevActivity.eventXp) || 0,
        matchXp: Number(prevActivity.matchXp) || 0,
        lastMessageAt: Field.serverTimestamp(),
        lastActivityAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    return {
      awarded: true,
      xpAwarded: xpAmount,
      totalXp: nextXp,
      level: nextLevel,
      tierChanged: prevTierId !== nextTier.id,
      nextTier
    };
  });

  if (outcome.awarded && outcome.tierChanged) {
    await syncMemberRankRole(context, message.guild, userId).catch(() => {});
  }

  return outcome;
}

/**
 * Atomically award XP (e.g. event participation) to an active member and update rank tier.
 */
export async function awardMemberXp(context, { guild, userId, amount, source = 'event' }) {
  const { store, configManager } = context;
  const { xp: xpConfig, rankTiers, features } = await configManager.getState();
  if (features?.xpEnabled === false) return { awarded: false, reason: 'disabled' };
  const safeAmount = Math.max(0, Math.round(Number(amount) || 0));
  if (safeAmount === 0) return { awarded: false };

  const memberRef = store.members.doc(userId);
  const activityRef = store.activity.doc(userId);

  const result = await store.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef)
    ]);
    if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
      return { awarded: false, reason: 'not_active_member' };
    }

    const memberData = memberSnap.data();
    const nextXp = (Number(memberData.xp) || 0) + safeAmount;
    const prevTierId = memberData.clanRankId ?? null;
    const nextTier = resolveRankTier(rankTiers, memberData.elo ?? xpConfig.startingElo, nextXp);
    const nextLevel = computeLevelFromXp(nextXp, xpConfig.levelXpBase);

    tx.update(memberRef, {
      xp: nextXp,
      clanRankId: nextTier.id,
      clanRankName: nextTier.name,
      clanRankOrder: nextTier.order ?? 0,
      updatedAt: Field.serverTimestamp()
    });

    const prevActivity = activitySnap.exists ? activitySnap.data() : {};
    const sourceField = source === 'event' ? 'eventXp' : source === 'match' ? 'matchXp' : 'messageXp';
    tx.set(
      activityRef,
      {
        discordId: userId,
        isMember: true,
        totalXp: nextXp,
        level: nextLevel,
        [sourceField]: (Number(prevActivity[sourceField]) || 0) + safeAmount,
        lastActivityAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    return {
      awarded: true,
      nextXp,
      nextLevel,
      tierChanged: prevTierId !== nextTier.id,
      nextTier
    };
  });

  if (result.awarded && result.tierChanged && guild) {
    await syncMemberRankRole(context, guild, userId).catch(() => {});
  }
  return result;
}
