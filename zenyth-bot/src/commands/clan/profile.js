import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp, loadSyncedMember } from './helpers.js';

export const profileCommand = {
  data: new SlashCommandBuilder()
    .setName('profile')
    .setDescription('View a full Zenyth member profile')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const loaded = await loadSyncedMember(interaction, context);
    if (!loaded) return;

    const { user, memberData, tier, level, winRate, eloRankPos } = loaded;
    const wins = memberData.wins ?? 0;
    const losses = memberData.losses ?? 0;
    const draws = memberData.draws ?? 0;

    const embed = buildZenythEmbed(`${memberData.globalName || user.username} · Zenyth Profile`)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: 'Competitive Rank', value: tier.name, inline: true },
        { name: 'Leaderboard Position', value: eloRankPos ? `#${eloRankPos}` : 'Left Server', inline: true },
        { name: 'Status', value: memberData.isMember ? 'Active Member' : 'Former Member', inline: true },
        { name: 'ELO', value: String(memberData.elo ?? 1000), inline: true },
        { name: 'XP (Lvl ' + level + ')', value: String(memberData.xp ?? 0), inline: true },
        { name: 'Points', value: String(memberData.points ?? 0), inline: true },
        { name: 'Record', value: `${wins}W / ${losses}L / ${draws}D`, inline: true },
        { name: 'Win Rate', value: `${winRate}%`, inline: true },
        { name: 'Matches Played', value: String(memberData.matchesPlayed ?? 0), inline: true },
        { name: 'Joined Server', value: formatDiscordTimestamp(memberData.joinedAt, 'D'), inline: true }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
