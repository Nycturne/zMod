import { SlashCommandBuilder } from 'discord.js';
import { purchaseTokenShopItem } from '../../services/shopService.js';
import { buildRewardsEmbed } from './helpers.js';

export const buyCommand = {
  data: new SlashCommandBuilder()
    .setName('buy')
    .setDescription('Purchase an item from the Earnable Token Shop using Zenyth Tokens')
    .addStringOption((opt) =>
      opt
        .setName('item')
        .setDescription('Item ID from /shop (e.g. item_title_nightblade)')
        .setRequired(true)
    ),

  async execute(interaction, context) {
    await interaction.deferReply();
    const itemId = interaction.options.getString('item', true).trim();
    const res = await purchaseTokenShopItem(context, {
      userId: interaction.user.id,
      itemId,
      guild: interaction.guild
    });

    if (!res.purchased) {
      return interaction.editReply(res.message);
    }

    const embed = buildRewardsEmbed(
      `Purchase Confirmed · ${res.item.name}`,
      'Added to your Zenyth inventory. Use `/inventory` to equip titles, badges, frames, or accents.'
    ).addFields(
      { name: 'Tokens Spent', value: `${res.tokensSpent} ZT`, inline: true },
      { name: 'Remaining Balance', value: `${res.tokensBalance} ZT`, inline: true },
      { name: 'Receipt ID', value: `\`${res.purchaseId}\``, inline: true }
    );

    if (res.expiresAt) {
      embed.addFields({ name: 'Expires', value: `<t:${Math.floor(res.expiresAt / 1000)}:F>`, inline: false });
    }

    return interaction.editReply({ embeds: [embed] });
  }
};
