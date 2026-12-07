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

  const hasLiveRolesCache = Boolean(member.roles?.cache);
  const discordRoleEntries = hasLiveRolesCache
    ? [...member.roles.cache.values()].filter((role) => role.id !== member.guild?.id)
    : [];

  // Preserve empty arrays when moderators removed a member's last Discord role
  const discordRoles = hasLiveRolesCache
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

  const calculatedTier = resolveRankTier(tiers, elo, xp);
  const roleDiscrepancy = Boolean(
    matched.competitiveRank.source === 'discord_role' && calculatedTier.id !== matched.competitiveRank.id
  );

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
    calculatedRank: {
      id: calculatedTier.id,
      name: calculatedTier.name,
      order: calculatedTier.order ?? 0
    },
    roleDiscrepancy,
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
 * Compute calculated rank fields for ELO/XP changes without overwriting manual Discord
 * rank assignments or modifying Discord roles.
 */
export function buildRankProgressionFields(memberData, elo, xp, rankTiers = []) {
  const tier = resolveRankTier(rankTiers, elo, xp);
  const manualAssigned =
    memberData?.competitiveRank?.source === 'discord_role' ||
    memberData?.competitiveRank?.source === 'owner_dashboard';

  const calculatedRank = {
    id: tier.id,
    name: tier.name,
    order: tier.order ?? 0
  };

  if (manualAssigned && memberData?.competitiveRank?.id) {
    return {
      calculatedTier: tier,
      fields: {
        calculatedRank,
        roleDiscrepancy: memberData.competitiveRank.id !== tier.id
      }
    };
  }

  return {
    calculatedTier: tier,
    fields: {
      calculatedRank,
      roleDiscrepancy: false,
      clanRankId: tier.id,
      clanRankName: tier.name,
      clanRankOrder: tier.order ?? 0
    }
  };
}

/**
 * Automatic Discord role synchronization is DISABLED by Zenyth policy.
 * Evaluates calculated competitive rank and discrepancy metadata in Firestore ONLY;
 * never adds, removes, or replaces any Discord role.
 */
export async function syncMemberRankRole(context, _guild, userId, preloaded = {}) {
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

  const { rankTiers } = await configManager.getState();
  const { calculatedTier, fields } = buildRankProgressionFields(
    data,
    data.elo ?? 1000,
    data.xp ?? 0,
    rankTiers
  );

  await memberRef.update({
    ...fields,
    updatedAt: Field.serverTimestamp()
  }).catch(() => {});

  return calculatedTier;
}

/**
 * Automatic scheduled role synchronization is DISABLED by Zenyth policy.
 */
export async function retryPendingRoleSyncs(_context, _guild) {
  return 0;
}

/**
 * Automatic join-role assignment is DISABLED by Zenyth policy.
 */
export async function assignAutoMemberRole(_context, _member) {
  return false;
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
