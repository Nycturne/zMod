import { SlashCommandBuilder } from 'discord.js';
import { computeDailyStatus } from '../../services/dailyRewardsService.js';
import { DAILY_REWARD_SCHEDULE, STREAK_MILESTONES } from '../../services/economyConstants.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { buildDailyActionRow, buildRewardsEmbed } from './helpers.js';

export const streakCommand = {
  data: new SlashCommandBuilder()
    .setName('streak')
    .setDescription('View daily login streak, cycle schedule, freezes, and milestone rewards'),

  async execute(interaction, context) {
    const snap = await context.store.members.doc(interaction.user.id).get();
    if (!snap.exists) {
      return replyEphemeral(interaction, 'Your Zenyth profile has not synced yet.');
    }

    const state = await context.configManager.getState();
    const tz = state.rewards?.timezone || 'Asia/Kolkata';
    const status = computeDailyStatus(snap.data(), Date.now(), tz);

    const cycleLines = DAILY_REWARD_SCHEDULE.map((d) => {
      const marker = d.day === status.nextCycleDay ? '▶' : '•';
      return `${marker} **Day ${d.day}**: ${d.xp} XP + ${d.tokens} ZT${d.weeklyBonus ? ' *(Weekly Apex Bonus)*' : ''}`;
    }).join('\n');

    const milestoneLines = STREAK_MILESTONES.map((m) => {
      const done = status.milestonesUnlocked.includes(m.id);
      return `${done ? '✅' : '⬜'} **${m.days} Days** — +${m.tokens} ZT & *${m.recognition}*`;
    }).join('\n');

    const embed = buildRewardsEmbed(
      `${interaction.user.username} · Login Streak`,
      `Reset schedule operates on **${tz}** (00:00). Next reset <t:${Math.floor(status.nextResetAtMs / 1000)}:R>.`
    ).addFields(
      { name: 'Current Streak', value: `${status.currentStreak} day(s)`, inline: true },
      { name: 'Longest Streak', value: `${status.longestStreak} day(s)`, inline: true },
      { name: 'Streak Freezes', value: String(status.streakFreezes), inline: true },
      { name: '7-Day Reward Cycle', value: cycleLines, inline: false },
      { name: 'Streak Milestones', value: milestoneLines, inline: false }
    );

    return interaction.reply({
      embeds: [embed],
      components: [buildDailyActionRow(status.alreadyClaimedToday)]
    });
  }
};
