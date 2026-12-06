import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed } from './helpers.js';

export const rankListCommand = {
  data: new SlashCommandBuilder()
    .setName('rank-list')
    .setDescription('Display all configured Zenyth rank tiers and requirements'),

  async execute(interaction, context) {
    const { rankTiers } = await context.configManager.getState(true);
    const sorted = [...rankTiers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const lines = sorted.map((tier, idx) => {
      const roleLabel = tier.roleId ? `<@&${tier.roleId}>` : 'No Discord role linked';
      return `${idx + 1}. **${tier.name}** (\`${tier.id}\`) — Min ELO: **${tier.minElo}** · Min XP: **${tier.minXp}** · ${roleLabel}`;
    });

    const embed = buildZenythEmbed('Zenyth Rank Tiers')
      .setDescription(lines.join('\n') || 'No rank tiers configured in Firestore.')
      .setFooter({ text: 'A member qualifies only when BOTH minimum ELO and minimum XP are met.' });

    return interaction.reply({ embeds: [embed] });
  }
};
