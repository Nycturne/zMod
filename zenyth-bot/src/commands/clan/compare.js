import { SlashCommandBuilder } from 'discord.js';
import { computeLevelFromXp, resolveRankTier } from '../../database/schema.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { computeWinRate } from '../../services/eloService.js';
import { buildZenythEmbed } from './helpers.js';

export const compareCommand = {
  data: new SlashCommandBuilder()
    .setName('compare')
    .setDescription('Compare two Zenyth members side by side')
    .addUserOption((opt) => opt.setName('member1').setDescription('First member').setRequired(true))
    .addUserOption((opt) => opt.setName('member2').setDescription('Second member').setRequired(true)),

  async execute(interaction, context) {
    const u1 = interaction.options.getUser('member1', true);
    const u2 = interaction.options.getUser('member2', true);
    if (u1.id === u2.id) {
      return replyEphemeral(interaction, 'Select two different members to compare.');
    }

    const [s1, s2, guildState] = await Promise.all([
      context.store.members.doc(u1.id).get(),
      context.store.members.doc(u2.id).get(),
      context.configManager.getState()
    ]);

    if (!s1.exists || !s2.exists) {
      return replyEphemeral(interaction, 'Both members must have synced Zenyth profiles to compare.');
    }

    const d1 = s1.data();
    const d2 = s2.data();
    const t1 = resolveRankTier(guildState.rankTiers, d1.elo ?? 1000, d1.xp ?? 0);
    const t2 = resolveRankTier(guildState.rankTiers, d2.elo ?? 1000, d2.xp ?? 0);
    const l1 = computeLevelFromXp(d1.xp ?? 0, guildState.xp.levelXpBase);
    const l2 = computeLevelFromXp(d2.xp ?? 0, guildState.xp.levelXpBase);
    const wr1 = computeWinRate(d1.wins, d1.losses, d1.draws);
    const wr2 = computeWinRate(d2.wins, d2.losses, d2.draws);

    const embed = buildZenythEmbed(`Comparison · ${u1.username} vs ${u2.username}`).addFields(
      {
        name: u1.username,
        value: [
          `Rank: **${t1.name}**`,
          `ELO: **${d1.elo ?? 1000}**`,
          `XP: **${d1.xp ?? 0}** (Lvl ${l1})`,
          `Points: **${d1.points ?? 0}**`,
          `Record: **${d1.wins ?? 0}W / ${d1.losses ?? 0}L / ${d1.draws ?? 0}D**`,
          `Win Rate: **${wr1}%**`
        ].join('\n'),
        inline: true
      },
      {
        name: u2.username,
        value: [
          `Rank: **${t2.name}**`,
          `ELO: **${d2.elo ?? 1000}**`,
          `XP: **${d2.xp ?? 0}** (Lvl ${l2})`,
          `Points: **${d2.points ?? 0}**`,
          `Record: **${d2.wins ?? 0}W / ${d2.losses ?? 0}L / ${d2.draws ?? 0}D**`,
          `Win Rate: **${wr2}%**`
        ].join('\n'),
        inline: true
      },
      {
        name: 'Difference (1st - 2nd)',
        value: [
          `ELO: **${(d1.elo ?? 1000) - (d2.elo ?? 1000)}**`,
          `XP: **${(d1.xp ?? 0) - (d2.xp ?? 0)}**`,
          `Points: **${(d1.points ?? 0) - (d2.points ?? 0)}**`
        ].join(' · ')
      }
    );

    return interaction.reply({ embeds: [embed] });
  }
};
