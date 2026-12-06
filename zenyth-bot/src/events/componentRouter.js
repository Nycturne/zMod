import { replyEphemeral } from '../middleware/permissions.js';
import { enterGiveaway } from '../services/giveawayService.js';
import { updateEventRegistration } from '../services/eventService.js';
import { closeTicket, createSupportTicket } from '../services/ticketService.js';
import { votePoll, voteSuggestion } from '../services/communityService.js';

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

  return replyEphemeral(interaction, 'This button action is no longer recognized.');
}
