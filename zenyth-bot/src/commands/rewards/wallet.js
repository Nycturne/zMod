import { SlashCommandBuilder } from 'discord.js';
import { getMemberWalletSummary } from '../../services/economyService.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { buildRewardsEmbed, formatDiscordTimestamp } from './helpers.js';

export const walletCommand = {
  data: new SlashCommandBuilder()
    .setName('wallet')
    .setDescription('View Zenyth Tokens, XP, Battle Pass Season XP, and recent transactions')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const target = interaction.options.getUser('member') ?? interaction.user;
    const summary = await getMemberWalletSummary(context.store, target.id, 8);
    if (!summary) {
      return replyEphemeral(interaction, `No Zenyth profile exists yet for **${target.username}**.`);
    }

    const txLines = summary.recentTransactions.length
      ? summary.recentTransactions
          .map((t) => `• \`${t.type.toUpperCase()}\` **${t.amount} ${t.currency}** — ${t.note || t.source} (${formatDiscordTimestamp(t.createdAt, 'R')})`)
          .join('\n')
      : 'No reward transactions recorded yet.';

    const embed = buildRewardsEmbed(`${target.username} · Zenyth Wallet`)
      .setThumbnail(target.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: 'Zenyth Tokens (ZT)', value: `${summary.tokens} ZT`, inline: true },
        { name: 'Permanent XP', value: `${summary.xp} XP`, inline: true },
        { name: 'Battle Pass Season XP', value: `${summary.seasonXp} SXP`, inline: true },
        { name: 'Lifetime Tokens Earned', value: `${summary.lifetimeTokensEarned} ZT`, inline: true },
        { name: 'Lifetime Tokens Spent', value: `${summary.lifetimeTokensSpent} ZT`, inline: true },
        { name: 'Streak Freezes Held', value: String(summary.streakFreezes), inline: true },
        { name: 'Recent Ledger History', value: txLines.slice(0, 1024), inline: false }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
