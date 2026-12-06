import { ChannelType, SlashCommandBuilder } from 'discord.js';
import { applyChannelLock } from '../../services/moderationService.js';

export const lockCommand = {
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Lock a text channel so @everyone cannot send messages')
    .addChannelOption((opt) =>
      opt.setName('channel').setDescription('Channel to lock (defaults to current)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300)),

  async execute(interaction, context) {
    return applyChannelLock(interaction, context, { locked: true });
  }
};
