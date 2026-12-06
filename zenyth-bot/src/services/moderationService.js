import { PermissionFlagsBits } from 'discord.js';
import { Field } from '../database/firebase.js';
import {
  checkBotPermissions,
  isAdminMember,
  replyEphemeral,
  validateModerationTarget
} from '../middleware/permissions.js';
import { recordAuditEvent } from './auditLogService.js';

/**
 * Authorize a moderator via configured admin roles or explicit Discord permission.
 */
export async function authorizeModerator(interaction, context, requiredPermission = null) {
  const { general } = await context.configManager.getState();
  const member = interaction.member;
  const hasAdminRole = isAdminMember(member, general);
  const hasDiscordPerm = requiredPermission ? member.permissions?.has(requiredPermission) : false;

  if (!hasAdminRole && !hasDiscordPerm) {
    await replyEphemeral(interaction, 'You do not have permission to run this moderation command.');
    return false;
  }
  return true;
}

/**
 * Verify that the bot has all required Discord permissions in the guild/channel.
 */
export async function requireBotPerms(interaction, permissions, channel = null) {
  const check = checkBotPermissions(interaction.guild, permissions, channel);
  if (!check.ok) {
    await replyEphemeral(
      interaction,
      'I lack the required Discord permission(s) in this server/channel to complete this action.'
    );
    return false;
  }
  return true;
}

/**
 * Validate a moderation target member against hierarchy, self, bot, and owner rules.
 */
export async function resolveAndValidateTarget(interaction, targetUser, action) {
  const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  const validation = validateModerationTarget({
    guild: interaction.guild,
    actor: interaction.member,
    target,
    botMember: interaction.guild.members.me,
    action
  });

  if (!validation.ok) {
    await replyEphemeral(interaction, validation.reason);
    return null;
  }
  return target;
}

/**
 * Persist a moderation case in guilds/{guildId}/moderation and log it via auditLogService.
 */
export async function recordModerationCase(context, {
  type,
  targetId = null,
  moderatorId,
  reason = 'No reason provided',
  durationMinutes = null,
  metadata = {},
  summary
}) {
  const ref = context.store.moderation.doc();
  const payload = {
    id: ref.id,
    type,
    targetId,
    moderatorId,
    reason: String(reason).slice(0, 500),
    durationMinutes,
    metadata,
    createdAt: Field.serverTimestamp()
  };

  await ref.set(payload);
  await recordAuditEvent(context, {
    category: type === 'automod' ? 'automod' : 'moderation',
    action: `mod_${type}`,
    actorId: moderatorId,
    targetId,
    summary: summary || `Moderation action \`${type}\` recorded (${reason}).`,
    details: { caseId: ref.id, durationMinutes, ...metadata }
  });

  return payload;
}

/**
 * Shared channel message bulk-deletion helper for /clear and /purge.
 */
export async function bulkDeleteMessages({
  channel,
  amount,
  targetUserId = null,
  containsText = null
}) {
  const fetched = await channel.messages.fetch({ limit: Math.min(100, Math.max(1, amount)) });
  const needle = containsText ? containsText.toLowerCase() : null;
  const twoWeeksMs = 14 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - twoWeeksMs;

  const filtered = fetched.filter((msg) => {
    if (msg.createdTimestamp <= cutoff) return false;
    if (targetUserId && msg.author?.id !== targetUserId) return false;
    if (needle && !(msg.content ?? '').toLowerCase().includes(needle)) return false;
    return true;
  });

  if (filtered.size === 0) {
    return 0;
  }

  const deleted = await channel.bulkDelete(filtered, true);
  return deleted.size;
}

/**
 * Lock or unlock a guild text channel for @everyone and record the moderation case.
 */
export async function applyChannelLock(interaction, context, { locked }) {
  if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageChannels))) return;
  const channel = interaction.options.getChannel('channel') ?? interaction.channel;
  if (!channel?.permissionOverwrites) {
    return replyEphemeral(interaction, 'This command can only target channels that support permission overwrites.');
  }
  if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageChannels], channel))) return;

  const reason = interaction.options.getString('reason') ?? (locked ? 'Channel locked by moderator' : 'Channel unlocked by moderator');
  await channel.permissionOverwrites.edit(
    interaction.guild.roles.everyone,
    { SendMessages: locked ? false : null },
    { reason: `${reason} (Moderator: ${interaction.user.username})` }
  );

  const action = locked ? 'lock' : 'unlock';
  await recordModerationCase(context, {
    type: action,
    moderatorId: interaction.user.id,
    reason,
    metadata: { channelId: channel.id },
    summary: `<#${channel.id}> was ${locked ? 'locked' : 'unlocked'} by <@${interaction.user.id}>: ${reason}`
  });

  return interaction.reply(`${channel} has been ${locked ? 'locked' : 'unlocked'}.`);
}

export const MOD_PERMS = PermissionFlagsBits;
