import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp } from '../clan/helpers.js';

export const userinfoCommand = {
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Display Discord user and server member details')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction) {
    const user = interaction.options.getUser('member') ?? interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    const roleMentions = member
      ? [...member.roles.cache.values()]
          .filter((r) => r.id !== interaction.guild.id)
          .sort((a, b) => b.position - a.position)
          .slice(0, 15)
          .map((r) => `<@&${r.id}>`)
          .join(' ') || 'None'
      : 'Not in server';

    const embed = buildZenythEmbed(`${user.username} · User Info`)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: 'User ID', value: `\`${user.id}\``, inline: true },
        { name: 'Display Name', value: member?.displayName ?? user.globalName ?? user.username, inline: true },
        { name: 'Bot Account', value: user.bot ? 'Yes' : 'No', inline: true },
        { name: 'Account Created', value: formatDiscordTimestamp(user.createdAt, 'D'), inline: true },
        { name: 'Joined Server', value: member?.joinedAt ? formatDiscordTimestamp(member.joinedAt, 'D') : 'Not in server', inline: true },
        { name: 'Roles', value: roleMentions }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
