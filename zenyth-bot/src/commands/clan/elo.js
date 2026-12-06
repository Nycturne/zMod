import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, loadSyncedMember } from './helpers.js';

export const eloCommand = {
  data: new SlashCommandBuilder()
    .setName('elo')
    .setDescription('Check a member ELO rating and competitive position')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const loaded = await loadSyncedMember(interaction, context);
    if (!loaded) return;

    const { user, memberData, tier, winRate, eloRankPos } = loaded;
    const embed = buildZenythEmbed(`${user.username} · ELO Rating`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'ELO', value: String(memberData.elo ?? 1000), inline: true },
        { name: 'Rank Tier', value: tier.name, inline: true },
        { name: 'Position', value: eloRankPos ? `#${eloRankPos}` : 'Inactive', inline: true },
        { name: 'Matches', value: String(memberData.matchesPlayed ?? 0), inline: true },
        { name: 'Win Rate', value: `${winRate}%`, inline: true }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
