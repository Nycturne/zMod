import { Field, getGuildRefs } from './firebase-admin.js';
import {
  fetchBotRoleCapabilities,
  fetchGuildRolesMap,
  updateGuildMemberRoles,
  verifyGuildMemberWithBot
} from './discord.js';
import {
  COMMUNITY_ROLE_DEFINITIONS,
  COMPETITIVE_RANK_DEFINITIONS,
  matchMemberRoles,
  resolveRoleMappingsWithMap
} from './role-mappings.js';
import { sanitizeMemberRecord } from './clan-data.js';

if (typeof window !== 'undefined') {
  throw new Error('owner-sync.js must only be imported on the server.');
}

const VALID_COMMUNITY_KEYS = new Set(COMMUNITY_ROLE_DEFINITIONS.map((r) => r.key));
const VALID_COMPETITIVE_IDS = new Set(COMPETITIVE_RANK_DEFINITIONS.map((r) => r.id));

function isSnowflake(id) {
  return typeof id === 'string' && /^\d{17,20}$/.test(id);
}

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

/**
 * Apply explicit website-initiated Discord role additions and removals as the authenticated
 * ZENYTH_OWNER_DISCORD_ID. Validates target member, role IDs, and bot ManageRoles hierarchy;
 * preserves all other roles; verifies final Discord role state; updates Firestore only after
 * verification; and writes a full audit log.
 */
