import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const banCommand = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a member from the server')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to ban').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400))
    .addIntegerOption((opt) =>
      opt.setName('delete_days').setDescription('Delete recent message days (0-7)').setMinValue(0).setMaxValue(7)
    ),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.BanMembers))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.BanMembers]))) return;

    const user = interaction.options.getUser('member', true);
    const reason = interaction.options.getString('reason', true);
    const deleteDays = interaction.options.getInteger('delete_days') ?? 0;

    const target = await resolveAndValidateTarget(interaction, user, 'ban');
    if (!target) return;

    await target.ban({
      reason: `${reason} (Moderator: ${interaction.user.username})`,
      deleteMessageSeconds: deleteDays * 86400
    });

    await recordModerationCase(context, {
      type: 'ban',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      metadata: { deleteDays },
      summary: `**${user.username}** (<@${user.id}>) was banned by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Banned **${user.username}** (\`${user.id}\`). Reason: ${reason}`);
  }
};
