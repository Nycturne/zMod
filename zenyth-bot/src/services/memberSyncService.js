import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { Field } from '../database/firebase.js';
import { saveRoleMappings } from '../database/repositories.js';
import {
  defaultRoleMappings,
  matchMemberRoles,
  resolveRoleMappingsWithGuild
} from '../database/role-mappings.js';
import { computeLevelFromXp, resolveRankTier } from '../database/schema.js';
import { checkBotPermissions } from '../middleware/permissions.js';
import { recordAuditEvent } from './auditLogService.js';

/**
 * Sync configured Discord role mappings against live guild roles by ID or exact name
 * and persist them in guilds/{guildId}/config/roleMappings.
 */
export async function syncGuildRoleMappings(context, guild) {
  if (!guild) return defaultRoleMappings();
  const state = await context.configManager.getState();
  const guildRoles = guild.roles?.cache
    ? [...guild.roles.cache.values()].map((r) => ({ id: r.id, name: r.name }))
    : [];

  const resolved = resolveRoleMappingsWithGuild(state.roleMappings, guildRoles);
  await saveRoleMappings(context.store, resolved);
  context.configManager.invalidate();
  return resolved;
}

/**
 * Build a normalized Firestore member document payload from a Discord GuildMember
 * and any existing Firestore member record.
 * Separates discordRoles, clanRoles, and competitiveRank; never derives isOwner or adminPermissions.
 */
export function buildMemberSyncPayload(
  member,
  existingData = null,
  tiers = [],
  startingElo = 1000,
  roleMappings = defaultRoleMappings()
) {
  const elo = existingData?.elo ?? startingElo;
  const xp = existingData?.xp ?? 0;

  const discordRoleEntries = member.roles?.cache
    ? [...member.roles.cache.values()].filter((role) => role.id !== member.guild?.id)
    : [];

  const discordRoles = discordRoleEntries.length > 0
    ? discordRoleEntries.map((role) => role.id)
    : Array.isArray(existingData?.discordRoles)
      ? existingData.discordRoles
      : Array.isArray(existingData?.roles)
        ? existingData.roles
        : [];

  const discordRoleNamesById = new Map(
    discordRoleEntries.map((role) => [role.id, role.name])
  );

  const matched = matchMemberRoles({
    discordRoleIds: discordRoles,
    discordRoleNamesById,
    roleMappings,
    rankTiers: tiers,
    elo,
    xp
  });

  const avatarUrl = typeof member.user?.displayAvatarURL === 'function'
    ? member.user.displayAvatarURL({ extension: 'png', size: 128 })
    : null;

  return {
    discordId: member.id,
    username: member.user.username,
    globalName: member.user.globalName ?? null,
    avatar: member.user.avatar ?? null,
    avatarUrl,
    discordRoles: matched.discordRoles,
    roles: matched.discordRoles,
    clanRoles: matched.clanRoles,
    competitiveRank: matched.competitiveRank,
    adminPermissions: Array.isArray(existingData?.adminPermissions) ? existingData.adminPermissions : [],
    isMember: true,
    elo,
    xp,
    points: existingData?.points ?? 0,
    wins: existingData?.wins ?? 0,
    losses: existingData?.losses ?? 0,
    draws: existingData?.draws ?? 0,
    matchesPlayed: existingData?.matchesPlayed ?? 0,
    clanRankId: matched.competitiveRank.id,
    clanRankName: matched.competitiveRank.name,
    clanRankOrder: matched.competitiveRank.order ?? 0,
    joinedAt: existingData?.joinedAt ?? member.joinedAt ?? null,
    leftAt: null
  };
}

/**
 * Synchronize a Discord GuildMember into guilds/{guildId}/members and activity
 * inside a transaction without overwriting existing message counts or XP breakdowns.
 */
