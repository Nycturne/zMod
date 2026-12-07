import { SlashCommandBuilder } from 'discord.js';
import { buildRewardsEmbed } from './helpers.js';

export const tokenLeaderboardCommand = {
  data: new SlashCommandBuilder()
    .setName('token-leaderboard')
    .setDescription('View the top Zenyth members ranked by Zenyth Tokens or Login Streak')
    .addStringOption((opt) =>
      opt
        .setName('by')
        .setDescription('Ranking field')
        .addChoices(
          { name: 'Zenyth Tokens', value: 'tokens' },
          { name: 'Daily Streak', value: 'streak' },
          { name: 'Battle Pass Season XP', value: 'seasonXp' }
        )
    ),

  async execute(interaction, context) {
    const field = interaction.options.getString('by') || 'tokens';
    const snap = await context.store.members
      .where('isMember', '==', true)
      .orderBy(field, 'desc')
      .limit(15)
      .get();

    const unit = field === 'streak' ? 'day(s)' : field === 'seasonXp' ? 'SXP' : 'ZT';
    const label = field === 'streak' ? 'Daily Streak' : field === 'seasonXp' ? 'Season XP' : 'Zenyth Tokens';

    const lines = snap.docs.length
      ? snap.docs
          .map((doc, idx) => {
            const d = doc.data();
            const val = Number(d[field]) || 0;
            const name = d.globalName || d.username || doc.id;
            return `**#${idx + 1}** · ${name} — **${val} ${unit}**`;
          })
          .join('\n')
      : 'No active synced members ranked yet.';

    const embed = buildRewardsEmbed(`Zenyth ${label} Leaderboard`, lines.slice(0, 4000));
    return interaction.reply({ embeds: [embed] });
  }
};
