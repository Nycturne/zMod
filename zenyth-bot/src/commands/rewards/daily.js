import { SlashCommandBuilder } from 'discord.js';
import { claimDailyReward, computeDailyStatus } from '../../services/dailyRewardsService.js';
import { buildDailyActionRow, buildRewardsEmbed } from './helpers.js';

export const dailyCommand = {
  data: new SlashCommandBuilder()
    .setName('daily')
    .setDescription('Claim your daily Zenyth XP and Token login reward'),

  async execute(interaction, context) {
    await interaction.deferReply();
    const res = await claimDailyReward(context, {
      userId: interaction.user.id,
      guild: interaction.guild
    });

    if (!res.claimed) {
      const memberSnap = await context.store.members.doc(interaction.user.id).get();
      const status = memberSnap.exists ? computeDailyStatus(memberSnap.data()) : null;
      const embed = buildRewardsEmbed('Daily Login Reward · Status', res.message);
      if (status) {
        embed.addFields(
          { name: 'Current Streak', value: `${status.currentStreak} day(s)`, inline: true },
          { name: 'Longest Streak', value: `${status.longestStreak} day(s)`, inline: true },
          { name: 'Next Reset', value: `<t:${Math.floor(status.nextResetAtMs / 1000)}:F>`, inline: false },
          {
            name: 'Next Cycle Reward',
            value: `Day ${status.nextCycleDay}: **+${status.nextReward.xp} XP** · **+${status.nextReward.tokens} ZT**`,
            inline: false
          }
        );
      }
      return interaction.editReply({ embeds: [embed], components: [buildDailyActionRow(true)] });
    }

    const embed = buildRewardsEmbed(
      `Daily Reward Claimed · ${res.cycleLabel}`,
      res.usedFreeze
        ? 'Your Chrono Streak Freeze automatically protected your streak after 1 missed day.'
        : res.streakReset
          ? 'Your previous streak expired; a fresh streak has started at Day 1.'
          : 'Consecutive daily login streak advanced.'
    ).addFields(
      { name: 'XP Earned', value: `+${res.xpEarned} XP (Total: ${res.xpTotal})`, inline: true },
      { name: 'Tokens Earned', value: `+${res.tokensEarned} ZT (Balance: ${res.tokensBalance} ZT)`, inline: true },
      { name: 'Season XP', value: `+${res.seasonXpEarned || 0} Season XP`, inline: true },
      { name: 'Current Streak', value: `${res.streak} day(s)`, inline: true },
      { name: 'Longest Streak', value: `${res.longestStreak} day(s)`, inline: true },
      { name: 'Reset Timezone', value: `${res.timezone} · Next <t:${Math.floor(res.nextResetAtMs / 1000)}:R>`, inline: true }
    );

    if (res.newlyUnlockedMilestones?.length) {
      embed.addFields({
        name: 'Streak Milestone Unlocked!',
        value: res.newlyUnlockedMilestones.map((m) => `**${m.days} Days**: +${m.tokens} ZT & **${m.cosmeticValue}**`).join('\n'),
        inline: false
      });
    } else if (res.nextMilestone) {
      embed.addFields({
        name: 'Next Milestone',
        value: `${res.nextMilestone.days} days (${res.streak}/${res.nextMilestone.days}) -> +${res.nextMilestone.tokens} ZT (${res.nextMilestone.recognition})`,
        inline: false
      });
    }

    return interaction.editReply({ embeds: [embed], components: [buildDailyActionRow(true)] });
  }
};
