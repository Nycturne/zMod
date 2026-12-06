import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const timeoutCommand = {
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Temporarily timeout a member')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to timeout').setRequired(true))
    .addIntegerOption((opt) =>
      opt.setName('minutes').setDescription('Duration in minutes (1-40320)').setRequired(true).setMinValue(1).setMaxValue(40320)
    )
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ModerateMembers))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ModerateMembers]))) return;

    const user = interaction.options.getUser('member', true);
    const minutes = interaction.options.getInteger('minutes', true);
    const reason = interaction.options.getString('reason', true);

    const target = await resolveAndValidateTarget(interaction, user, 'timeout');
    if (!target) return;

    await target.timeout(minutes * 60_000, `${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'timeout',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      durationMinutes: minutes,
      summary: `<@${user.id}> timed out for **${minutes}m** by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Timed out **${user.username}** for **${minutes} minute(s)**. Reason: ${reason}`);
  }
};
