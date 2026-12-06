import { MessageFlags, PermissionFlagsBits } from 'discord.js';

/**
 * Send an ephemeral reply safely whether or not the interaction was deferred.
 */
export async function replyEphemeral(interaction, payload) {
  const options = typeof payload === 'string'
    ? { content: payload, flags: MessageFlags.Ephemeral }
    : { ...payload, flags: MessageFlags.Ephemeral };

  if (interaction.replied || interaction.deferred) {
    return interaction.followUp(options);
  }
  return interaction.reply(options);
}

/**
 * Determine whether a guild member holds any configured role ID.
 */
export function memberHasAnyRole(member, roleIds = []) {
  if (!member?.roles?.cache || !Array.isArray(roleIds) || roleIds.length === 0) {
    return false;
  }
  return roleIds.some((roleId) => member.roles.cache.has(roleId));
}

export function isAdminMember(member, generalConfig = {}) {
  if (!member) return false;
  if (member.guild?.ownerId === member.id) return true;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  return memberHasAnyRole(member, generalConfig.adminRoleIds);
}

export function isLeaderMember(member, generalConfig = {}) {
  if (!member) return false;
  return isAdminMember(member, generalConfig) || memberHasAnyRole(member, generalConfig.leaderRoleIds);
}

export function isStaffMember(member, generalConfig = {}) {
  if (!member) return false;
  return isLeaderMember(member, generalConfig) || memberHasAnyRole(member, generalConfig.staffRoleIds);
}

/**
 * Check whether the bot member holds all required Discord permissions.
 */
export function checkBotPermissions(guild, requiredPermissions = [], channel = null) {
  const me = guild?.members?.me;
  if (!me) {
    return { ok: false, missing: ['Bot guild member cache unavailable'] };
  }
  const perms = channel ? channel.permissionsFor(me) : me.permissions;
  if (!perms) {
    return { ok: false, missing: ['Unable to resolve bot permissions'] };
  }
  const missing = requiredPermissions.filter((perm) => !perms.has(perm));
  return { ok: missing.length === 0, missing };
}

/**
 * Enforce moderation safety checks:
 * - No self-moderation
 * - No moderating the bot itself
 * - No moderating the guild owner
 * - Invoker must outrank target (unless invoker is guild owner)
 * - Bot must outrank target and have Discord action permission
 */
export function validateModerationTarget({ guild, actor, target, botMember, action }) {
  if (!target) {
    return { ok: false, reason: 'Target member is not in this server.' };
  }
  if (target.id === actor.id) {
    return { ok: false, reason: 'You cannot moderate yourself.' };
  }
  if (botMember && target.id === botMember.id) {
    return { ok: false, reason: 'You cannot moderate the bot.' };
  }
  if (target.id === guild.ownerId) {
    return { ok: false, reason: 'You cannot moderate the server owner.' };
  }

  const actorIsOwner = actor.id === guild.ownerId;
  const actorPos = actor.roles?.highest?.position ?? 0;
  const targetPos = target.roles?.highest?.position ?? 0;
  if (!actorIsOwner && targetPos >= actorPos) {
    return { ok: false, reason: 'You cannot moderate a member with an equal or higher role.' };
  }

  if (botMember) {
    const botPos = botMember.roles?.highest?.position ?? 0;
    if (targetPos >= botPos) {
      return { ok: false, reason: 'I cannot moderate a member whose highest role is equal to or above mine.' };
    }
  }

  if (action === 'ban' && target.bannable === false) {
    return { ok: false, reason: 'I lack permissions or role hierarchy to ban this member.' };
  }
  if (action === 'kick' && target.kickable === false) {
    return { ok: false, reason: 'I lack permissions or role hierarchy to kick this member.' };
  }
  if ((action === 'timeout' || action === 'untimeout') && target.moderatable === false) {
    return { ok: false, reason: 'I lack permissions or role hierarchy to timeout this member.' };
  }

  return { ok: true };
}
