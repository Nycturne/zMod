import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { CLAN_EMBED_COLOR, formatDiscordTimestamp } from '../clan/helpers.js';

export function buildRewardsEmbed(title, description = null) {
  const embed = new EmbedBuilder().setColor(CLAN_EMBED_COLOR).setTitle(title).setTimestamp();
  if (description) embed.setDescription(description);
  return embed;
}

export function renderProgressBar(current, target, width = 10) {
  const safeTarget = Math.max(1, Number(target) || 1);
  const ratio = Math.max(0, Math.min(1, (Number(current) || 0) / safeTarget));
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}`;
}

export function buildDailyActionRow(disabledClaim = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('rewards:daily_claim:self')
      .setLabel(disabledClaim ? 'Daily Claimed' : 'Claim Daily Reward')
      .setStyle(disabledClaim ? ButtonStyle.Secondary : ButtonStyle.Success)
      .setDisabled(disabledClaim),
    new ButtonBuilder()
      .setCustomId('rewards:claim_missions:self')
      .setLabel('Claim Completed Missions')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('rewards:claim_bp:self')
      .setLabel('Claim Battle Pass')
      .setStyle(ButtonStyle.Secondary)
  );
}

export { formatDiscordTimestamp };
