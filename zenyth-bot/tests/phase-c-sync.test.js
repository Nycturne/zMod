import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';

import { loadBotEnv } from '../src/config/env.js';
import {
  isAdminMember,
  isLeaderMember,
  isStaffMember,
  validateModerationTarget
} from '../src/middleware/permissions.js';
import {
  buildMemberSyncPayload,
  markMemberLeft,
  syncMember
} from '../src/services/memberSyncService.js';
import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';

function createMockStore() {
  const collections = new Map();
  const getCol = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const makeDocRef = (colName, id) => ({
    id,
    _col: colName,
    async get() {
      const data = getCol(colName).get(id);
      return {
        exists: data !== undefined,
        id,
        data: () => (data ? { ...data } : undefined),
        get: (field) => (data ? data[field] : undefined)
      };
    },
    async set(data, opts = {}) {
      const col = getCol(colName);
      const prev = opts.merge ? col.get(id) ?? {} : {};
      col.set(id, { ...prev, ...data });
    },
    async update(data) {
      const col = getCol(colName);
      if (!col.has(id)) throw new Error('Doc missing');
      col.set(id, { ...col.get(id), ...data });
    }
  });

  const makeCollection = (name) => ({
    doc: (id = `auto_${Date.now()}`) => makeDocRef(name, id),
    async get() {
      return { empty: getCol(name).size === 0, docs: [] };
    }
  });

  return {
    _collections: collections,
    members: makeCollection('members'),
    activity: makeCollection('activity'),
    logs: makeCollection('logs'),
    db: {
      async runTransaction(fn) {
        const tx = {
          get: (ref) => ref.get(),
          set: (ref, data, opts) => ref.set(data, opts),
          update: (ref, data) => ref.update(data)
        };
        return fn(tx);
      }
    }
  };
}

function makeFakeMember(overrides = {}) {
  const roleMap = new Map([
    ['1527208292844179617', { id: '1527208292844179617', position: 0 }],
    ['222222222222222222', { id: '222222222222222222', position: 5 }]
  ]);
  return {
    id: overrides.id ?? '111111111111111111',
    guild: { id: '1527208292844179617', ownerId: '999999999999999999' },
    joinedAt: new Date('2026-01-15T10:00:00Z'),
    user: {
      id: overrides.id ?? '111111111111111111',
      bot: overrides.bot ?? false,
      username: overrides.username ?? 'zenyth_player',
      globalName: overrides.globalName ?? 'Zenyth Player',
      avatar: overrides.avatar ?? 'avatar_hash_1',
      displayAvatarURL: () => 'https://cdn.discordapp.com/avatars/111111111111111111/avatar_hash_1.png'
    },
    roles: {
      cache: roleMap,
      highest: { position: overrides.highestPos ?? 5 }
    },
    permissions: {
      has: (flag) => Boolean(overrides.adminPerm && flag === PermissionFlagsBits.Administrator)
    },
    bannable: overrides.bannable ?? true,
    kickable: overrides.kickable ?? true,
    moderatable: overrides.moderatable ?? true
  };
}

test('loadBotEnv validates required variables and parses snowflakes', () => {
  assert.throws(
    () => loadBotEnv({ DISCORD_TOKEN: 'tok' }),
    /Missing required environment variable/
  );
  assert.throws(
    () =>
      loadBotEnv({
        DISCORD_TOKEN: 'tok',
        DISCORD_CLIENT_ID: 'bad',
        DISCORD_GUILD_ID: '1527208292844179617',
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'e@p.iam.gserviceaccount.com',
        FIREBASE_PRIVATE_KEY: 'k'
      }),
    /DISCORD_CLIENT_ID/
  );

  const env = loadBotEnv({
    DISCORD_TOKEN: 'tok',
    DISCORD_CLIENT_ID: '1579184050009022466',
    DISCORD_GUILD_ID: '1527208292844179617',
    FIREBASE_PROJECT_ID: 'zmod-7a894',
    FIREBASE_CLIENT_EMAIL: 'svc@zmod.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'key',
    ADMIN_ROLE_IDS: '222222222222222222, invalid, 333333333333333333'
  });
  assert.deepEqual(env.bootstrapGeneral.adminRoleIds, ['222222222222222222', '333333333333333333']);
});

