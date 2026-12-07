import { SlashCommandBuilder } from 'discord.js';
import { computeDailyStatus } from '../../services/dailyRewardsService.js';
import { getMemberWalletSummary } from '../../services/economyService.js';
import { listMemberAchievements, listMemberMissions } from '../../services/missionService.js';
import { getMemberBattlePassView } from '../../services/battlePassService.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { buildDailyActionRow, buildRewardsEmbed } from './helpers.js';

export const rewardsCommand = {
  data: new SlashCommandBuilder()
    .setName('rewards')
    .setDescription('View your complete Zenyth Rewards, Missions, Achievements, and Battle Pass overview'),

  async execute(interaction, context) {
    const userId = interaction.user.id;
    const memberSnap = await context.store.members.doc(userId).get();
    if (!memberSnap.exists) {
      return replyEphemeral(interaction, 'Your Zenyth profile has not synced yet.');
    }

    const [wallet, missions, achievements, bp] = await Promise.all([
      getMemberWalletSummary(context.store, userId, 3),
      listMemberMissions(context, { userId }),
      listMemberAchievements(context.store, userId),
      getMemberBattlePassView(context.store, userId, 'season_1')
    ]);

    const daily = computeDailyStatus(memberSnap.data());
    const claimableMissions = missions.filter((m) => m.completed && !m.claimed).length;
    const unlockedAch = achievements.filter((a) => a.unlocked).length;
    const claimableBp = bp.tiers.filter((t) => t.canClaimFree || t.canClaimPremium).length;

    const embed = buildRewardsEmbed(
      `${interaction.user.username} · Zenyth Rewards Hub`,
      'XP measures permanent rank progression. Zenyth Tokens (ZT) unlock cosmetics in `/shop`. Season XP levels `/battlepass`.'
    ).addFields(
      { name: 'Daily Login', value: daily.alreadyClaimedToday ? `Claimed (Next <t:${Math.floor(daily.nextResetAtMs / 1000)}:R>)` : `Ready! (+${daily.nextReward.xp} XP, +${daily.nextReward.tokens} ZT)`, inline: true },
      { name: 'Zenyth Tokens', value: `${wallet.tokens} ZT`, inline: true },
      { name: 'Streak', value: `${wallet.streak}d (Best ${wallet.longestStreak}d)`, inline: true },
      { name: 'Missions', value: `${claimableMissions} ready to claim / ${missions.length} active`, inline: true },
      { name: 'Battle Pass', value: `Level ${bp.level}/${bp.maxLevel} (${bp.seasonXp} SXP) · ${claimableBp} unclaimed`, inline: true },
      { name: 'Achievements', value: `${unlockedAch}/${achievements.length} unlocked`, inline: true }
    );

    return interaction.reply({
      embeds: [embed],
      components: [buildDailyActionRow(daily.alreadyClaimedToday)]
    });
  }
};
