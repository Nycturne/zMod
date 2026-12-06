import { MessageFlags, SlashCommandBuilder } from 'discord.js';

export const pingCommand = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check Zenyth bot latency and gateway status'),
  async execute(interaction, context) {
    const wsPing = context.client?.ws?.ping ?? -1;
    return interaction.reply({
      content: `Pong! WebSocket latency: **${wsPing}ms**.`,
      flags: MessageFlags.Ephemeral
    });
  }
};
