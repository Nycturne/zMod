import { Field, getGuildRefs } from './firebase-admin';
import {
  fetchGuildRolesMap,
  updateGuildMemberRoles,
  verifyGuildMemberWithBot
} from './discord';
import {
  COMMUNITY_ROLE_DEFINITIONS,
  COMPETITIVE_RANK_DEFINITIONS,
  computeTwoWayDiscordRoleUpdate,
  matchMemberRoles,
  resolveRoleMappingsWithMap
} from './role-mappings';
import { sanitizeMemberRecord } from './clan-data';

if (typeof window !== 'undefined') {
  throw new Error('owner-sync.js must only be imported on the server.');
}

const VALID_COMMUNITY_KEYS = new Set(COMMUNITY_ROLE_DEFINITIONS.map((r) => r.key));
const VALID_COMPETITIVE_IDS = new Set(COMPETITIVE_RANK_DEFINITIONS.map((r) => r.id));

export async function getOwnerOverviewData(env) {
  const refs = getGuildRefs(env.guildId);
  const [rolesMap, mappingsSnap, membersSnap] = await Promise.all([
    fetchGuildRolesMap(env),
    refs.config.doc('roleMappings').get(),
    refs.members.orderBy('username', 'asc').limit(500).get()
  ]);

  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );

  const members = membersSnap.docs.map((doc) => {
    const data = doc.data();
    return {
      ...sanitizeMemberRecord(doc.id, data, rolesMap),
      isOwner: doc.id === env.ownerDiscordId,
      adminPermissions: Array.isArray(data.adminPermissions) ? data.adminPermissions : []
    };
  });

  const guildRoles = [...rolesMap.values()].sort((a, b) => (b.position ?? 0) - (a.position ?? 0));

  return {
    members,
    roleMappings,
    guildRoles
  };
}

export async function assignMemberRolesAsOwner(env, {
  actorDiscordId,
  targetDiscordId,
  clanRoleKeys = [],
  competitiveRankId = null
}) {
  if (actorDiscordId !== env.ownerDiscordId) {
    throw new Error('Forbidden: only ZENYTH_OWNER_DISCORD_ID may assign roles.');
  }

  const cleanKeys = [...new Set((Array.isArray(clanRoleKeys) ? clanRoleKeys : []).filter((k) => VALID_COMMUNITY_KEYS.has(k)))];
  const cleanRankId = competitiveRankId && VALID_COMPETITIVE_IDS.has(competitiveRankId)
    ? competitiveRankId
    : null;

  const refs = getGuildRefs(env.guildId);
  const memberRef = refs.members.doc(targetDiscordId);
  const memberSnap = await memberRef.get();
  if (!memberSnap.exists) {
    throw new Error('Target member record does not exist in Firestore.');
  }

  const [rolesMap, mappingsSnap, liveDiscordMember] = await Promise.all([
    fetchGuildRolesMap(env),
    refs.config.doc('roleMappings').get(),
    verifyGuildMemberWithBot(env, targetDiscordId)
  ]);

  if (!liveDiscordMember) {
    throw new Error('Target member is not currently in the Discord server.');
  }

  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );

  const currentDiscordRoles = Array.isArray(liveDiscordMember.roles) ? liveDiscordMember.roles : [];
  const { nextRoleIds, changed } = computeTwoWayDiscordRoleUpdate({
    currentDiscordRoleIds: currentDiscordRoles,
    targetClanRoleKeys: cleanKeys,
    targetCompetitiveRankId: cleanRankId,
    roleMappings
  });

  if (changed) {
    const patchRes = await updateGuildMemberRoles(
      env,
      targetDiscordId,
      nextRoleIds,
      `Owner dashboard role assignment by ${actorDiscordId}`
    );
    if (!patchRes.ok) {
      const prevRetry = Number(memberSnap.get('roleSyncStatus')?.retryCount ?? 0);
      await memberRef.set(
        {
          roleSyncStatus: {
            status: 'failed',
            error: patchRes.error,
            pendingClanRoleKeys: cleanKeys,
            pendingCompetitiveRankId: cleanRankId,
            retryCount: prevRetry + 1,
            lastAttemptAt: Field.serverTimestamp()
          },
          updatedAt: Field.serverTimestamp()
        },
        { merge: true }
      );
      await refs.logs.doc().set({
        category: 'sync',
        action: 'owner_role_sync_failed',
        actorId: actorDiscordId,
        targetId: targetDiscordId,
        details: { error: patchRes.error, cleanKeys, cleanRankId },
        createdAt: Field.serverTimestamp()
      });
      return { ok: false, status: 502, error: `Discord role update failed: ${patchRes.error}` };
    }
  }

  // Build Firestore fields from the resulting Discord roles (or explicit assignments if unmapped IDs)
  const existingData = memberSnap.data();
  const matched = matchMemberRoles({
    discordRoleIds: nextRoleIds,
    rolesMap,
    roleMappings,
    fallbackRank: cleanRankId
      ? COMPETITIVE_RANK_DEFINITIONS.find((r) => r.id === cleanRankId)
      : {
          id: existingData.clanRankId ?? 'unranked',
          name: existingData.clanRankName ?? 'Unranked',
          order: existingData.clanRankOrder ?? 0
        }
  });

  const finalClanRoles = matched.clanRoles.length > 0 || cleanKeys.length === 0
    ? matched.clanRoles
    : cleanKeys.map((k) => {
        const def = COMMUNITY_ROLE_DEFINITIONS.find((r) => r.key === k);
        return { id: def.id, key: def.key, name: def.name, roleId: null };
      });

  const finalCompetitiveRank = cleanRankId
    ? {
        ...(COMPETITIVE_RANK_DEFINITIONS.find((r) => r.id === cleanRankId) ?? matched.competitiveRank),
        roleId: roleMappings.competitiveRanks.find((r) => r.id === cleanRankId)?.roleId ?? null,
        source: 'owner_dashboard'
      }
    : matched.competitiveRank;

  await memberRef.set(
    {
      discordRoles: nextRoleIds,
      roles: nextRoleIds,
      clanRoles: finalClanRoles,
      competitiveRank: finalCompetitiveRank,
      clanRankId: finalCompetitiveRank.id,
      clanRankName: finalCompetitiveRank.name,
      clanRankOrder: finalCompetitiveRank.order ?? 0,
      roleSyncLockUntil: Date.now() + 10_000,
      roleSyncedAt: Field.serverTimestamp(),
      roleSyncStatus: {
        status: 'synced',
        error: null,
        pendingClanRoleKeys: null,
        pendingCompetitiveRankId: null,
        retryCount: 0,
        lastAttemptAt: Field.serverTimestamp()
      },
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );

  await refs.logs.doc().set({
    category: 'sync',
    action: 'owner_roles_updated',
    actorId: actorDiscordId,
    targetId: targetDiscordId,
    details: { clanRoleKeys: cleanKeys, competitiveRankId: finalCompetitiveRank.id, discordChanged: changed },
    createdAt: Field.serverTimestamp()
  });

  const updatedSnap = await memberRef.get();
  return {
    ok: true,
    status: 200,
    member: {
      ...sanitizeMemberRecord(targetDiscordId, updatedSnap.data(), rolesMap),
      isOwner: targetDiscordId === env.ownerDiscordId
    }
  };
}

