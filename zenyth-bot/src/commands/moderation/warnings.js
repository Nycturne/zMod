import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { authorizeModerator } from '../../services/moderationService.js';
import { buildZenythEmbed, formatDiscordTimestamp } from '../clan/helpers.js';

export const warningsCommand = {
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('View warning history for a member')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect').setRequired(true)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ModerateMembers))) return;

    const user = interaction.options.getUser('member', true);
    const snap = await context.store.moderation
      .where('targetId', '==', user.id)
      .where('type', '==', 'warn')
      .orderBy('createdAt', 'desc')
      .limit(15)
      .get();

    if (snap.empty) {
      return interaction.reply({
        content: `No warnings recorded for **${user.username}**.`,
        flags: MessageFlags.Ephemeral
      });
    }

    const lines = snap.docs.map((doc) => {
      const d = doc.data();
      return `• \`${doc.id}\` — ${d.reason} (by <@${d.moderatorId}> · ${formatDiscordTimestamp(d.createdAt, 'R')})`;
    });

    const embed = buildZenythEmbed(`Warnings · ${user.username} (${snap.size})`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .setDescription(lines.join('\n'));

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
