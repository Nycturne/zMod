import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms
} from '../../services/moderationService.js';

export const slowmodeCommand = {
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Set slowmode delay on the current channel')
    .addIntegerOption((opt) =>
      opt.setName('seconds').setDescription('Delay in seconds (0-21600)').setRequired(true).setMinValue(0).setMaxValue(21600)
    )
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageChannels))) return;
    if (typeof interaction.channel?.setRateLimitPerUser !== 'function') {
      return replyEphemeral(interaction, 'Slowmode cannot be configured on this channel type.');
    }
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageChannels], interaction.channel))) return;

    const seconds = interaction.options.getInteger('seconds', true);
    const reason = interaction.options.getString('reason') ?? 'Slowmode adjusted by moderator';

    await interaction.channel.setRateLimitPerUser(seconds, `${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'slowmode',
      moderatorId: interaction.user.id,
      reason,
      metadata: { channelId: interaction.channelId, seconds },
      summary: `<#${interaction.channelId}> slowmode set to **${seconds}s** by <@${interaction.user.id}>.`
    });

    return interaction.reply(
      seconds === 0 ? 'Slowmode disabled for this channel.' : `Slowmode set to **${seconds} second(s)**.`
    );
  }
};
