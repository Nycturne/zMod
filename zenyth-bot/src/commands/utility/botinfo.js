import { MessageFlags, SlashCommandBuilder, version as djsVersion } from 'discord.js';
import { buildZenythEmbed } from '../clan/helpers.js';

export const botinfoCommand = {
  data: new SlashCommandBuilder()
    .setName('botinfo')
    .setDescription('Display Zenyth bot runtime and Discord status'),

  async execute(interaction, context) {
    const client = context.client;
    const uptimeSec = Math.floor((client.uptime ?? 0) / 1000);
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    const embed = buildZenythEmbed('ZENYTH · Bot Information')
      .setThumbnail(client.user.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Bot User', value: `${client.user.tag} (\`${client.user.id}\`)`, inline: true },
        { name: 'WS Latency', value: `${client.ws.ping}ms`, inline: true },
        { name: 'Uptime', value: `${uptimeSec}s`, inline: true },
        { name: 'Node.js', value: process.version, inline: true },
        { name: 'discord.js', value: `v${djsVersion}`, inline: true },
        { name: 'Memory (RSS)', value: `${memMb} MB`, inline: true },
        { name: 'Commands Loaded', value: String(context.commands.size), inline: true }
      );

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
