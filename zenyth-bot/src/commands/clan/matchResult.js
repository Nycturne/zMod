import { SlashCommandBuilder } from 'discord.js';
import { isLeaderMember, replyEphemeral } from '../../middleware/permissions.js';
import { record1v1Match } from '../../services/matchService.js';
import { buildZenythEmbed } from './helpers.js';

export const matchResultCommand = {
  data: new SlashCommandBuilder()
    .setName('match-result')
    .setDescription('Record a 1v1 clan match result (leaders/admins only)')
    .addUserOption((opt) =>
      opt.setName('player1').setDescription('Winning player (or Player 1 for a draw)').setRequired(true)
    )
    .addUserOption((opt) =>
      opt.setName('player2').setDescription('Losing player (or Player 2 for a draw)').setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('outcome')
        .setDescription('Match outcome (defaults to Player 1 win)')
        .addChoices(
          { name: 'Player 1 Win', value: 'win' },
          { name: 'Draw', value: 'draw' }
        )
    )
    .addIntegerOption((opt) =>
      opt.setName('points').setDescription('Points reward override (0-1000)').setMinValue(0).setMaxValue(1000)
    )
    .addStringOption((opt) =>
      opt.setName('match_ref').setDescription('Optional unique match reference ID to prevent duplicate submissions')
    )
    .addStringOption((opt) =>
      opt.setName('note').setDescription('Optional match note').setMaxLength(200)
    ),

  async execute(interaction, context) {
    const { general } = await context.configManager.getState();
    if (!isLeaderMember(interaction.member, general)) {
      return replyEphemeral(interaction, 'Only clan leaders or administrators can record match results.');
    }

    const player1 = interaction.options.getUser('player1', true);
    const player2 = interaction.options.getUser('player2', true);
    const outcome = interaction.options.getString('outcome') ?? 'win';
    const pointsOverride = interaction.options.getInteger('points');
    const matchRefKey = interaction.options.getString('match_ref');
    const note = interaction.options.getString('note') ?? '';

    if (player1.bot || player2.bot) {
      return replyEphemeral(interaction, 'Bots cannot participate in clan matches.');
    }

    await interaction.deferReply();

    const result = await record1v1Match(context, {
      guild: interaction.guild,
      player1Id: player1.id,
      player2Id: player2.id,
      outcome,
      pointsOverride,
      matchRefKey,
      note,
      recordedBy: interaction.user.id
    });

    const d1 = result.eloResult.player1Delta >= 0 ? `+${result.eloResult.player1Delta}` : String(result.eloResult.player1Delta);
    const d2 = result.eloResult.player2Delta >= 0 ? `+${result.eloResult.player2Delta}` : String(result.eloResult.player2Delta);

    const embed = buildZenythEmbed(outcome === 'win' ? '1v1 Match Recorded' : '1v1 Draw Recorded')
      .setDescription(
        outcome === 'win'
          ? `${player1} defeated ${player2}.`
          : `${player1} and ${player2} ended in a draw.`
      )
      .addFields(
        {
          name: player1.username,
          value: `ELO: **${result.eloResult.player1After}** (${d1})\nPoints: **+${result.p1Points}**\nTier: **${result.p1Tier.name}**`,
          inline: true
        },
        {
          name: player2.username,
          value: `ELO: **${result.eloResult.player2After}** (${d2})\nPoints: **+${result.p2Points}**\nTier: **${result.p2Tier.name}**`,
          inline: true
        },
        { name: 'Match ID', value: `\`${result.match.matchId}\`` }
      );

    if (note) {
      embed.addFields({ name: 'Note', value: note });
    }

    return interaction.editReply({ embeds: [embed] });
  }
};
