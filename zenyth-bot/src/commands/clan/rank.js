import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, loadSyncedMember } from './helpers.js';

export const rankCommand = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('View competitive rank, ELO, XP, and next tier thresholds')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const loaded = await loadSyncedMember(interaction, context);
    if (!loaded) return;

    const { user, memberData, tier, level, eloRankPos, guildState } = loaded;
    const sortedTiers = [...guildState.rankTiers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const currentIdx = sortedTiers.findIndex((t) => t.id === tier.id);
    const nextTier = currentIdx >= 0 && currentIdx + 1 < sortedTiers.length ? sortedTiers[currentIdx + 1] : null;

    const discordRankName = memberData.competitiveRank?.source === 'discord_role' || memberData.competitiveRank?.source === 'owner_dashboard'
      ? memberData.competitiveRank.name
      : 'None assigned';

    const embed = buildZenythEmbed(`${user.username} · ${memberData.clanRankName || tier.name}`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Assigned Rank', value: discordRankName, inline: true },
        { name: 'Calculated Tier', value: tier.name, inline: true },
        { name: 'Leaderboard Rank', value: eloRankPos ? `#${eloRankPos}` : 'Inactive', inline: true },
        { name: 'Level', value: String(level), inline: true },
        { name: 'ELO', value: String(memberData.elo ?? 1000), inline: true },
        { name: 'XP', value: String(memberData.xp ?? 0), inline: true },
        { name: 'Points', value: String(memberData.points ?? 0), inline: true }
      );

    if (nextTier) {
      const eloNeed = Math.max(0, nextTier.minElo - (memberData.elo ?? 1000));
      const xpNeed = Math.max(0, nextTier.minXp - (memberData.xp ?? 0));
      embed.addFields({
        name: `Next Tier: ${nextTier.name}`,
        value: `Requires **${nextTier.minElo} ELO** (${eloNeed} needed) and **${nextTier.minXp} XP** (${xpNeed} needed).`
      });
    } else {
      embed.addFields({ name: 'Tier Progress', value: 'Highest configured tier reached.' });
    }

    return interaction.reply({ embeds: [embed] });
  }
};
