import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  bulkDeleteMessages,
  recordModerationCase,
  requireBotPerms
} from '../../services/moderationService.js';

export const clearCommand = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Delete recent messages in this channel (up to 14 days old)')
    .addIntegerOption((opt) =>
      opt.setName('amount').setDescription('Number of messages to inspect (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageMessages))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageMessages], interaction.channel))) return;

    const amount = interaction.options.getInteger('amount', true);
    const deletedCount = await bulkDeleteMessages({
      channel: interaction.channel,
      amount
    });

    await recordModerationCase(context, {
      type: 'clear',
      moderatorId: interaction.user.id,
      reason: `Cleared ${deletedCount} message(s) in #${interaction.channel.name ?? interaction.channelId}`,
      metadata: { channelId: interaction.channelId, requested: amount, deletedCount },
      summary: `<@${interaction.user.id}> cleared **${deletedCount}** message(s) in <#${interaction.channelId}>.`
    });

    return interaction.reply({
      content: `Deleted **${deletedCount}** message(s).`,
      flags: MessageFlags.Ephemeral
    });
  }
};