export async function applyExplicitWebsiteRoleChanges(env, {
  actorDiscordId,
  targetDiscordId,
  addRoleIds = [],
  removeRoleIds = [],
  explicitCompetitiveRankId = null
}, deps = {}) {
  // 1 & 2. Enforce exclusive backend owner permission (Discord role names never grant access)
  if (!env?.ownerDiscordId || actorDiscordId !== env.ownerDiscordId) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: only ZENYTH_OWNER_DISCORD_ID may perform website Discord role changes.'
    };
  }

  if (!isSnowflake(targetDiscordId)) {
    return { ok: false, status: 400, error: 'Invalid target Discord member ID.' };
  }

  const cleanAdd = [...new Set((Array.isArray(addRoleIds) ? addRoleIds : []).filter(Boolean).map(String))];
  const cleanRemove = [...new Set((Array.isArray(removeRoleIds) ? removeRoleIds : []).filter(Boolean).map(String))];

  if (cleanAdd.length === 0 && cleanRemove.length === 0) {
    return { ok: false, status: 400, error: 'At least one role addition or removal must be specified.' };
  }

  // Reject conflicting add + remove for the same role ID
  const removeSet = new Set(cleanRemove);
  for (const rId of cleanAdd) {
    if (removeSet.has(rId)) {
      return { ok: false, status: 400, error: `Role ${rId} cannot be simultaneously added and removed.` };
    }
  }

  const refs = deps.refs || getGuildRefs(env.guildId);
  const fetchRolesFn = deps.fetchGuildRolesMap || fetchGuildRolesMap;
  const fetchCapsFn = deps.fetchBotRoleCapabilities || fetchBotRoleCapabilities;
  const verifyMemberFn = deps.verifyGuildMemberWithBot || verifyGuildMemberWithBot;
  const updateRolesFn = deps.updateGuildMemberRoles || updateGuildMemberRoles;

  const memberRef = refs.members.doc(targetDiscordId);
  const memberSnap = await memberRef.get();
  if (!memberSnap.exists) {
    return { ok: false, status: 404, error: 'Target member record does not exist in Firestore.' };
  }

  // 3 & 4 & 5. Validate live member, guild role map, and bot manageability BEFORE patching
  const [rolesMap, mappingsSnap, liveDiscordMember] = await Promise.all([
    fetchRolesFn(env),
    refs.config.doc('roleMappings').get(),
    verifyMemberFn(env, targetDiscordId)
  ]);

  if (!liveDiscordMember) {
    return { ok: false, status: 404, error: 'Target member is not currently in the Discord server.' };
  }

  const caps = await fetchCapsFn(env, rolesMap);
  if (!caps.hasManageRoles) {
    return { ok: false, status: 403, error: 'Bot lacks Manage Roles permission in the Discord guild.' };
  }

  for (const roleId of [...cleanAdd, ...cleanRemove]) {
    if (!isSnowflake(roleId) || roleId === env.guildId) {
      return { ok: false, status: 400, error: `Invalid or forbidden Discord role ID: ${roleId}` };
    }
    const roleMeta = rolesMap.get(roleId);
    if (!roleMeta) {
      return { ok: false, status: 400, error: `Requested Discord role ${roleId} does not exist in the server.` };
    }
    if (roleMeta.managed) {
      return { ok: false, status: 400, error: `Role "${roleMeta.name}" is managed by an integration and cannot be modified.` };
    }
    if ((roleMeta.position ?? 0) >= (caps.botHighestPosition ?? 0)) {
      return {
        ok: false,
        status: 403,
        error: `Bot role hierarchy cannot manage "${roleMeta.name}" (position ${roleMeta.position} >= ${caps.botHighestPosition}).`
      };
    }
  }

  // 6 & 7. Compute next role set applying ONLY explicit additions & removals, preserving all others
  const oldRoles = [...new Set(Array.isArray(liveDiscordMember.roles) ? liveDiscordMember.roles : [])];
  const nextSet = new Set(oldRoles.filter((id) => !removeSet.has(id)));
  for (const id of cleanAdd) {
    nextSet.add(id);
  }
  const nextRoleIds = [...nextSet];

  const changed =
    nextRoleIds.length !== oldRoles.length ||
    nextRoleIds.some((id) => !oldRoles.includes(id));

  if (changed) {
    const patchRes = await updateRolesFn(
      env,
      targetDiscordId,
      nextRoleIds,
      `Explicit website role edit by owner ${actorDiscordId}`
    );

    if (!patchRes.ok) {
      // Do NOT update Firestore roles on failure; log failed attempt cleanly
      await refs.logs.doc().set({
        category: 'sync',
        action: 'website_roles_failed',
        actorId: actorDiscordId,
        targetId: targetDiscordId,
        details: {
          addRoleIds: cleanAdd,
          removeRoleIds: cleanRemove,
          oldRoles,
          newRoles: oldRoles,
          attemptedRoles: nextRoleIds,
          result: 'failed',
          error: patchRes.error
        },
        createdAt: Field.serverTimestamp()
      });
      return { ok: false, status: 502, error: `Discord role update failed: ${patchRes.error}` };
    }
  }

  // 8. Re-fetch and verify the final Discord role state
  const verifiedMember = changed ? await verifyMemberFn(env, targetDiscordId) : liveDiscordMember;
  if (!verifiedMember) {
    await refs.logs.doc().set({
      category: 'sync',
      action: 'website_roles_failed',
      actorId: actorDiscordId,
      targetId: targetDiscordId,
      details: {
        addRoleIds: cleanAdd,
        removeRoleIds: cleanRemove,
        oldRoles,
        newRoles: oldRoles,
        result: 'verification_unavailable'
      },
      createdAt: Field.serverTimestamp()
    });
    return { ok: false, status: 502, error: 'Failed to verify final Discord role state after update.' };
  }

  const verifiedRoles = [...new Set(Array.isArray(verifiedMember.roles) ? verifiedMember.roles : [])];
  const verifiedSet = new Set(verifiedRoles);
  const verificationPassed =
    cleanAdd.every((id) => verifiedSet.has(id)) &&
    cleanRemove.every((id) => !verifiedSet.has(id));

  if (!verificationPassed) {
    await refs.logs.doc().set({
      category: 'sync',
      action: 'website_roles_failed',
      actorId: actorDiscordId,
      targetId: targetDiscordId,
      details: {
        addRoleIds: cleanAdd,
        removeRoleIds: cleanRemove,
        oldRoles,
        newRoles: verifiedRoles,
        result: 'verification_mismatch'
      },
      createdAt: Field.serverTimestamp()
    });
    return {
      ok: false,
      status: 502,
      error: 'Discord role verification mismatch: final Discord roles did not reflect all requested edits.'
    };
  }

  // 9. Update Firestore member record ONLY after Discord verification succeeds
  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );
  const existingData = memberSnap.data();
  const matched = matchMemberRoles({
    discordRoleIds: verifiedRoles,
    rolesMap,
    roleMappings,
    fallbackRank: explicitCompetitiveRankId && VALID_COMPETITIVE_IDS.has(explicitCompetitiveRankId)
      ? COMPETITIVE_RANK_DEFINITIONS.find((r) => r.id === explicitCompetitiveRankId)
      : {
          id: existingData.calculatedRank?.id ?? 'unranked',
          name: existingData.calculatedRank?.name ?? 'Unranked',
          order: existingData.calculatedRank?.order ?? 0
        }
  });

  const finalCompetitiveRank = matched.competitiveRank.source === 'discord_role'
    ? { ...matched.competitiveRank, source: 'owner_dashboard' }
    : matched.competitiveRank;

  await memberRef.set(
    {
      discordRoles: verifiedRoles,
      roles: verifiedRoles,
      clanRoles: matched.clanRoles,
      competitiveRank: finalCompetitiveRank,
      clanRankId: finalCompetitiveRank.id,
      clanRankName: finalCompetitiveRank.name,
      clanRankOrder: finalCompetitiveRank.order ?? 0,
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

  // 10. Write audit log with actor, target, old roles, new roles, timestamp, and result
  const auditRef = refs.logs.doc();
  await auditRef.set({
    id: auditRef.id,
    category: 'sync',
    action: 'website_roles_updated',
    actorId: actorDiscordId,
    targetId: targetDiscordId,
    details: {
      addRoleIds: cleanAdd,
      removeRoleIds: cleanRemove,
      oldRoles,
      newRoles: verifiedRoles,
      result: 'success'
    },
    createdAt: Field.serverTimestamp()
  });

  const updatedSnap = await memberRef.get();
  return {
    ok: true,
    status: 200,
    auditLogId: auditRef.id,
    oldRoles,
    newRoles: verifiedRoles,
    member: {
      ...sanitizeMemberRecord(targetDiscordId, updatedSnap.data(), rolesMap),
      isOwner: targetDiscordId === env.ownerDiscordId
    }
  };
}

/**
 * Translate checkbox/select selections from legacy callers into explicit additions and removals
 * without touching any roles that were not explicitly toggled/mapped.
 */
export async function assignMemberRolesAsOwner(env, {
  actorDiscordId,
  targetDiscordId,
  clanRoleKeys = [],
  competitiveRankId = null
}, deps = {}) {
  if (!env?.ownerDiscordId || actorDiscordId !== env.ownerDiscordId) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: only ZENYTH_OWNER_DISCORD_ID may modify Discord roles.'
    };
  }

  const refs = deps.refs || getGuildRefs(env.guildId);
  const fetchRolesFn = deps.fetchGuildRolesMap || fetchGuildRolesMap;
  const verifyMemberFn = deps.verifyGuildMemberWithBot || verifyGuildMemberWithBot;

  const [rolesMap, mappingsSnap, liveMember] = await Promise.all([
    fetchRolesFn(env),
    refs.config.doc('roleMappings').get(),
    verifyMemberFn(env, targetDiscordId)
  ]);

  if (!liveMember) {
    return { ok: false, status: 404, error: 'Target member is not currently in the Discord server.' };
  }

  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );

  const currentSet = new Set(Array.isArray(liveMember.roles) ? liveMember.roles : []);
  const selectedKeys = new Set((Array.isArray(clanRoleKeys) ? clanRoleKeys : []).filter((k) => VALID_COMMUNITY_KEYS.has(k)));
  const cleanRankId = competitiveRankId && VALID_COMPETITIVE_IDS.has(competitiveRankId) ? competitiveRankId : null;

  const addRoleIds = [];
  const removeRoleIds = [];

  for (const cr of roleMappings.communityRoles ?? []) {
    if (!cr.roleId) continue;
    if (selectedKeys.has(cr.key) && !currentSet.has(cr.roleId)) {
      addRoleIds.push(cr.roleId);
    } else if (!selectedKeys.has(cr.key) && currentSet.has(cr.roleId)) {
      removeRoleIds.push(cr.roleId);
    }
  }

  if (cleanRankId) {
    const rankDef = (roleMappings.competitiveRanks ?? []).find((r) => r.id === cleanRankId);
    if (rankDef?.roleId && !currentSet.has(rankDef.roleId)) {
      addRoleIds.push(rankDef.roleId);
    }
  }

  if (addRoleIds.length === 0 && removeRoleIds.length === 0) {
    // No Discord role mutations requested; refresh Firestore snapshot read-only
    return retryMemberRoleSyncAsOwner(env, { actorDiscordId, targetDiscordId }, deps);
  }

  return applyExplicitWebsiteRoleChanges(
    env,
    {
      actorDiscordId,
      targetDiscordId,
      addRoleIds,
      removeRoleIds,
      explicitCompetitiveRankId: cleanRankId
    },
    deps
  );
}

