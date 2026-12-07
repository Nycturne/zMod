import { Field } from './firebase.js';
import {
  DEFAULT_BASE_RANK_TIER,
  validateRankTier
} from './schema.js';
import { mergeConfigSection, sanitizeConfigPatch } from './config-utils.js';
import { defaultRoleMappings, resolveRoleMappingsWithGuild } from './role-mappings.js';

export { mergeConfigSection, sanitizeConfigPatch };

/**
 * Read a guild config section ('general' | 'xp' | 'automod') merged with defaults.
 */
export async function getGuildConfig(store, section) {
  const snap = await store.config.doc(section).get();
  return mergeConfigSection(section, snap.exists ? snap.data() : null);
}

/**
 * Read all three config sections ('general', 'xp', 'automod') in parallel.
 */
export async function getAllGuildConfigs(store) {
  const [general, xp, automod, features, website, rewards] = await Promise.all([
    getGuildConfig(store, 'general'),
    getGuildConfig(store, 'xp'),
    getGuildConfig(store, 'automod'),
    getGuildConfig(store, 'features'),
    getGuildConfig(store, 'website'),
    getGuildConfig(store, 'rewards')
  ]);
  return { general, xp, automod, features, website, rewards };
}

/**
 * Update a guild config section in Firestore.
 */
export async function updateGuildConfig(store, section, patch) {
  const clean = sanitizeConfigPatch(section, patch);
  if (Object.keys(clean).length === 0) {
    throw new Error('No valid configuration fields supplied.');
  }
  await store.config.doc(section).set(
    {
      ...clean,
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );
  return getGuildConfig(store, section);
}

/**
 * List configurable rank tiers from Firestore ordered ascending by `order`.
 */
export async function listRankTiers(store) {
  const snap = await store.rankTiers.orderBy('order', 'asc').get();
  if (snap.empty) {
    return [{ ...DEFAULT_BASE_RANK_TIER }];
  }
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

/**
 * Create or update a configurable rank tier in Firestore.
 */
export async function upsertRankTier(store, rawTier) {
  const tier = validateRankTier(rawTier);
  await store.rankTiers.doc(tier.id).set(
    {
      ...tier,
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );
  return tier;
}

/**
 * Delete a rank tier from Firestore, preventing removal of the last remaining tier.
 */
export async function deleteRankTier(store, tierId) {
  const current = await listRankTiers(store);
  if (current.length <= 1 && current.some((t) => t.id === tierId)) {
    throw new Error('Cannot delete the only remaining rank tier.');
  }
  await store.rankTiers.doc(tierId).delete();
}

/**
 * Persist a structured audit log entry in guilds/{guildId}/logs.
 */
export async function writeAuditLog(store, entry) {
  const { category, action, actorId = null, targetId = null, details = {} } = entry;
  if (!category || !action) {
    throw new Error('Audit log requires category and action.');
  }
  const ref = store.logs.doc();
  await ref.set({
    id: ref.id,
    category,
    action,
    actorId,
    targetId,
    details,
    createdAt: Field.serverTimestamp()
  });
  return ref.id;
}

/**
 * Load configured Zenyth community and competitive role mappings from Firestore.
 */
export async function getRoleMappings(store) {
  const snap = await store.config.doc('roleMappings').get();
  if (!snap.exists) {
    return defaultRoleMappings();
  }
  return resolveRoleMappingsWithGuild(snap.data(), []);
}

/**
 * Persist Zenyth role mappings in guilds/{guildId}/config/roleMappings.
 */
export async function saveRoleMappings(store, mappings) {
  const normalized = resolveRoleMappingsWithGuild(mappings, []);
  await store.config.doc('roleMappings').set(
    {
      ...normalized,
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );
  return normalized;
}
