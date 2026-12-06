import { SlashCommandBuilder } from 'discord.js';
import { getMemberMatches } from '../../services/matchService.js';
import { buildZenythEmbed, formatDiscordTimestamp } from './helpers.js';

export const matchHistoryCommand = {
  data: new SlashCommandBuilder()
    .setName('match-history')
    .setDescription('View recent 1v1 match history for a member')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect'))
    .addIntegerOption((opt) =>
      opt.setName('limit').setDescription('Number of matches (1-15)').setMinValue(1).setMaxValue(15)
    ),

  async execute(interaction, context) {
    const user = interaction.options.getUser('member') ?? interaction.user;
    const limit = interaction.options.getInteger('limit') ?? 10;

    const history = await getMemberMatches(context.store, user.id, limit);
    if (history.length === 0) {
      const embed = buildZenythEmbed(`${user.username} · Match History`)
        .setDescription('No recorded matches found.');
      return interaction.reply({ embeds: [embed] });
    }

    const lines = history.map((m) => {
      const opponentId = m.player1Id === user.id ? m.player2Id : m.player1Id;
      const delta = m.eloChanges?.[user.id] ?? 0;
      const deltaLabel = delta >= 0 ? `+${delta}` : String(delta);
      const outcomeLabel =
        m.outcome === 'draw'
          ? 'Draw'
          : m.winnerId === user.id
            ? 'Win'
            : 'Loss';
      const ts = formatDiscordTimestamp(m.createdAt, 'R');
      return `• **${outcomeLabel}** vs <@${opponentId}> · **${deltaLabel} ELO** · ${ts} (\`${m.id}\`)`;
    });

    const embed = buildZenythEmbed(`${user.username} · Recent Matches (${history.length})`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .setDescription(lines.join('\n'));

    return interaction.reply({ embeds: [embed] });
  }
};
