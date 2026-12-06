export const COMMUNITY_ROLE_DEFINITIONS = Object.freeze([
  { id: 'manager', key: 'manager', name: 'Manager', roleId: null },
  { id: 'server_staff', key: 'server_staff', name: 'Server Staff', roleId: null },
  { id: 'server_booster', key: 'server_booster', name: 'Server Booster', roleId: null },
  { id: 'recruiter', key: 'recruiter', name: 'Recruiter', roleId: null },
  { id: 'evaluator', key: 'evaluator', name: 'Evaluator', roleId: null }
]);

export const COMPETITIVE_RANK_DEFINITIONS = Object.freeze([
  { id: 'd_rookie', key: 'd_rookie', name: '✦ D • Rookie', order: 1, roleId: null },
  { id: 'c_intermediate', key: 'c_intermediate', name: '✦ C • Intermediate', order: 2, roleId: null },
  { id: 'b_adept', key: 'b_adept', name: '✦ B • Adept', order: 3, roleId: null },
  { id: 'a_advanced', key: 'a_advanced', name: '✦ A • Advanced', order: 4, roleId: null },
  { id: 's_elite', key: 's_elite', name: '✦ S • Elite', order: 5, roleId: null },
  { id: 'ss_master', key: 'ss_master', name: '✦ SS • Master', order: 6, roleId: null },
  { id: 'sss_grandmaster', key: 'sss_grandmaster', name: '✦ SSS • Grandmaster', order: 7, roleId: null }
]);

export function defaultRoleMappings() {
  return {
    communityRoles: COMMUNITY_ROLE_DEFINITIONS.map((r) => ({ ...r })),
    competitiveRanks: COMPETITIVE_RANK_DEFINITIONS.map((r) => ({ ...r }))
  };
}

function normalizeName(name) {
  return String(name ?? '').trim().toLowerCase();
}

export function resolveRoleMappingsWithMap(stored = null, rolesMap = null) {
  const base = defaultRoleMappings();
  const storedCommunity = new Map((stored?.communityRoles ?? []).map((r) => [r.key || r.id, r]));
  const storedCompetitive = new Map((stored?.competitiveRanks ?? []).map((r) => [r.id || r.key, r]));

  const byName = new Map();
  if (rolesMap instanceof Map) {
    for (const role of rolesMap.values()) {
      if (role?.name) byName.set(normalizeName(role.name), role.id);
    }
  }

  const communityRoles = base.communityRoles.map((def) => {
    const prev = storedCommunity.get(def.key) ?? {};
    const prevId = prev.roleId && (!(rolesMap instanceof Map) || rolesMap.size === 0 || rolesMap.has(prev.roleId))
      ? prev.roleId
      : null;
    return {
      ...def,
      roleId: prevId || byName.get(normalizeName(def.name)) || null
    };
  });

  const competitiveRanks = base.competitiveRanks.map((def) => {
    const prev = storedCompetitive.get(def.id) ?? {};
    const prevId = prev.roleId && (!(rolesMap instanceof Map) || rolesMap.size === 0 || rolesMap.has(prev.roleId))
      ? prev.roleId
      : null;
    return {
      ...def,
      roleId: prevId || byName.get(normalizeName(def.name)) || null
    };
  });

  return { communityRoles, competitiveRanks };
}

export function matchMemberRoles({
  discordRoleIds = [],
  rolesMap = null,
  roleMappings = defaultRoleMappings(),
  fallbackRank = { id: 'unranked', name: 'Unranked', order: 0, roleId: null }
}) {
  const uniqueDiscordRoles = [...new Set((discordRoleIds ?? []).filter(Boolean))];
  const roleSet = new Set(uniqueDiscordRoles);

  const hasRole = (def) => {
    if (def.roleId && roleSet.has(def.roleId)) return true;
    if (rolesMap instanceof Map) {
      const target = normalizeName(def.name);
      for (const id of uniqueDiscordRoles) {
        const role = rolesMap.get(id);
        if (role?.name && normalizeName(role.name) === target) return true;
      }
    }
    return false;
  };

  const clanRoles = (roleMappings.communityRoles ?? [])
    .filter((def) => hasRole(def))
    .map((def) => ({
      id: def.id,
      key: def.key,
      name: def.name,
      roleId: def.roleId ?? null
    }));

  const matchedCompetitive = (roleMappings.competitiveRanks ?? [])
    .filter((def) => hasRole(def))
    .sort((a, b) => (b.order ?? 0) - (a.order ?? 0));

  const competitiveRank = matchedCompetitive.length > 0
    ? {
        id: matchedCompetitive[0].id,
        name: matchedCompetitive[0].name,
        order: matchedCompetitive[0].order,
        roleId: matchedCompetitive[0].roleId ?? null,
        source: 'discord_role'
      }
    : {
        id: fallbackRank.id || 'unranked',
        name: fallbackRank.name || 'Unranked',
        order: Number(fallbackRank.order) || 0,
        roleId: fallbackRank.roleId ?? null,
        source: 'elo_xp'
      };

  return {
    discordRoles: uniqueDiscordRoles,
    clanRoles,
    competitiveRank
  };
}

export function computeTwoWayDiscordRoleUpdate({
  currentDiscordRoleIds = [],
  targetClanRoleKeys = [],
  targetCompetitiveRankId = null,
  roleMappings = defaultRoleMappings()
}) {
  const communityList = roleMappings.communityRoles ?? [];
  const competitiveList = roleMappings.competitiveRanks ?? [];

  const managedRoleIds = new Set(
    [...communityList, ...competitiveList].map((r) => r.roleId).filter(Boolean)
  );

  // Always preserve unrelated Discord roles and administrative permissions
  const preserved = (currentDiscordRoleIds ?? []).filter((id) => !managedRoleIds.has(id));
  const nextSet = new Set(preserved);

  const selectedKeys = new Set(targetClanRoleKeys ?? []);
  for (const def of communityList) {
    if (selectedKeys.has(def.key) && def.roleId) {
      nextSet.add(def.roleId);
    }
  }

  if (targetCompetitiveRankId) {
    const comp = competitiveList.find(
      (r) => r.id === targetCompetitiveRankId || r.key === targetCompetitiveRankId
    );
    if (comp?.roleId) {
      nextSet.add(comp.roleId);
    }
  }

  const nextRoleIds = [...nextSet];
  const currentSet = new Set(currentDiscordRoleIds ?? []);
  const changed =
    nextRoleIds.length !== currentSet.size || nextRoleIds.some((id) => !currentSet.has(id));

  return { nextRoleIds, changed };
}
