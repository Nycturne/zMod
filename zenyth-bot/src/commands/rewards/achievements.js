import { SlashCommandBuilder } from 'discord.js';
import { evaluateMemberAchievements, listMemberAchievements } from '../../services/missionService.js';
import { buildRewardsEmbed } from './helpers.js';

export const achievementsCommand = {
  data: new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('View your Zenyth achievements and unlock status')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const target = interaction.options.getUser('member') ?? interaction.user;
    if (target.id === interaction.user.id) {
      await evaluateMemberAchievements(context, { userId: target.id }).catch(() => {});
    }
    const list = await listMemberAchievements(context.store, target.id);
    const unlockedCount = list.filter((a) => a.unlocked).length;

    const lines = list
      .map((a) => {
        const icon = a.unlocked ? '✅' : '⬜';
        const cosmetic = a.cosmeticValue ? ` + *${a.cosmeticValue}*` : '';
        return `${icon} **${a.name}** (${a.tokenReward} ZT${cosmetic})\n  ${a.description}`;
      })
      .join('\n');

    const embed = buildRewardsEmbed(
      `${target.username} · Achievements (${unlockedCount}/${list.length})`,
      lines.slice(0, 4000)
    );
    return interaction.reply({ embeds: [embed] });
  }
};
