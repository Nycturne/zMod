import { SlashCommandBuilder } from 'discord.js';
import { getMemberBattlePassView } from '../../services/battlePassService.js';
import { buildDailyActionRow, buildRewardsEmbed, formatDiscordTimestamp, renderProgressBar } from './helpers.js';

export const battlepassCommand = {
  data: new SlashCommandBuilder()
    .setName('battlepass')
    .setDescription('View your Seasonal Battle Pass level, Season XP, and Free/Premium tracks')
    .addIntegerOption((opt) =>
      opt.setName('page').setDescription('Tier page (1-3, 10 levels per page)').setMinValue(1).setMaxValue(3)
    ),

  async execute(interaction, context) {
    const page = interaction.options.getInteger('page') ?? 1;
    const view = await getMemberBattlePassView(context.store, interaction.user.id, 'season_1');
    const start = (page - 1) * 10 + 1;
    const end = page * 10;
    const slice = view.tiers.filter((t) => t.level >= start && t.level <= end);

    const trackLines = slice
      .map((t) => {
        const lock = t.unlocked ? (t.freeClaimed ? '✅' : '🎁') : '🔒';
        const premLock = !view.hasPremium ? '🔒' : t.unlocked ? (t.premiumClaimed ? '✅' : '🎁') : '⏳';
        return `${lock} **Lvl ${t.level}** · Free: *${t.freeReward?.label || '—'}* | ${premLock} Prem: *${t.premiumReward?.label || '—'}*`;
      })
      .join('\n');

    const bar = renderProgressBar(view.currentLevelProgressXp, view.xpPerLevel, 12);
    const embed = buildRewardsEmbed(
      `${view.season.name} · Page ${page}/3`,
      `${view.season.description}\nEnds ${formatDiscordTimestamp(view.season.endsAt, 'R')}`
    ).addFields(
      { name: 'Current Tier', value: `Level **${view.level}/${view.maxLevel}**`, inline: true },
      { name: 'Season XP', value: `${view.seasonXp} SXP`, inline: true },
      { name: 'Premium Track', value: view.hasPremium ? 'Unlocked' : 'Locked (Compliance Gate)', inline: true },
      { name: 'Level Progress', value: `\`${bar}\` ${view.currentLevelProgressXp}/${view.xpPerLevel} SXP`, inline: false },
      { name: `Tiers ${start}–${end}`, value: trackLines.slice(0, 1024), inline: false }
    );

    return interaction.reply({ embeds: [embed], components: [buildDailyActionRow(false)] });
  }
};
