import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed } from '../clan/helpers.js';

export const avatarCommand = {
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription('Display a member Discord avatar')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction) {
    const user = interaction.options.getUser('member') ?? interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    const globalUrl = user.displayAvatarURL({ size: 1024 });
    const guildUrl = member?.avatar ? member.displayAvatarURL({ size: 1024 }) : null;

    const embed = buildZenythEmbed(`${user.username} · Avatar`)
      .setImage(guildUrl ?? globalUrl)
      .setDescription(`[Global Avatar](${globalUrl})${guildUrl ? ` · [Server Avatar](${guildUrl})` : ''}`);

    return interaction.reply({ embeds: [embed] });
  }
};
