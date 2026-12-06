import { SlashCommandBuilder } from 'discord.js';
import { computeWinRate } from '../../services/eloService.js';
import { getLeaderboardPage } from '../../services/matchService.js';
import { buildZenythEmbed } from './helpers.js';

export const topWinsCommand = {
  data: new SlashCommandBuilder()
    .setName('top-wins')
    .setDescription('Show Zenyth members ranked by total match wins')
    .addIntegerOption((opt) =>
      opt.setName('page').setDescription('Page number').setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction, context) {
    const page = interaction.options.getInteger('page') ?? 1;
    const result = await getLeaderboardPage(context.store, { by: 'wins', page, pageSize: 10 });

    const lines = result.items.map((item) => {
      const wr = computeWinRate(item.wins, item.losses, item.draws);
      return `${item.position}. <@${item.discordId}> — **${item.wins ?? 0}W** / ${item.losses ?? 0}L (${wr}% WR · ${item.elo ?? 1000} ELO)`;
    });

    const embed = buildZenythEmbed(`Zenyth Top Wins (Page ${result.page}/${result.totalPages})`)
      .setDescription(lines.join('\n') || 'No members found on this page.')
      .setFooter({ text: `Total active synced members: ${result.total}` });

    return interaction.reply({ embeds: [embed] });
  }
};