/**
 * Strictly read-only Discord -> Firestore refresh for owner inspection.
 * Never mutates Discord roles.
 */
export async function retryMemberRoleSyncAsOwner(env, { actorDiscordId, targetDiscordId }, deps = {}) {
  if (!env?.ownerDiscordId || actorDiscordId !== env.ownerDiscordId) {
    throw new Error('Forbidden: only ZENYTH_OWNER_DISCORD_ID may refresh role state.');
  }
  const refs = deps.refs || getGuildRefs(env.guildId);
  const fetchRolesFn = deps.fetchGuildRolesMap || fetchGuildRolesMap;
  const verifyMemberFn = deps.verifyGuildMemberWithBot || verifyGuildMemberWithBot;

  const snap = await refs.members.doc(targetDiscordId).get();
  if (!snap.exists) {
    throw new Error('Target member not found.');
  }
  const data = snap.data();

  const [rolesMap, mappingsSnap, liveMember] = await Promise.all([
    fetchRolesFn(env),
    refs.config.doc('roleMappings').get(),
    verifyMemberFn(env, targetDiscordId)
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
      id: data.calculatedRank?.id ?? 'unranked',
      name: data.calculatedRank?.name ?? 'Unranked',
      order: data.calculatedRank?.order ?? 0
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
        pendingClanRoleKeys: null,
        pendingCompetitiveRankId: null,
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