export async function syncMember(context, member) {
  if (!member || member.user?.bot) return null;

  const { store, configManager } = context;
  const { xp: xpConfig, rankTiers, roleMappings } = await configManager.getState();

  const memberRef = store.members.doc(member.id);
  const activityRef = store.activity.doc(member.id);

  const synced = await store.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef)
    ]);

    const existingMember = memberSnap.exists ? memberSnap.data() : null;
    const payload = buildMemberSyncPayload(
      member,
      existingMember,
      rankTiers,
      xpConfig.startingElo,
      roleMappings
    );
    const joinedAtValue = payload.joinedAt ?? Field.serverTimestamp();

    tx.set(
      memberRef,
      {
        ...payload,
        joinedAt: joinedAtValue,
        roleSyncedAt: Field.serverTimestamp(),
        roleSyncStatus: {
          status: 'synced',
          error: null,
          retryCount: 0,
          lastAttemptAt: Field.serverTimestamp()
        },
        lastSyncedAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    const level = computeLevelFromXp(payload.xp, xpConfig.levelXpBase);
    if (!activitySnap.exists) {
      tx.set(activityRef, {
        discordId: member.id,
        isMember: true,
        totalXp: payload.xp,
        level,
        messageCount: 0,
        messageXp: 0,
        eventXp: 0,
        matchXp: 0,
        lastMessageAt: null,
        lastActivityAt: null,
        updatedAt: Field.serverTimestamp()
      });
    } else {
      tx.set(
        activityRef,
        {
          discordId: member.id,
          isMember: true,
          totalXp: payload.xp,
          level,
          updatedAt: Field.serverTimestamp()
        },
        { merge: true }
      );
    }

    return payload;
  });

  return synced;
}

/**
 * Synchronize the member's competitive Discord rank role (when configured) without
 * touching unrelated Discord roles or administrative/community roles.
 * Logs failures and records retry metadata on error.
 */
export async function syncMemberRankRole(context, guild, userId, preloaded = {}) {
  const { store, configManager } = context;
  const memberRef = store.members.doc(userId);
  let data = preloaded.memberData ?? null;
  if (!data) {
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists || memberSnap.get('isMember') === false) {
      return null;
    }
    data = memberSnap.data();
  } else if (data.isMember === false) {
    return null;
  }

  // Respect short lock window after an owner dashboard assignment to prevent ping-pong loops
  if (data.roleSyncLockUntil && Date.now() < Number(data.roleSyncLockUntil)) {
    return data.competitiveRank ?? null;
  }

  const { rankTiers, roleMappings } = await configManager.getState();
  const tier = resolveRankTier(rankTiers, data.elo ?? 1000, data.xp ?? 0);

  // Also check competitive role mappings if rankTier does not carry a roleId
  const mappedCompetitive = (roleMappings?.competitiveRanks ?? []).find((r) => r.id === tier.id);
  const targetRoleId = tier.roleId ?? mappedCompetitive?.roleId ?? null;

  if (
    data.clanRankId !== tier.id ||
    data.clanRankName !== tier.name ||
    (data.clanRankOrder ?? 0) !== (tier.order ?? 0)
  ) {
    await memberRef.update({
      clanRankId: tier.id,
      clanRankName: tier.name,
      clanRankOrder: tier.order ?? 0,
      competitiveRank: {
        id: tier.id,
        name: tier.name,
        order: tier.order ?? 0,
        roleId: targetRoleId,
        source: 'elo_xp'
      },
      roleSyncedAt: Field.serverTimestamp(),
      updatedAt: Field.serverTimestamp()
    });
  }

  const configuredRoleIds = [
    ...new Set(
      [
        ...rankTiers.map((t) => t.roleId),
        ...(roleMappings?.competitiveRanks ?? []).map((r) => r.roleId)
      ].filter(Boolean)
    )
  ];
  if (configuredRoleIds.length === 0) {
    return tier;
  }

  const permCheck = checkBotPermissions(guild, [PermissionFlagsBits.ManageRoles]);
  if (!permCheck.ok) {
    if (targetRoleId) {
      await markRoleSyncFailed(context, userId, 'Bot lacks ManageRoles permission');
    }
    return tier;
  }

  const discordMember = preloaded.discordMember ?? (await guild.members.fetch(userId).catch(() => null));
  if (!discordMember) return tier;

  const botHighestPos = guild.members.me?.roles?.highest?.position ?? 0;

  const rolesToRemove = configuredRoleIds.filter((roleId) => {
    if (roleId === targetRoleId || !discordMember.roles.cache.has(roleId)) return false;
    const role = guild.roles.cache.get(roleId);
    return role && !role.managed && role.position < botHighestPos;
  });

  try {
    if (rolesToRemove.length > 0) {
      await discordMember.roles.remove(rolesToRemove, 'Zenyth competitive rank synchronization');
    }

    if (targetRoleId && !discordMember.roles.cache.has(targetRoleId)) {
      const targetRole = guild.roles.cache.get(targetRoleId);
      if (!targetRole || targetRole.managed || targetRole.position >= botHighestPos) {
        throw new Error(`Target rank role ${targetRoleId} is missing or above bot role hierarchy.`);
      }
      await discordMember.roles.add(targetRoleId, `Zenyth rank tier: ${tier.name}`);
    }

    await memberRef.update({
      roleSyncedAt: Field.serverTimestamp(),
      roleSyncStatus: {
        status: 'synced',
        error: null,
        retryCount: 0,
        lastAttemptAt: Field.serverTimestamp()
      }
    });
  } catch (err) {
    await markRoleSyncFailed(context, userId, err.message);
  }

  return tier;
}

