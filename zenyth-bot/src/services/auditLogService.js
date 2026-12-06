import { EmbedBuilder } from 'discord.js';
import { writeAuditLog } from '../database/repositories.js';

const CATEGORY_COLORS = {
  match: 0xd4d4d4,
  moderation: 0xef4444,
  automod: 0xf59e0b,
  sync: 0x737373,
  giveaway: 0xa3a3a3,
  event: 0xa3a3a3,
  ticket: 0xa3a3a3,
  config: 0x525252,
  system: 0x525252
};

/**
 * Record an audit event in Firestore guilds/{guildId}/logs and optionally post
 * an embed to the configured Discord log channel.
 */
export async function recordAuditEvent(context, entry) {
  const { store, client, configManager } = context;
  const {
    category = 'system',
    action,
    actorId = null,
    targetId = null,
    summary = action,
    details = {},
    postToChannel = true
  } = entry;

  try {
    await writeAuditLog(store, { category, action, actorId, targetId, details });
  } catch (err) {
    console.error(`[auditLogService] Failed writing log (${category}/${action}):`, err.message);
  }

  if (!postToChannel || !client) return;

  try {
    const { general } = await configManager.getState();
    const channelId = general.logChannelId;
    if (!channelId) return;

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) return;

    const embed = new EmbedBuilder()
      .setColor(CATEGORY_COLORS[category] ?? 0x737373)
      .setTitle(`Zenyth Log · ${category.toUpperCase()}`)
      .setDescription(summary)
      .addFields({ name: 'Action', value: action, inline: true })
      .setTimestamp();

    if (actorId) embed.addFields({ name: 'Actor', value: `<@${actorId}>`, inline: true });
    if (targetId) embed.addFields({ name: 'Target', value: `<@${targetId}>`, inline: true });

    await channel.send({ embeds: [embed] }).catch(() => {});
  } catch (err) {
    console.error('[auditLogService] Failed sending Discord log embed:', err.message);
  }
}
