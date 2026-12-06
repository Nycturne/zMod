import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { isValidSnowflake } from '../../database/schema.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms
} from '../../services/moderationService.js';

export const unbanCommand = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Unban a user by Discord ID')
    .addStringOption((opt) => opt.setName('user_id').setDescription('Discord user ID').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(400)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.BanMembers))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.BanMembers]))) return;

    const userId = interaction.options.getString('user_id', true).trim();
    const reason = interaction.options.getString('reason', true);

    if (!isValidSnowflake(userId)) {
      return replyEphemeral(interaction, 'Provide a valid 17-20 digit Discord user ID.');
    }

    const existingBan = await interaction.guild.bans.fetch(userId).catch(() => null);
    if (!existingBan) {
      return replyEphemeral(interaction, `User \`${userId}\` is not currently banned.`);
    }

    await interaction.guild.bans.remove(userId, `${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'unban',
      targetId: userId,
      moderatorId: interaction.user.id,
      reason,
      summary: `User \`${userId}\` was unbanned by <@${interaction.user.id}>: ${reason}`
    });

    return interaction.reply(`Unbanned user \`${userId}\`. Reason: ${reason}`);
  }
};
