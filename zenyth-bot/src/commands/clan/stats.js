import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, loadSyncedMember } from './helpers.js';

export const statsCommand = {
  data: new SlashCommandBuilder()
    .setName('stats')
    .setDescription('View separated competitive and activity statistics')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const loaded = await loadSyncedMember(interaction, context);
    if (!loaded) return;

    const { user, memberData, activityData, tier, level, winRate } = loaded;
    const embed = buildZenythEmbed(`${user.username} · Detailed Statistics`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .addFields(
        {
          name: 'Competitive',
          value: [
            `Rank: **${tier.name}**`,
            `ELO: **${memberData.elo ?? 1000}**`,
            `Points: **${memberData.points ?? 0}**`,
            `Record: **${memberData.wins ?? 0}W / ${memberData.losses ?? 0}L / ${memberData.draws ?? 0}D**`,
            `Win Rate: **${winRate}%**`
          ].join('\n'),
          inline: true
        },
        {
          name: 'Activity & XP',
          value: [
            `Total XP: **${memberData.xp ?? 0}**`,
            `Level: **${level}**`,
            `Messages Counted: **${activityData.messageCount ?? 0}**`,
            `Message XP: **${activityData.messageXp ?? 0}**`,
            `Match XP: **${activityData.matchXp ?? 0}**`,
            `Event XP: **${activityData.eventXp ?? 0}**`
          ].join('\n'),
          inline: true
        }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
