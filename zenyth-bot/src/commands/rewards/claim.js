import { SlashCommandBuilder } from 'discord.js';
import { claimAllCompletedMissions, claimMissionReward } from '../../services/missionService.js';
import { claimAllAvailableBattlePassRewards } from '../../services/battlePassService.js';
import { buildRewardsEmbed } from './helpers.js';

export const claimCommand = {
  data: new SlashCommandBuilder()
    .setName('claim')
    .setDescription('Claim completed missions or unlocked Battle Pass rewards')
    .addStringOption((opt) =>
      opt.setName('mission_id').setDescription('Specific mission ID to claim (leave empty to claim all ready rewards)')
    ),

  async execute(interaction, context) {
    await interaction.deferReply();
    const userId = interaction.user.id;
    const specificId = interaction.options.getString('mission_id')?.trim();

    if (specificId) {
      const res = await claimMissionReward(context, { userId, missionId: specificId });
      if (!res.claimed) {
        return interaction.editReply(res.message);
      }
      const embed = buildRewardsEmbed(
        `Mission Claimed · ${res.title}`,
        `Period: \`${res.periodKey}\``
      ).addFields(
        { name: 'Tokens Earned', value: `+${res.tokensEarned} ZT`, inline: true },
        { name: 'Permanent XP Earned', value: `+${res.xpEarned} XP`, inline: true },
        { name: 'Season XP Earned', value: `+${res.seasonXpEarned} SXP`, inline: true }
      );
      return interaction.editReply({ embeds: [embed] });
    }

    const [claimedMissions, claimedBp] = await Promise.all([
      claimAllCompletedMissions(context, { userId }),
      claimAllAvailableBattlePassRewards(context, { userId, seasonId: 'season_1' })
    ]);

    if (claimedMissions.length === 0 && claimedBp.length === 0) {
      return interaction.editReply('No completed missions or unlocked Battle Pass rewards are waiting to be claimed right now.');
    }

    const totalTokens =
      claimedMissions.reduce((acc, m) => acc + (m.tokensEarned || 0), 0) +
      claimedBp.reduce((acc, b) => acc + (b.tokensEarned || 0), 0);
    const totalXp = claimedMissions.reduce((acc, m) => acc + (m.xpEarned || 0), 0);
    const totalSxp = claimedMissions.reduce((acc, m) => acc + (m.seasonXpEarned || 0), 0);

    const embed = buildRewardsEmbed('All Available Rewards Claimed').addFields(
      { name: 'Total Zenyth Tokens', value: `+${totalTokens} ZT`, inline: true },
      { name: 'Total XP', value: `+${totalXp} XP`, inline: true },
      { name: 'Total Season XP', value: `+${totalSxp} SXP`, inline: true }
    );

    if (claimedMissions.length > 0) {
      embed.addFields({
        name: `Missions (${claimedMissions.length})`,
        value: claimedMissions.map((m) => `• **${m.title}**`).join('\n').slice(0, 1024),
        inline: false
      });
    }
    if (claimedBp.length > 0) {
      embed.addFields({
        name: `Battle Pass Tiers (${claimedBp.length})`,
        value: claimedBp.map((b) => `• Tier **${b.level}** (${b.track}): ${b.reward?.label}`).join('\n').slice(0, 1024),
        inline: false
      });
    }

    return interaction.editReply({ embeds: [embed] });
  }
};