async function markRoleSyncFailed(context, userId, errorMessage) {
  const ref = context.store.members.doc(userId);
  const snap = await ref.get().catch(() => null);
  const prevRetry = snap?.exists ? Number(snap.get('roleSyncStatus')?.retryCount ?? 0) : 0;

  if (typeof ref.set === 'function') {
    await ref.set(
      {
        roleSyncStatus: {
          status: 'failed',
          error: String(errorMessage).slice(0, 300),
          retryCount: prevRetry + 1,
          lastAttemptAt: Field.serverTimestamp()
        },
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }

  if (context.store?.logs) {
    await recordAuditEvent(context, {
      category: 'sync',
      action: 'role_sync_failed',
      targetId: userId,
      summary: `Role synchronization failed for <@${userId}>: ${errorMessage}`,
      details: { error: errorMessage, retryCount: prevRetry + 1 },
      postToChannel: false
    });
  }
}

/**
 * Retry any failed Discord role synchronizations up to 5 attempts.
 */
export async function retryPendingRoleSyncs(context, guild) {
  if (!guild) return 0;
  const snap = await context.store.members
    .where('isMember', '==', true)
    .limit(100)
    .get();

  let retried = 0;
  for (const doc of snap.docs) {
    const status = doc.get('roleSyncStatus');
    if (status?.status === 'failed' && (status.retryCount ?? 0) < 5) {
      const member = await guild.members.fetch(doc.id).catch(() => null);
      if (member) {
        await syncMember(context, member).catch(() => {});
        retried += 1;
      }
    }
  }
  return retried;
}

/**
 * Assign the configured auto-member role to a newly joined member if safe and permitted.
 */
export async function assignAutoMemberRole(context, member) {
  if (!member || member.user?.bot) return false;
  const { configManager } = context;
  const { general } = await configManager.getState();
  const roleId = general.autoMemberRoleId;
  if (!roleId || member.roles.cache.has(roleId)) return false;

  const permCheck = checkBotPermissions(member.guild, [PermissionFlagsBits.ManageRoles]);
  if (!permCheck.ok) return false;

  const role = member.guild.roles.cache.get(roleId);
  const botHighestPos = member.guild.members.me?.roles?.highest?.position ?? 0;
  if (!role || role.managed || role.position >= botHighestPos) {
    return false;
  }

  try {
    await member.roles.add(roleId, 'Zenyth automatic member role on join');
    return true;
  } catch (err) {
    console.warn(`[memberSync] Failed assigning auto-member role to ${member.id}:`, err.message);
    return false;
  }
}

/**
 * Mark a departed member as isMember=false while retaining all historical stats and match records.
 */
export async function markMemberLeft(context, member) {
  if (!member || member.user?.bot) return;
  const { store } = context;

  await Promise.all([
    store.members.doc(member.id).set(
      {
        discordId: member.id,
        username: member.user?.username ?? null,
        isMember: false,
        leftAt: Field.serverTimestamp(),
        lastSyncedAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    ),
    store.activity.doc(member.id).set(
      {
        discordId: member.id,
        isMember: false,
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    )
  ]);

  await recordAuditEvent(context, {
    category: 'sync',
    action: 'member_left',
    targetId: member.id,
    summary: `Member **${member.user?.username ?? member.id}** left the server (historical match records preserved).`,
    postToChannel: false
  });
}

export async function sendWelcomeMessage(context, member) {
  const { configManager, client } = context;
  const { general } = await configManager.getState();
  if (!general.welcomeChannelId) return;

  const channel = await client.channels.fetch(general.welcomeChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const customText = general.welcomeMessageTemplate
    ? String(general.welcomeMessageTemplate)
        .replace(/\{member\}/g, `${member}`)
        .replace(/\{username\}/g, member.user.username)
        .replace(/\{guild\}/g, member.guild.name)
    : `Welcome ${member} to **${member.guild.name}**.`;

  const embed = new EmbedBuilder()
    .setColor(0xd4d4d4)
    .setTitle('Welcome to Zenyth')
    .setDescription(customText)
    .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
    .addFields({ name: 'Member Count', value: String(member.guild.memberCount), inline: true })
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch((err) => {
    console.warn('[memberSync] Failed sending welcome message:', err.message);
  });
}

export async function sendGoodbyeMessage(context, member) {
  const { configManager, client } = context;
  const { general } = await configManager.getState();
  if (!general.goodbyeChannelId) return;

  const channel = await client.channels.fetch(general.goodbyeChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  const displayName = member.user?.username ?? member.id;
  const customText = general.goodbyeMessageTemplate
    ? String(general.goodbyeMessageTemplate)
        .replace(/\{username\}/g, displayName)
        .replace(/\{guild\}/g, member.guild.name)
    : `**${displayName}** has left **${member.guild.name}**.`;

  const embed = new EmbedBuilder()
    .setColor(0x525252)
    .setTitle('Member Departed')
    .setDescription(customText)
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch((err) => {
    console.warn('[memberSync] Failed sending goodbye message:', err.message);
  });
}

/**
 * Fetch and synchronize all non-bot guild members in controlled concurrent batches.
 */
export async function syncAllGuildMembers(context, guild, batchSize = 15) {
  await guild.members.fetch();
  await syncGuildRoleMappings(context, guild);
  const humanMembers = [...guild.members.cache.values()].filter((m) => !m.user.bot);

  let syncedCount = 0;
  let failedCount = 0;

  for (let idx = 0; idx < humanMembers.length; idx += batchSize) {
    const chunk = humanMembers.slice(idx, idx + batchSize);
    const results = await Promise.allSettled(
      chunk.map(async (member) => {
        await syncMember(context, member);
      })
    );

    for (const res of results) {
      if (res.status === 'fulfilled') syncedCount += 1;
      else {
        failedCount += 1;
        console.error('[memberSync] Batch sync error:', res.reason?.message ?? res.reason);
      }
    }
  }

  await recordAuditEvent(context, {
    category: 'sync',
    action: 'startup_sync_completed',
    summary: `Startup sync completed: ${syncedCount} synced, ${failedCount} failed.`,
    details: { syncedCount, failedCount, totalFetched: humanMembers.length },
    postToChannel: false
  });

  return { syncedCount, failedCount, totalFetched: humanMembers.length };
}
