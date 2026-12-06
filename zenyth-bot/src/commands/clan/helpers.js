import { EmbedBuilder } from 'discord.js';
import { computeLevelFromXp, resolveRankTier } from '../../database/schema.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { computeWinRate } from '../../services/eloService.js';
import { getMemberLeaderboardPosition } from '../../services/matchService.js';

export const CLAN_EMBED_COLOR = 0xd4d4d4;

/**
 * Resolve a target Discord user, load their Firestore member + activity records,
 * and reply ephemerally if they have not synced yet.
 */
export async function loadSyncedMember(interaction, context, optionName = 'member') {
  const user = interaction.options.getUser(optionName) ?? interaction.user;
  const [memberSnap, activitySnap, guildState] = await Promise.all([
    context.store.members.doc(user.id).get(),
    context.store.activity.doc(user.id).get(),
    context.configManager.getState()
  ]);

  if (!memberSnap.exists) {
    await replyEphemeral(
      interaction,
      `No Zenyth profile exists yet for **${user.username}**. They must join or wait for member sync.`
    );
    return null;
  }

  const memberData = memberSnap.data();
  const activityData = activitySnap.exists ? activitySnap.data() : {};
  const tier = resolveRankTier(
    guildState.rankTiers,
    memberData.elo ?? guildState.xp.startingElo,
    memberData.xp ?? 0
  );
  const level = computeLevelFromXp(memberData.xp ?? 0, guildState.xp.levelXpBase);
  const winRate = computeWinRate(memberData.wins, memberData.losses, memberData.draws);
  const eloRankPos = await getMemberLeaderboardPosition(context.store, memberData, 'elo');

  return {
    user,
    memberData,
    activityData,
    tier,
    level,
    winRate,
    eloRankPos,
    guildState
  };
}

export function formatDiscordTimestamp(value, style = 'D') {
  if (!value) return 'Unknown';
  const millis = typeof value.toMillis === 'function'
    ? value.toMillis()
    : value instanceof Date
      ? value.getTime()
      : typeof value.seconds === 'number'
        ? value.seconds * 1000
        : null;
  if (!millis) return 'Unknown';
  return `<t:${Math.floor(millis / 1000)}:${style}>`;
}

export function buildZenythEmbed(title) {
  return new EmbedBuilder().setColor(CLAN_EMBED_COLOR).setTitle(title).setTimestamp();
}
