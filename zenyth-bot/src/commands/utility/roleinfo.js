import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed, formatDiscordTimestamp } from '../clan/helpers.js';

export const roleinfoCommand = {
  data: new SlashCommandBuilder()
    .setName('roleinfo')
    .setDescription('Display details about a Discord role')
    .addRoleOption((opt) => opt.setName('role').setDescription('Role to inspect').setRequired(true)),

  async execute(interaction) {
    const role = interaction.options.getRole('role', true);
    const keyPerms = role.permissions.toArray().slice(0, 12).join(', ') || 'None';

    const embed = buildZenythEmbed(`Role Info · ${role.name}`)
      .setColor(role.color || 0xd4d4d4)
      .addFields(
        { name: 'Role ID', value: `\`${role.id}\``, inline: true },
        { name: 'Hex Color', value: role.hexColor, inline: true },
        { name: 'Members', value: String(role.members?.size ?? 0), inline: true },
        { name: 'Position', value: String(role.position), inline: true },
        { name: 'Hoisted', value: role.hoist ? 'Yes' : 'No', inline: true },
        { name: 'Mentionable', value: role.mentionable ? 'Yes' : 'No', inline: true },
        { name: 'Created', value: formatDiscordTimestamp(role.createdAt, 'D'), inline: true },
        { name: 'Permissions', value: keyPerms }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
