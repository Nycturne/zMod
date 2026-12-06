import { getAllGuildConfigs, getRoleMappings, listRankTiers } from '../database/repositories.js';

const CACHE_TTL_MS = 15_000;

/**
 * Create a short-TTL cached loader for Firestore guild config and rankTiers,
 * merging optional .env bootstrap values when Firestore fields are empty.
 */
export function createGuildConfigManager(store, bootstrapGeneral = {}) {
  let cached = null;
  let expiresAt = 0;

  function mergeBootstrapGeneral(firestoreGeneral) {
    const merged = { ...firestoreGeneral };
    const arrayKeys = ['adminRoleIds', 'leaderRoleIds', 'staffRoleIds'];
    for (const key of arrayKeys) {
      if ((!Array.isArray(merged[key]) || merged[key].length === 0) && Array.isArray(bootstrapGeneral[key]) && bootstrapGeneral[key].length > 0) {
        merged[key] = [...bootstrapGeneral[key]];
      }
    }
    const scalarKeys = [
      'autoMemberRoleId',
      'welcomeChannelId',
      'goodbyeChannelId',
      'logChannelId',
      'ticketCategoryId',
      'eventChannelId',
      'suggestionChannelId'
    ];
    for (const key of scalarKeys) {
      if (!merged[key] && bootstrapGeneral[key]) {
        merged[key] = bootstrapGeneral[key];
      }
    }
    return merged;
  }

  async function getState(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && cached && now < expiresAt) {
      return cached;
    }
    const [configs, rankTiers, roleMappings] = await Promise.all([
      getAllGuildConfigs(store),
      listRankTiers(store),
      getRoleMappings(store)
    ]);
    cached = {
      general: mergeBootstrapGeneral(configs.general),
      xp: configs.xp,
      automod: configs.automod,
      features: configs.features,
      website: configs.website,
      rankTiers,
      roleMappings
    };
    expiresAt = now + CACHE_TTL_MS;
    return cached;
  }

  function invalidate() {
    cached = null;
    expiresAt = 0;
  }

  return {
    getState,
    invalidate
  };
}
