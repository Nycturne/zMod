import { SlashCommandBuilder } from 'discord.js';
import { listMemberMissions } from '../../services/missionService.js';
import { buildDailyActionRow, buildRewardsEmbed, renderProgressBar } from './helpers.js';

export const missionsCommand = {
  data: new SlashCommandBuilder()
    .setName('missions')
    .setDescription('View Daily, Weekly, and Seasonal missions and your live progress')
    .addStringOption((opt) =>
      opt
        .setName('type')
        .setDescription('Filter by mission cadence')
        .addChoices(
          { name: 'Daily', value: 'daily' },
          { name: 'Weekly', value: 'weekly' },
          { name: 'Seasonal (Battle Pass XP)', value: 'seasonal' }
        )
    ),

  async execute(interaction, context) {
    const filterType = interaction.options.getString('type') || null;
    const missions = await listMemberMissions(context, {
      userId: interaction.user.id,
      type: filterType
    });

    const formatGroup = (list) =>
      list.length
        ? list
            .map((m) => {
              const bar = renderProgressBar(m.progress, m.target, 8);
              const statusTag = m.claimed ? 'Claimed' : m.completed ? 'READY TO CLAIM' : `${m.remaining} left`;
              const rewardText = m.seasonXpReward > 0
                ? `+${m.seasonXpReward} Season XP`
                : `+${m.tokenReward} ZT${m.xpReward ? ` · +${m.xpReward} XP` : ''}`;
              return `• **${m.title}** (\`${m.id}\`)\n  \`${bar}\` ${m.progress}/${m.target} · **${statusTag}** · ${rewardText} · Ends <t:${Math.floor(m.expiresAtMs / 1000)}:R>`;
            })
            .join('\n')
        : 'None available.';

    const dailyList = missions.filter((m) => m.type === 'daily');
    const weeklyList = missions.filter((m) => m.type === 'weekly');
    const seasonalList = missions.filter((m) => m.type === 'seasonal');

    const embed = buildRewardsEmbed(
      `${interaction.user.username} · Missions`,
      'Use `/claim` (or click below) once a mission reaches its target.'
    );
    if (!filterType || filterType === 'daily') {
      embed.addFields({ name: 'Daily Missions', value: formatGroup(dailyList).slice(0, 1024), inline: false });
    }
    if (!filterType || filterType === 'weekly') {
      embed.addFields({ name: 'Weekly Missions', value: formatGroup(weeklyList).slice(0, 1024), inline: false });
    }
    if (!filterType || filterType === 'seasonal') {
      embed.addFields({ name: 'Seasonal Challenges (Season XP)', value: formatGroup(seasonalList).slice(0, 1024), inline: false });
    }

    return interaction.reply({ embeds: [embed], components: [buildDailyActionRow(false)] });
  }
};
