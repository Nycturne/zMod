import { replyEphemeral } from '../middleware/permissions.js';
import { enterGiveaway } from '../services/giveawayService.js';
import { updateEventRegistration } from '../services/eventService.js';
import { closeTicket, createSupportTicket } from '../services/ticketService.js';
import { votePoll, voteSuggestion } from '../services/communityService.js';
import { claimDailyReward } from '../services/dailyRewardsService.js';
import { claimAllCompletedMissions } from '../services/missionService.js';
import { claimAllAvailableBattlePassRewards } from '../services/battlePassService.js';

/**
 * Route all Discord button interactions to their corresponding service handlers.
 */
export async function routeComponentInteraction(interaction, context) {
  if (!interaction.isButton()) return;

  const parts = interaction.customId.split(':');
  const [namespace, action, id, extra] = parts;

  if (namespace === 'giveaway' && action === 'enter' && id) {
    const member = interaction.member ?? (await interaction.guild.members.fetch(interaction.user.id).catch(() => null));
    const res = await enterGiveaway(context, id, member);
    return replyEphemeral(interaction, res.message);
  }

  if (namespace === 'event' && (action === 'register' || action === 'unregister') && id) {
    const res = await updateEventRegistration(context, id, interaction.user.id, action);
    return replyEphemeral(interaction, res.message);
  }

  if (namespace === 'ticket' && action === 'create') {
    const res = await createSupportTicket(context, interaction.guild, interaction.user);
    if (res.alreadyOpen) {
      return replyEphemeral(interaction, `You already have an open ticket: <#${res.channelId}>`);
    }
    return replyEphemeral(interaction, `Support ticket created: ${res.channel}`);
  }

  if (namespace === 'ticket' && action === 'close') {
    await interaction.deferReply();
    const res = await closeTicket(context, {
      channel: interaction.channel,
      actor: interaction.member
    });
    return interaction.editReply(
      `Ticket \`${res.ticketId}\` closed by ${interaction.user}. Archived **${res.messageCount}** message(s).`
    );
  }

  if (namespace === 'poll' && action === 'vote' && id && extra !== undefined) {
    const optionIdx = Number(extra);
    await votePoll(context, id, optionIdx, interaction.user.id);
    return replyEphemeral(interaction, `Your vote for option **${optionIdx + 1}** has been recorded.`);
  }

  if (namespace === 'suggest' && action === 'vote' && id && (extra === 'up' || extra === 'down')) {
    await voteSuggestion(context, id, extra, interaction.user.id);
    return replyEphemeral(interaction, 'Your suggestion vote has been updated.');
  }

  if (namespace === 'rewards' && action === 'daily_claim') {
    const res = await claimDailyReward(context, { userId: interaction.user.id, guild: interaction.guild });
    if (!res.claimed) return replyEphemeral(interaction, res.message);
    return replyEphemeral(
      interaction,
      `Claimed Daily Reward (**${res.cycleLabel}**): **+${res.xpEarned} XP**, **+${res.tokensEarned} ZT**, Streak: **${res.streak} day(s)**.`
    );
  }

  if (namespace === 'rewards' && action === 'claim_missions') {
    const claimed = await claimAllCompletedMissions(context, { userId: interaction.user.id });
    if (claimed.length === 0) {
      return replyEphemeral(interaction, 'No completed missions are waiting to be claimed right now.');
    }
    const zt = claimed.reduce((a, m) => a + (m.tokensEarned || 0), 0);
    const sxp = claimed.reduce((a, m) => a + (m.seasonXpEarned || 0), 0);
    return replyEphemeral(
      interaction,
      `Claimed **${claimed.length}** mission(s): **+${zt} ZT**, **+${sxp} Season XP**.`
    );
  }

  if (namespace === 'rewards' && action === 'claim_bp') {
    const claimed = await claimAllAvailableBattlePassRewards(context, { userId: interaction.user.id, seasonId: 'season_1' });
    if (claimed.length === 0) {
      return replyEphemeral(interaction, 'No unlocked Battle Pass rewards are waiting to be claimed right now.');
    }
    return replyEphemeral(interaction, `Claimed **${claimed.length}** Battle Pass tier reward(s)!`);
  }

  return replyEphemeral(interaction, 'This button action is no longer recognized.');
}