test('permissions middleware enforces role checks and moderation hierarchy', () => {
  const cfg = { adminRoleIds: ['222222222222222222'], leaderRoleIds: [], staffRoleIds: [] };
  const adminMember = makeFakeMember({ id: '111111111111111111', highestPos: 10 });
  const targetHigher = makeFakeMember({ id: '444444444444444444', highestPos: 12 });
  const targetLower = makeFakeMember({ id: '555555555555555555', highestPos: 3 });
  const botMember = makeFakeMember({ id: '777777777777777777', highestPos: 8 });
  const ownerMember = makeFakeMember({ id: '999999999999999999', highestPos: 1 });
  const guild = { ownerId: '999999999999999999' };

  assert.equal(isAdminMember(adminMember, cfg), true);
  assert.equal(isLeaderMember(adminMember, cfg), true);
  assert.equal(isStaffMember(adminMember, cfg), true);

  assert.equal(validateModerationTarget({ guild, actor: adminMember, target: adminMember, botMember, action: 'ban' }).ok, false);
  assert.equal(validateModerationTarget({ guild, actor: adminMember, target: botMember, botMember, action: 'ban' }).ok, false);
  assert.equal(validateModerationTarget({ guild, actor: adminMember, target: ownerMember, botMember, action: 'ban' }).ok, false);
  assert.equal(validateModerationTarget({ guild, actor: adminMember, target: targetHigher, botMember, action: 'ban' }).ok, false);
  assert.equal(validateModerationTarget({ guild, actor: adminMember, target: targetLower, botMember, action: 'ban' }).ok, true);
});

test('buildMemberSyncPayload preserves competitive stats and updates username/avatar/roles', () => {
  const member = makeFakeMember({ username: 'new_name', avatar: 'new_hash' });
  const tiers = [
    { id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0 },
    { id: 'tier_1', name: 'Division I', order: 1, minElo: 1200, minXp: 300 }
  ];
  const existing = {
    elo: 1350,
    xp: 450,
    points: 40,
    wins: 4,
    losses: 1,
    draws: 0,
    matchesPlayed: 5,
    joinedAt: '2025-11-01T00:00:00Z'
  };

  const payload = buildMemberSyncPayload(member, existing, tiers, 1000);
  assert.equal(payload.username, 'new_name');
  assert.equal(payload.avatar, 'new_hash');
  assert.deepEqual(payload.roles, ['222222222222222222']);
  assert.equal(payload.elo, 1350);
  assert.equal(payload.wins, 4);
  assert.equal(payload.clanRankId, 'tier_1');
  assert.equal(payload.joinedAt, '2025-11-01T00:00:00Z');
});

test('syncMember preserves existing activity.messageCount and markMemberLeft keeps stats', async () => {
  const store = createMockStore();
  const context = {
    store,
    client: null,
    configManager: {
      async getState() {
        return {
          general: {},
          xp: { startingElo: 1000, levelXpBase: 100 },
          rankTiers: [{ id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0 }]
        };
      }
    }
  };

  const member = makeFakeMember({ username: 'alpha_user' });
  await syncMember(context, member);

  // Simulate accumulated message activity between restarts
  await store.activity.doc(member.id).set({ messageCount: 42, messageXp: 210 }, { merge: true });
  await store.members.doc(member.id).set({ xp: 210, elo: 1120, wins: 2, matchesPlayed: 2 }, { merge: true });

  // Update username and re-sync (simulating GuildMemberUpdate or bot restart)
  const updatedMember = makeFakeMember({ username: 'alpha_renamed' });
  await syncMember(context, updatedMember);

  const activityAfter = (await store.activity.doc(member.id).get()).data();
  const memberAfter = (await store.members.doc(member.id).get()).data();

  assert.equal(activityAfter.messageCount, 42);
  assert.equal(activityAfter.messageXp, 210);
  assert.equal(memberAfter.username, 'alpha_renamed');
  assert.equal(memberAfter.elo, 1120);
  assert.equal(memberAfter.wins, 2);

  await markMemberLeft(context, updatedMember);
  const memberLeft = (await store.members.doc(member.id).get()).data();
  assert.equal(memberLeft.isMember, false);
  assert.equal(memberLeft.elo, 1120);
  assert.equal(memberLeft.matchesPlayed, 2);
});

test('command registry loads valid unique slash command payloads', () => {
  const registry = buildCommandRegistry();
  const payloads = getCommandPayloads(registry);
  assert.ok(payloads.length >= 1);
  assert.equal(payloads.some((cmd) => cmd.name === 'ping'), true);
});
