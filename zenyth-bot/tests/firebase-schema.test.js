import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COLLECTIONS,
  DEFAULT_BASE_RANK_TIER,
  DEFAULT_CONFIG,
  GUILD_SUBCOLLECTIONS,
  computeLevelFromXp,
  guildPaths,
  isValidSnowflake,
  resolveRankTier,
  validateRankTier
} from '../src/database/schema.js';
import {
  mergeConfigSection,
  sanitizeConfigPatch
} from '../src/database/config-utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

test('all 14 required Firestore collections are defined', () => {
  const expected = [
    'guilds',
    'members',
    'matches',
    'rankTiers',
    'activity',
    'config',
    'giveaways',
    'events',
    'tickets',
    'moderation',
    'logs',
    'suggestions',
    'polls',
    'sessions'
  ];
  assert.deepEqual(Object.values(COLLECTIONS).sort(), [...expected].sort());
  assert.equal(GUILD_SUBCOLLECTIONS.length, 13);
});

test('guildPaths validates Discord guild ID and builds guild-scoped paths', () => {
  assert.throws(() => guildPaths('not-a-snowflake'), /Invalid Discord guild ID/);
  const paths = guildPaths('123456789012345678');
  assert.equal(paths.root, 'guilds/123456789012345678');
  assert.equal(paths.members, 'guilds/123456789012345678/members');
  assert.equal(paths.tickets, 'guilds/123456789012345678/tickets');
  assert.equal(paths.sessions, 'guilds/123456789012345678/sessions');
});

test('isValidSnowflake accepts 17-20 digit snowflakes and rejects invalid inputs', () => {
  assert.equal(isValidSnowflake('12345678901234567'), true);
  assert.equal(isValidSnowflake('12345678901234567890'), true);
  assert.equal(isValidSnowflake('1234567890123456'), false);
  assert.equal(isValidSnowflake('abc123456789012345'), false);
  assert.equal(isValidSnowflake(null), false);
});

test('validateRankTier validates configurable Firestore rank tiers', () => {
  const valid = validateRankTier({
    id: 'tier_1',
    name: 'Contender',
    order: 1,
    minElo: 1100,
    minXp: 300,
    roleId: '123456789012345678'
  });
  assert.equal(valid.id, 'tier_1');
  assert.equal(valid.roleId, '123456789012345678');

  assert.throws(() => validateRankTier({ id: 'BAD ID!', name: 'X', order: 1, minElo: 0, minXp: 0 }));
  assert.throws(() => validateRankTier({ id: 't1', name: 'X', order: -1, minElo: 0, minXp: 0 }));
  assert.throws(() => validateRankTier({ id: 't1', name: 'X', order: 1, minElo: 100, minXp: 10, roleId: 'bad' }));
});

test('resolveRankTier requires BOTH minElo and minXp thresholds', () => {
  const configuredTiers = [
    DEFAULT_BASE_RANK_TIER,
    { id: 'tier_1', name: 'Tier 1', order: 1, minElo: 1100, minXp: 200, roleId: null },
    { id: 'tier_2', name: 'Tier 2', order: 2, minElo: 1300, minXp: 500, roleId: null }
  ];

  // High ELO, insufficient XP -> stays Unranked
  assert.equal(resolveRankTier(configuredTiers, 1500, 100).id, 'unranked');
  // High XP, insufficient ELO -> stays Unranked
  assert.equal(resolveRankTier(configuredTiers, 1050, 900).id, 'unranked');
  // Meets Tier 1 on both, misses Tier 2 on XP -> Tier 1
  assert.equal(resolveRankTier(configuredTiers, 1400, 499).id, 'tier_1');
  // Meets Tier 2 on both -> Tier 2
  assert.equal(resolveRankTier(configuredTiers, 1300, 500).id, 'tier_2');
});

test('computeLevelFromXp calculates deterministic levels', () => {
  assert.equal(computeLevelFromXp(0, 100), 0);
  assert.equal(computeLevelFromXp(99, 100), 0);
  assert.equal(computeLevelFromXp(100, 100), 1);
  assert.equal(computeLevelFromXp(400, 100), 2);
});

test('DEFAULT_CONFIG includes general, xp, and automod defaults', () => {
  assert.equal(DEFAULT_CONFIG.xp.eloKFactor, 32);
  assert.equal(DEFAULT_CONFIG.xp.messageCooldownSeconds, 60);
  assert.equal(DEFAULT_CONFIG.automod.enabled, true);
});

test('firebase.json, firestore.rules, and firestore.indexes.json are valid and complete', () => {
  const rootConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'firebase.json'), 'utf8'));
  const rulesPath = path.join(repoRoot, rootConfig.firestore.rules);
  const indexesPath = path.join(repoRoot, rootConfig.firestore.indexes);

  assert.equal(fs.existsSync(rulesPath), true);
  assert.equal(fs.existsSync(indexesPath), true);

  const rulesContent = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rulesContent, /allow read, write: if false;/);

  const indexData = JSON.parse(fs.readFileSync(indexesPath, 'utf8'));
  assert.ok(Array.isArray(indexData.indexes) && indexData.indexes.length >= 18);

  const signatures = new Set();
  for (const idx of indexData.indexes) {
    assert.equal(idx.queryScope, 'COLLECTION');
    const sig = `${idx.collectionGroup}:${idx.fields.map((f) => `${f.fieldPath}:${f.order}`).join(',')}`;
    assert.equal(signatures.has(sig), false, `Duplicate index detected: ${sig}`);
    signatures.add(sig);
  }

  // Verify previously missing critical indexes are present
  assert.equal(signatures.has('tickets:ownerId:ASCENDING,status:ASCENDING'), true);
  assert.equal(signatures.has('matches:player1Id:ASCENDING,createdAt:DESCENDING'), true);
  assert.equal(signatures.has('matches:player2Id:ASCENDING,createdAt:DESCENDING'), true);
  assert.equal(signatures.has('sessions:discordId:ASCENDING,expiresAt:DESCENDING'), true);
});

test('mergeConfigSection and sanitizeConfigPatch enforce valid config keys and defaults', () => {
  const merged = mergeConfigSection('xp', { messageXpAmount: 12 });
  assert.equal(merged.messageXpAmount, 12);
  assert.equal(merged.eloKFactor, 32);

  assert.throws(() => mergeConfigSection('unknown', {}), /Unsupported config section/);

  const sanitized = sanitizeConfigPatch('automod', {
    blockInvites: true,
    blockedWords: ['spam'],
    unexpectedKey: 'drop-me',
    ignoredUndefined: undefined
  });
  assert.deepEqual(sanitized, { blockInvites: true, blockedWords: ['spam'] });
  assert.throws(() => sanitizeConfigPatch('automod', ['bad']), /plain object/);
});
