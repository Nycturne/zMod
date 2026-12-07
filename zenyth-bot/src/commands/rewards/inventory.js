import { SlashCommandBuilder } from 'discord.js';
import { listMemberInventory, toggleEquipInventoryItem } from '../../services/shopService.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import { buildRewardsEmbed, formatDiscordTimestamp } from './helpers.js';

export const inventoryCommand = {
  data: new SlashCommandBuilder()
    .setName('inventory')
    .setDescription('View your owned cosmetics & items, or equip/unequip one')
    .addStringOption((opt) =>
      opt
        .setName('equip')
        .setDescription('Item ID to equip or unequip')
    )
    .addBooleanOption((opt) =>
      opt
        .setName('active')
        .setDescription('Set true to equip or false to unequip (default true)')
    ),

  async execute(interaction, context) {
    const equipId = interaction.options.getString('equip')?.trim();
    const equipActive = interaction.options.getBoolean('active') ?? true;

    if (equipId) {
      try {
        const res = await toggleEquipInventoryItem(context.store, {
          userId: interaction.user.id,
          itemId: equipId,
          equip: equipActive
        });
        return interaction.reply({
          content: `${res.equipped ? 'Equipped' : 'Unequipped'} cosmetic item \`${res.itemId}\`.`
        });
      } catch (err) {
        return replyEphemeral(interaction, err.message);
      }
    }

    const items = await listMemberInventory(context.store, interaction.user.id, false);
    const lines = items.length
      ? items
          .map((i) => {
            const status = i.equipped ? ' [Equipped]' : '';
            const qty = i.quantity > 1 ? ` x${i.quantity}` : '';
            const exp = i.expiresAt ? ` · Expires ${formatDiscordTimestamp(i.expiresAt, 'R')}` : ' · Permanent';
            return `• **${i.itemName}**${qty}${status} (\`${i.itemId}\`, *${i.category}*${exp})`;
          })
          .join('\n')
      : 'Your inventory is empty. Earn Zenyth Tokens with `/daily` and visit `/shop`.';

    const embed = buildRewardsEmbed(`${interaction.user.username} · Inventory`, lines.slice(0, 4000));
    return interaction.reply({ embeds: [embed] });
  }
};
