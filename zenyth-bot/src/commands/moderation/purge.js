import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  bulkDeleteMessages,
  recordModerationCase,
  requireBotPerms
} from '../../services/moderationService.js';

export const purgeCommand = {
  data: new SlashCommandBuilder()
    .setName('purge')
    .setDescription('Bulk delete messages filtered by member or text')
    .addIntegerOption((opt) =>
      opt.setName('amount').setDescription('Messages to scan (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)
    )
    .addUserOption((opt) => opt.setName('member').setDescription('Only delete messages by this member'))
    .addStringOption((opt) => opt.setName('contains').setDescription('Only delete messages containing this text')),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageMessages))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageMessages], interaction.channel))) return;

    const amount = interaction.options.getInteger('amount', true);
    const targetUser = interaction.options.getUser('member');
    const contains = interaction.options.getString('contains');

    const deletedCount = await bulkDeleteMessages({
      channel: interaction.channel,
      amount,
      targetUserId: targetUser?.id ?? null,
      containsText: contains
    });

    await recordModerationCase(context, {
      type: 'purge',
      targetId: targetUser?.id ?? null,
      moderatorId: interaction.user.id,
      reason: `Purged ${deletedCount} filtered message(s) in #${interaction.channel.name ?? interaction.channelId}`,
      metadata: { channelId: interaction.channelId, amount, deletedCount, filterText: Boolean(contains) },
      summary: `<@${interaction.user.id}> purged **${deletedCount}** message(s) in <#${interaction.channelId}>.`
    });

    return interaction.reply({
      content: `Purged **${deletedCount}** matching message(s).`,
      flags: MessageFlags.Ephemeral
    });
  }
};
