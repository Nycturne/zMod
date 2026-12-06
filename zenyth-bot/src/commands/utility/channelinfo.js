import { ChannelType, SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp } from '../clan/helpers.js';

export const channelinfoCommand = {
  data: new SlashCommandBuilder()
    .setName('channelinfo')
    .setDescription('Display details about a Discord channel')
    .addChannelOption((opt) => opt.setName('channel').setDescription('Channel to inspect (defaults to current)')),

  async execute(interaction) {
    const ch = interaction.options.getChannel('channel') ?? interaction.channel;
    const typeName = ChannelType[ch.type] ?? String(ch.type);

    const embed = buildZenythEmbed(`Channel Info · #${ch.name ?? ch.id}`).addFields(
      { name: 'Channel ID', value: `\`${ch.id}\``, inline: true },
      { name: 'Type', value: typeName, inline: true },
      { name: 'Category', value: ch.parent ? ch.parent.name : 'None', inline: true },
      { name: 'Slowmode', value: `${ch.rateLimitPerUser ?? 0}s`, inline: true },
      { name: 'NSFW', value: ch.nsfw ? 'Yes' : 'No', inline: true },
      { name: 'Created', value: formatDiscordTimestamp(ch.createdAt, 'D'), inline: true },
      { name: 'Topic', value: ch.topic ? ch.topic.slice(0, 500) : 'None' }
    );

    return interaction.reply({ embeds: [embed] });
  }
};
