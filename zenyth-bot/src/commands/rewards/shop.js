import { SlashCommandBuilder } from 'discord.js';
import { listShopItems } from '../../services/shopService.js';
import { getPremiumPaymentComplianceState } from '../../services/paymentComplianceService.js';
import { buildRewardsEmbed } from './helpers.js';

export const shopCommand = {
  data: new SlashCommandBuilder()
    .setName('shop')
    .setDescription('Browse the Earnable Token Shop and Premium Cosmetic catalog')
    .addStringOption((opt) =>
      opt
        .setName('store')
        .setDescription('Store section to view')
        .addChoices(
          { name: 'Earnable Token Shop', value: 'token' },
          { name: 'Premium Cosmetic Shop', value: 'premium' }
        )
    ),

  async execute(interaction, context) {
    const storeFilter = interaction.options.getString('store') || 'token';
    const [items, memberSnap, state] = await Promise.all([
      listShopItems(context.store, { storeType: storeFilter, activeOnly: true }),
      context.store.members.doc(interaction.user.id).get(),
      context.configManager.getState()
    ]);

    const tokens = memberSnap.exists ? Number(memberSnap.get('tokens')) || 0 : 0;

    if (storeFilter === 'premium') {
      const compliance = getPremiumPaymentComplianceState(process.env, state.features);
      const lines = items.length
        ? items
            .map((i) => `• **${i.name}** (\`${i.id}\`) — $${((Number(i.priceUsdCents) || 0) / 100).toFixed(2)} USD\n  ${i.description}`)
            .join('\n')
        : 'No premium cosmetic items configured.';

      const embed = buildRewardsEmbed(
        'Zenyth Premium Cosmetic Shop (Cosmetic-Only)',
        compliance.checkoutAllowed
          ? 'All items below are strictly cosmetic and grant zero competitive advantages.'
          : `**Checkout Status: Disabled by Compliance Gate**\n${compliance.blockReason}`
      ).addFields({ name: 'Premium Cosmetics', value: lines.slice(0, 1024), inline: false });

      return interaction.reply({ embeds: [embed] });
    }

    const lines = items.length
      ? items
          .map((i) => {
            const dur = i.durationHours ? `${Math.round(i.durationHours / 24)}d` : 'Permanent';
            const stock = i.stock !== null && i.stock !== undefined ? ` · Stock: ${i.stock}` : '';
            return `• **${i.name}** (\`${i.id}\`) — **${i.priceTokens} ZT** · ${dur}${stock}\n  ${i.description}`;
          })
          .join('\n')
      : 'No items currently listed in the Token Shop.';

    const embed = buildRewardsEmbed(
      'Zenyth Earnable Token Shop',
      `Your Balance: **${tokens} ZT** · Purchase with \`/buy item:<id>\`. Only cosmetic & community perks are sold.`
    ).addFields({ name: 'Available Items', value: lines.slice(0, 1024), inline: false });

    return interaction.reply({ embeds: [embed] });
  }
};
