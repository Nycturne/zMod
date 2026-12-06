import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const kickCommand = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a member from the server')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to kick').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.KickMembers))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.KickMembers]))) return;

    const user = interaction.options.getUser('member', true);
    const reason = interaction.options.getString('reason', true);

    const target = await resolveAndValidateTarget(interaction, user, 'kick');
    if (!target) return;

    await target.kick(`${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'kick',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      summary: `**${user.username}** (<@${user.id}>) was kicked by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Kicked **${user.username}**. Reason: ${reason}`);
  }
};
