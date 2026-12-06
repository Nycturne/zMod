import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp } from './helpers.js';

export const clanInfoCommand = {
  data: new SlashCommandBuilder()
    .setName('clan-info')
    .setDescription('View live Zenyth clan overview and database statistics'),

  async execute(interaction, context) {
    const guild = interaction.guild;
    const [activeMembersSnap, matchesSnap, topEloSnap, guildState] = await Promise.all([
      context.store.members.where('isMember', '==', true).count().get(),
      context.store.matches.count().get(),
      context.store.members.where('isMember', '==', true).orderBy('elo', 'desc').limit(1).get(),
      context.configManager.getState()
    ]);

    const topMember = topEloSnap.empty ? null : topEloSnap.docs[0];
    const embed = buildZenythEmbed(`${guild.name} · Clan Overview`)
      .setThumbnail(guild.iconURL({ size: 256 }))
      .addFields(
        { name: 'Discord Members', value: String(guild.memberCount), inline: true },
        { name: 'Synced Active Roster', value: String(activeMembersSnap.data().count), inline: true },
        { name: 'Recorded Matches', value: String(matchesSnap.data().count), inline: true },
        { name: 'Configured Rank Tiers', value: String(guildState.rankTiers.length), inline: true },
        {
          name: 'Top Rated Member',
          value: topMember ? `<@${topMember.id}> (${topMember.get('elo') ?? 1000} ELO)` : 'None yet',
          inline: true
        },
        { name: 'Server Created', value: formatDiscordTimestamp(guild.createdAt, 'D'), inline: true }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
