import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const warnCommand = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Issue a formal warning to a member')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to warn').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Warning reason').setRequired(true).setMaxLength(400)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ModerateMembers))) return;

    const user = interaction.options.getUser('member', true);
    const reason = interaction.options.getString('reason', true);

    const target = await resolveAndValidateTarget(interaction, user, 'warn');
    if (!target) return;

    const modCase = await recordModerationCase(context, {
      type: 'warn',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      summary: `<@${user.id}> warned by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Warning recorded for ${user} (Case \`${modCase.id}\`). Reason: ${reason}`);
  }
};
