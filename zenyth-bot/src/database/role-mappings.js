import { DEFAULT_BASE_RANK_TIER, resolveRankTier } from './schema.js';

/**
 * Canonical Zenyth community/administrative display roles.
 * Strictly for display and roster categorization — NEVER for website owner/admin privileges.
 */
export const COMMUNITY_ROLE_DEFINITIONS = Object.freeze([
  { id: 'manager', key: 'manager', name: 'Manager', roleId: null },
  { id: 'server_staff', key: 'server_staff', name: 'Server Staff', roleId: null },
  { id: 'server_booster', key: 'server_booster', name: 'Server Booster', roleId: null },
  { id: 'recruiter', key: 'recruiter', name: 'Recruiter', roleId: null },
  { id: 'evaluator', key: 'evaluator', name: 'Evaluator', roleId: null }
]);

/**
 * Canonical Zenyth competitive rank display tiers (ascending order 1..7).
 * ELO/XP thresholds remain configurable in Firestore rankTiers.
 */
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

/**
 * Merge stored Firestore roleMappings with canonical definitions and auto-bind
 * any matching guild roles by exact name when roleId is not yet configured.
 */
export function resolveRoleMappingsWithGuild(stored = null, guildRoles = []) {
  const base = defaultRoleMappings();
  const storedCommunity = new Map((stored?.communityRoles ?? []).map((r) => [r.key || r.id, r]));
  const storedCompetitive = new Map((stored?.competitiveRanks ?? []).map((r) => [r.id || r.key, r]));

  const guildById = new Map();
  const guildByName = new Map();
  for (const role of guildRoles) {
    if (!role?.id) continue;
    guildById.set(role.id, role);
    if (role.name) guildByName.set(normalizeName(role.name), role);
  }

  const communityRoles = base.communityRoles.map((def) => {
    const prev = storedCommunity.get(def.key) ?? {};
    const validPrevId = prev.roleId && (guildById.size === 0 || guildById.has(prev.roleId)) ? prev.roleId : null;
    const matchedByName = !validPrevId ? guildByName.get(normalizeName(def.name))?.id ?? null : null;
    return {
      ...def,
      roleId: validPrevId || matchedByName || null
    };
  });

  const competitiveRanks = base.competitiveRanks.map((def) => {
    const prev = storedCompetitive.get(def.id) ?? {};
    const validPrevId = prev.roleId && (guildById.size === 0 || guildById.has(prev.roleId)) ? prev.roleId : null;
    const matchedByName = !validPrevId ? guildByName.get(normalizeName(def.name))?.id ?? null : null;
    return {
      ...def,
      roleId: validPrevId || matchedByName || null
    };
  });

  return { communityRoles, competitiveRanks };
}

/**
 * Match a member's actual Discord role IDs against Zenyth role mappings and rank tiers.
 * Never assigns or derives website owner or admin permissions.
 */
export function matchMemberRoles({
  discordRoleIds = [],
  discordRoleNamesById = null,
  roleMappings = defaultRoleMappings(),
  rankTiers = [DEFAULT_BASE_RANK_TIER],
  elo = 1000,
  xp = 0
}) {
  const uniqueDiscordRoles = [...new Set((discordRoleIds ?? []).filter(Boolean))];
  const roleSet = new Set(uniqueDiscordRoles);

  const hasMappedRole = (def) => {
    if (def.roleId && roleSet.has(def.roleId)) return true;
    if (discordRoleNamesById) {
      const targetNorm = normalizeName(def.name);
      for (const id of uniqueDiscordRoles) {
        const name = discordRoleNamesById instanceof Map ? discordRoleNamesById.get(id) : discordRoleNamesById[id];
        if (name && normalizeName(name) === targetNorm) return true;
      }
    }
    return false;
  };

  const clanRoles = (roleMappings.communityRoles ?? [])
    .filter((def) => hasMappedRole(def))
    .map((def) => ({
      id: def.id,
      key: def.key,
      name: def.name,
      roleId: def.roleId ?? null
    }));

  const matchedCompetitive = (roleMappings.competitiveRanks ?? [])
    .filter((def) => hasMappedRole(def))
    .sort((a, b) => (b.order ?? 0) - (a.order ?? 0));

  let competitiveRank;
  if (matchedCompetitive.length > 0) {
    const top = matchedCompetitive[0];
    competitiveRank = {
      id: top.id,
      name: top.name,
      order: top.order,
      roleId: top.roleId ?? null,
      source: 'discord_role'
    };
  } else {
    const tier = resolveRankTier(rankTiers, elo, xp);
    competitiveRank = {
      id: tier.id,
      name: tier.name,
      order: tier.order ?? 0,
      roleId: tier.roleId ?? null,
      source: 'elo_xp'
    };
  }

  return {
    discordRoles: uniqueDiscordRoles,
    clanRoles,
    competitiveRank
  };
}

/**
 * Compute minimal Discord role ID updates for owner dashboard assignments while
 * preserving all unrelated Discord roles and administrative permissions.
 */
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

  // Preserve every unrelated Discord role (e.g. server permissions, admin, custom badges)
  const preserved = (currentDiscordRoleIds ?? []).filter((id) => !managedRoleIds.has(id));
  const nextSet = new Set(preserved);

  const selectedCommunityKeys = new Set(targetClanRoleKeys ?? []);
  for (const def of communityList) {
    if (selectedCommunityKeys.has(def.key) && def.roleId) {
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

  return {
    nextRoleIds,
    changed
  };
}
