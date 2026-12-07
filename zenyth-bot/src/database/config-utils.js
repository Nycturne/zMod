import { DEFAULT_CONFIG } from './schema.js';

export const ALLOWED_CONFIG_SECTIONS = new Set(['general', 'xp', 'automod', 'features', 'website', 'rewards']);

/**
 * Merge a Firestore config section with defaults so callers always receive complete settings.
 * @param {'general'|'xp'|'automod'} section
 * @param {object|undefined|null} rawData
 */
export function mergeConfigSection(section, rawData) {
  if (!ALLOWED_CONFIG_SECTIONS.has(section)) {
    throw new Error(`Unsupported config section: ${String(section)}`);
  }
  const defaults = DEFAULT_CONFIG[section];
  if (!rawData || typeof rawData !== 'object') {
    return { ...defaults };
  }
  return { ...defaults, ...rawData };
}

/**
 * Filter a config update payload to known keys for the target section.
 * @param {'general'|'xp'|'automod'} section
 * @param {object} patch
 */
export function sanitizeConfigPatch(section, patch) {
  if (!ALLOWED_CONFIG_SECTIONS.has(section)) {
    throw new Error(`Unsupported config section: ${String(section)}`);
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Config patch must be a plain object.');
  }
  const allowedKeys = Object.keys(DEFAULT_CONFIG[section]);
  const clean = {};
  for (const key of allowedKeys) {
    if (Object.hasOwn(patch, key) && patch[key] !== undefined) {
      clean[key] = patch[key];
    }
  }
  return clean;
}
