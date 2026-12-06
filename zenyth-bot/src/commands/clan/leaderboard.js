import { SlashCommandBuilder } from 'discord.js';
import { getLeaderboardPage } from '../../services/matchService.js';
import { buildZenythEmbed } from './helpers.js';

export const leaderboardCommand = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Show the live Zenyth clan leaderboard')
    .addStringOption((opt) =>
      opt
        .setName('by')
        .setDescription('Ranking metric')
        .addChoices(
          { name: 'ELO', value: 'elo' },
          { name: 'XP', value: 'xp' },
          { name: 'Points', value: 'points' },
          { name: 'Wins', value: 'wins' },
          { name: 'Activity XP', value: 'activity' }
        )
    )
    .addIntegerOption((opt) =>
      opt.setName('page').setDescription('Page number').setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction, context) {
    const by = interaction.options.getString('by') ?? 'elo';
    const page = interaction.options.getInteger('page') ?? 1;

    if (by === 'activity') {
      const pageSize = 10;
      const offset = (page - 1) * pageSize;
      const [countSnap, snap] = await Promise.all([
        context.store.activity.where('isMember', '==', true).count().get(),
        context.store.activity
          .where('isMember', '==', true)
          .orderBy('totalXp', 'desc')
          .offset(offset)
          .limit(pageSize)
          .get()
      ]);
      const total = countSnap.data().count;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const lines = snap.docs.map(
        (doc, idx) =>
          `${offset + idx + 1}. <@${doc.id}> — **${doc.get('totalXp') ?? 0} XP** (Lvl ${doc.get('level') ?? 0} · ${doc.get('messageCount') ?? 0} msgs)`
      );
      const embed = buildZenythEmbed(`Zenyth Activity Leaderboard (Page ${page}/${totalPages})`)
        .setDescription(lines.join('\n') || 'No synced activity records on this page.');
      return interaction.reply({ embeds: [embed] });
    }

    const result = await getLeaderboardPage(context.store, { by, page, pageSize: 10 });
    const lines = result.items.map(
      (item) =>
        `${item.position}. <@${item.discordId}> — **${item[result.by] ?? 0}** ${result.by.toUpperCase()} (${item.clanRankName || 'Unranked'})`
    );

    const embed = buildZenythEmbed(
      `Zenyth ${result.by.toUpperCase()} Leaderboard (Page ${result.page}/${result.totalPages})`
    )
      .setDescription(lines.join('\n') || 'No synced members on this page.')
      .setFooter({ text: `Total active synced members: ${result.total}` });

    return interaction.reply({ embeds: [embed] });
  }
};
