import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp } from '../clan/helpers.js';

export const serverinfoCommand = {
  data: new SlashCommandBuilder()
    .setName('serverinfo')
    .setDescription('Display live Discord server details'),

  async execute(interaction, context) {
    const guild = interaction.guild;
    const syncedSnap = await context.store.members.where('isMember', '==', true).count().get();

    const embed = buildZenythEmbed(`${guild.name} · Server Info`)
      .setThumbnail(guild.iconURL({ size: 256 }))
      .addFields(
        { name: 'Server ID', value: `\`${guild.id}\``, inline: true },
        { name: 'Owner', value: `<@${guild.ownerId}>`, inline: true },
        { name: 'Members', value: String(guild.memberCount), inline: true },
        { name: 'Synced Clan Members', value: String(syncedSnap.data().count), inline: true },
        { name: 'Roles', value: String(guild.roles.cache.size), inline: true },
        { name: 'Channels', value: String(guild.channels.cache.size), inline: true },
        { name: 'Boost Tier', value: `Level ${guild.premiumTier} (${guild.premiumSubscriptionCount ?? 0} boosts)`, inline: true },
        { name: 'Created', value: formatDiscordTimestamp(guild.createdAt, 'D'), inline: true }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