export async function retryMemberRoleSyncAsOwner(env, { actorDiscordId, targetDiscordId }) {
  if (actorDiscordId !== env.ownerDiscordId) {
    throw new Error('Forbidden: only ZENYTH_OWNER_DISCORD_ID may retry role sync.');
  }
  const refs = getGuildRefs(env.guildId);
  const snap = await refs.members.doc(targetDiscordId).get();
  if (!snap.exists) {
    throw new Error('Target member not found.');
  }
  const data = snap.data();
  const status = data.roleSyncStatus;

  if (status?.status === 'failed' && (status.pendingClanRoleKeys || status.pendingCompetitiveRankId)) {
    return assignMemberRolesAsOwner(env, {
      actorDiscordId,
      targetDiscordId,
      clanRoleKeys: status.pendingClanRoleKeys ?? [],
      competitiveRankId: status.pendingCompetitiveRankId ?? null
    });
  }

  // Otherwise pull fresh roles from Discord -> Firestore
  const [rolesMap, mappingsSnap, liveMember] = await Promise.all([
    fetchGuildRolesMap(env),
    refs.config.doc('roleMappings').get(),
    verifyGuildMemberWithBot(env, targetDiscordId)
  ]);

  if (!liveMember) {
    throw new Error('Member is not currently in the Discord server.');
  }

  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );
  const discordRoles = Array.isArray(liveMember.roles) ? liveMember.roles : [];
  const matched = matchMemberRoles({
    discordRoleIds: discordRoles,
    rolesMap,
    roleMappings,
    fallbackRank: {
      id: data.clanRankId ?? 'unranked',
      name: data.clanRankName ?? 'Unranked',
      order: data.clanRankOrder ?? 0
    }
  });

  await refs.members.doc(targetDiscordId).set(
    {
      discordRoles: matched.discordRoles,
      roles: matched.discordRoles,
      clanRoles: matched.clanRoles,
      competitiveRank: matched.competitiveRank,
      clanRankId: matched.competitiveRank.id,
      clanRankName: matched.competitiveRank.name,
      clanRankOrder: matched.competitiveRank.order ?? 0,
      roleSyncedAt: Field.serverTimestamp(),
      roleSyncStatus: {
        status: 'synced',
        error: null,
        retryCount: 0,
        lastAttemptAt: Field.serverTimestamp()
      },
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );

  const refreshed = await refs.members.doc(targetDiscordId).get();
  return {
    ok: true,
    status: 200,
    member: {
      ...sanitizeMemberRecord(targetDiscordId, refreshed.data(), rolesMap),
      isOwner: targetDiscordId === env.ownerDiscordId
    }
  };
}
