import { ChannelType, SlashCommandBuilder } from 'discord.js';
import { applyChannelLock } from '../../services/moderationService.js';

export const unlockCommand = {
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Unlock a text channel for @everyone')
    .addChannelOption((opt) =>
      opt.setName('channel').setDescription('Channel to unlock (defaults to current)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300)),

  async execute(interaction, context) {
    return applyChannelLock(interaction, context, { locked: false });
  }
};
