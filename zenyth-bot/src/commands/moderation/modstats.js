import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { authorizeModerator } from '../../services/moderationService.js';
import { buildZenythEmbed } from '../clan/helpers.js';

export const modstatsCommand = {
  data: new SlashCommandBuilder()
    .setName('modstats')
    .setDescription('View moderation case statistics for a moderator')
    .addUserOption((opt) => opt.setName('moderator').setDescription('Moderator to inspect (defaults to you)')),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ModerateMembers))) return;

    const moderator = interaction.options.getUser('moderator') ?? interaction.user;
    const snap = await context.store.moderation
      .where('moderatorId', '==', moderator.id)
      .orderBy('createdAt', 'desc')
      .limit(250)
      .get();

    const counts = {};
    for (const doc of snap.docs) {
      const type = doc.get('type') ?? 'other';
      counts[type] = (counts[type] ?? 0) + 1;
    }

    const breakdown = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([type, count]) => `• **${type}**: ${count}`)
      .join('\n');

    const embed = buildZenythEmbed(`Moderation Stats · ${moderator.username}`)
      .setThumbnail(moderator.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Total Logged Actions (last 250)', value: String(snap.size), inline: true },
        { name: 'Breakdown', value: breakdown || 'No moderation actions recorded yet.' }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
