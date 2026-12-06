import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const untimeoutCommand = {
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Remove an active timeout from a member')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to untimeout').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(400)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ModerateMembers))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ModerateMembers]))) return;

    const user = interaction.options.getUser('member', true);
    const reason = interaction.options.getString('reason') ?? 'Timeout removed by moderator';

    const target = await resolveAndValidateTarget(interaction, user, 'untimeout');
    if (!target) return;

    await target.timeout(null, `${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'untimeout',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      summary: `Timeout removed for <@${user.id}> by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Removed timeout for **${user.username}**.`);
  }
};
