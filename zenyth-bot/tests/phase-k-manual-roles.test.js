import test from 'node:test';
import assert from 'node:assert/strict';
import { Events, PermissionFlagsBits } from 'discord.js';

import {
  assignAutoMemberRole,
  retryPendingRoleSyncs,
  syncAllGuildMembers,
  syncMember
} from '../src/services/memberSyncService.js';
import { awardMemberXp, awardMessageXp } from '../src/services/xpService.js';
import { record1v1Match } from '../src/services/matchService.js';
import { registerGuildMemberAddEvent } from '../src/events/guildMemberAdd.js';
import { registerGuildMemberUpdateEvent } from '../src/events/guildMemberUpdate.js';
import { runScheduledSweep } from '../src/schedulers/taskScheduler.js';

function createPolicyMockStore(initial = {}) {
  const collections = new Map();
  let seq = 0;

  function colMap(name) {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  }
  for (const [k, docs] of Object.entries(initial)) {
    const m = colMap(k);
    for (const [id, data] of Object.entries(docs)) m.set(id, structuredClone(data));
  }
  function makeSnap(id, data, ref) {
    return {
      id,
      ref,
      exists: data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
      get: (f) => (data ? data[f] : undefined)
    };
  }
  function makeCol(name) {
    const m = colMap(name);
    const makeRef = (id) => ({
      id,
      async get() { return makeSnap(id, m.get(id), this); },
      async set(v, opts = {}) {
        const cur = m.get(id) ?? {};
        m.set(id, opts.merge ? { ...cur, ...structuredClone(v) } : structuredClone(v));
      },
      async update(v) {
        const cur = m.get(id);
        if (!cur) throw new Error(`Missing ${name}/${id}`);
        m.set(id, { ...cur, ...structuredClone(v) });
      },
      async delete() { m.delete(id); }
    });
    const runQ = (filters = []) => ({
      where(f, op, v) { return runQ([...filters, { f, op, v }]); },
      limit(n) { return runQ(filters); },
      async get() {
        let rows = [...m.entries()].map(([id, data]) => ({ id, data }));
        for (const q of filters) {
          rows = rows.filter(({ data }) => (q.op === '==' ? data[q.f] === q.v : true));
        }
        const docs = rows.map(({ id, data }) => makeSnap(id, data, makeRef(id)));
        return { empty: docs.length === 0, docs };
      }
    });
    return {
      doc: (id = `log_${++seq}`) => makeRef(id),
      where: (f, op, v) => runQ([{ f, op, v }]),
      get: () => runQ([]).get()
    };
  }

  return {
    guildId: '1527208292844179617',
    members: makeCol('members'),
    activity: makeCol('activity'),
    matches: makeCol('matches'),
    giveaways: makeCol('giveaways'),
    events: makeCol('events'),
    polls: makeCol('polls'),
    sessions: makeCol('sessions'),
    logs: makeCol('logs'),
    config: makeCol('config'),
    db: {
      async runTransaction(fn) {
        return fn({ get: (r) => r.get(), set: (r, v, o) => r.set(v, o), update: (r, v) => r.update(v) });
      }
    }
  };
}

function makeFakeGuildMember(id, username, roleEntries, guild, roleMutationsLog) {
  const roleCache = new Map(roleEntries.map((r) => [r.id, r]));
  return {
    id,
    user: { id, username, bot: false, globalName: username, avatar: null, displayAvatarURL: () => 'https://cdn.example/a.png' },
    guild,
    joinedAt: new Date(),
    roles: {
      cache: roleCache,
      async add(r) {
        roleMutationsLog.push({ op: 'add', userId: id, role: r });
        const rid = typeof r === 'string' ? r : r.id;
        roleCache.set(rid, { id: rid, name: rid });
      },
      async remove(r) {
        roleMutationsLog.push({ op: 'remove', userId: id, role: r });
        const ids = Array.isArray(r) ? r : [r];
        for (const rid of ids) roleCache.delete(rid);
      }
    }
  };
}

function makePolicyContext(store, overrides = {}) {
  return {
    env: { guildId: store.guildId },
    store,
    configManager: {
      invalidate() {},
      async getState() {
        return {
          general: { autoMemberRoleId: 'role_auto' },
          xp: {
            messageXpAmount: 50,
            messageCooldownSeconds: 1,
            matchWinXp: 100,
            matchLossXp: 20,
            matchDrawXp: 30,
            defaultWinPoints: 10,
            defaultDrawPoints: 5,
            eloKFactor: 32,
            startingElo: 1000,
            minElo: 100,
            levelXpBase: 100
          },
          features: { xpEnabled: true },
          rankTiers: [
            { id: 'd_rookie', name: '✦ D • Rookie', order: 1, minElo: 0, minXp: 0, roleId: 'role_d' },
            { id: 'b_adept', name: '✦ B • Adept', order: 3, minElo: 1100, minXp: 100, roleId: 'role_b' },
            { id: 'a_advanced', name: '✦ A • Advanced', order: 4, minElo: 1300, minXp: 200, roleId: 'role_a' },
            { id: 's_elite', name: '✦ S • Elite', order: 5, minElo: 1400, minXp: 300, roleId: 'role_s' }
          ],
          roleMappings: {
            communityRoles: [],
            competitiveRanks: [
              { id: 'd_rookie', key: 'd_rookie', name: '✦ D • Rookie', order: 1, roleId: 'role_d' },
              { id: 'b_adept', key: 'b_adept', name: '✦ B • Adept', order: 3, roleId: 'role_b' },
              { id: 'a_advanced', key: 'a_advanced', name: '✦ A • Advanced', order: 4, roleId: 'role_a' },
              { id: 's_elite', key: 's_elite', name: '✦ S • Elite', order: 5, roleId: 'role_s' }
            ]
          },
          ...overrides
        };
      }
    }
  };
}

test('Cases 1, 2, 3: ELO gain, XP gain, and match results calculate rank suggestions WITHOUT changing Discord roles', async () => {
  const roleMutations = [];
  const guildRoles = new Map([
    ['role_a', { id: 'role_a', name: '✦ A • Advanced', position: 4, managed: false }],
    ['role_s', { id: 'role_s', name: '✦ S • Elite', position: 5, managed: false }]
  ]);
  const guild = {
    id: '1527208292844179617',
    roles: { cache: guildRoles },
    members: {
      me: { permissions: { has: () => true }, roles: { highest: { position: 20 } } },
      async fetch() { return memberA; }
    }
  };

  const memberA = makeFakeGuildMember(
    '100000000000000001',
    'playerA',
    [{ id: 'role_a', name: '✦ A • Advanced' }],
    guild,
    roleMutations
  );
  const memberOpp = makeFakeGuildMember(
    '100000000000000002',
    'playerOpp',
    [{ id: 'role_d', name: '✦ D • Rookie' }],
    guild,
    roleMutations
  );

  const store = createPolicyMockStore({
    members: {
      '100000000000000001': {
        discordId: '100000000000000001',
        isMember: true,
        elo: 1395,
        xp: 290,
        wins: 0,
        losses: 0,
        draws: 0,
        matchesPlayed: 0,
        discordRoles: ['role_a'],
        competitiveRank: { id: 'a_advanced', name: '✦ A • Advanced', order: 4, roleId: 'role_a', source: 'discord_role' },
        clanRankId: 'a_advanced',
        clanRankName: '✦ A • Advanced'
      },
      '100000000000000002': {
        discordId: '100000000000000002',
        isMember: true,
        elo: 1400,
        xp: 100,
        wins: 0,
        losses: 0,
        draws: 0,
        matchesPlayed: 0,
        discordRoles: ['role_d'],
        competitiveRank: { id: 'd_rookie', name: '✦ D • Rookie', order: 1, roleId: 'role_d', source: 'discord_role' },
        clanRankId: 'd_rookie',
        clanRankName: '✦ D • Rookie'
      }
    }
  });
  const context = makePolicyContext(store);

  // Case 2: XP award via message & event
  await awardMessageXp(context, { author: { id: '100000000000000001', bot: false }, guild: { id: store.guildId }, guildId: store.guildId, content: 'hello team' });
  await awardMemberXp(context, { guild, userId: '100000000000000001', amount: 100, source: 'event' });
  assert.equal(roleMutations.length, 0);
  assert.deepEqual([...memberA.roles.cache.keys()], ['role_a']);

  // Case 1 & Case 3: Match win pushes ELO >= 1400 & XP >= 300 (eligible for S • Elite)
  await record1v1Match(context, {
    guild,
    player1Id: '100000000000000001',
    player2Id: '100000000000000002',
    outcome: 'win',
    matchRefKey: 'case1_match',
    recordedBy: 'mod1'
  });

  // Zero Discord role changes occurred; member still has only role_a!
  assert.equal(roleMutations.length, 0);
  assert.deepEqual([...memberA.roles.cache.keys()], ['role_a']);
  assert.deepEqual([...memberOpp.roles.cache.keys()], ['role_d']);

  // Database keeps manual Discord rank while accurately computing calculatedRank & discrepancy
  const p1Doc = (await store.members.doc('100000000000000001').get()).data();
  assert.ok(p1Doc.elo >= 1400);
  assert.equal(p1Doc.calculatedRank.id, 's_elite');
  assert.equal(p1Doc.competitiveRank.id, 'a_advanced');
  assert.equal(p1Doc.roleDiscrepancy, true);
});

test('Cases 4, 5, 7: Manual Discord removals & assignments via guildMemberUpdate are respected and never reverted', async () => {
  const roleMutations = [];
  const guild = {
    id: '1527208292844179617',
    roles: { cache: new Map([['role_a', { id: 'role_a', name: '✦ A • Advanced' }], ['role_b', { id: 'role_b', name: '✦ B • Adept' }]]) }
  };

  const store = createPolicyMockStore({
    members: {
      '100000000000000003': {
        discordId: '100000000000000003',
        isMember: true,
        elo: 1500,
        xp: 500,
        discordRoles: ['role_a'],
        competitiveRank: { id: 'a_advanced', name: '✦ A • Advanced', order: 4, roleId: 'role_a', source: 'discord_role' }
      }
    }
  });
  const context = makePolicyContext(store);

  const handlers = new Map();
  const fakeClient = { on: (evt, fn) => handlers.set(evt, fn) };
  registerGuildMemberUpdateEvent(fakeClient, context);

  // Case 4 & 7: Moderator manually removes ✦ A • Advanced -> member now has [] roles
  const oldM = makeFakeGuildMember('100000000000000003', 'modTarget', [{ id: 'role_a', name: '✦ A • Advanced' }], guild, roleMutations);
  const removedM = makeFakeGuildMember('100000000000000003', 'modTarget', [], guild, roleMutations);
  await handlers.get(Events.GuildMemberUpdate)(oldM, removedM);

  assert.equal(roleMutations.length, 0);
  assert.deepEqual([...removedM.roles.cache.keys()], []);
  const afterRemove = (await store.members.doc('100000000000000003').get()).data();
  assert.deepEqual(afterRemove.discordRoles, []); // empty cache is respected, NOT stale role_a!

  // Case 5 & 7: Moderator manually assigns ✦ B • Adept despite member having ELO/XP for S • Elite
  const assignedM = makeFakeGuildMember('100000000000000003', 'modTarget', [{ id: 'role_b', name: '✦ B • Adept' }], guild, roleMutations);
  await handlers.get(Events.GuildMemberUpdate)(removedM, assignedM);

  assert.equal(roleMutations.length, 0);
  assert.deepEqual([...assignedM.roles.cache.keys()], ['role_b']);
  const afterAssign = (await store.members.doc('100000000000000003').get()).data();
  assert.equal(afterAssign.competitiveRank.id, 'b_adept');
  assert.equal(afterAssign.calculatedRank.id, 's_elite');
  assert.equal(afterAssign.roleDiscrepancy, true);
});

test('Case 6: Bot startup sync, scheduled sweep, and guildMemberAdd never mutate Discord roles', async () => {
  const roleMutations = [];
  const memberCache = new Map();
  const guild = {
    id: '1527208292844179617',
    roles: {
      cache: new Map([
        ['role_auto', { id: 'role_auto', name: 'Member', managed: false, position: 1 }],
        ['role_b', { id: 'role_b', name: '✦ B • Adept', managed: false, position: 2 }]
      ])
    },
    members: {
      cache: memberCache,
      me: { permissions: { has: (p) => p === PermissionFlagsBits.ManageRoles }, roles: { highest: { position: 20 } } },
      fetch: async () => memberCache
    }
  };

  const m1 = makeFakeGuildMember('100000000000000004', 'restartUser', [{ id: 'role_b', name: '✦ B • Adept' }], guild, roleMutations);
  memberCache.set(m1.id, m1);

  const store = createPolicyMockStore({
    members: {
      '100000000000000004': {
        discordId: '100000000000000004',
        isMember: true,
        elo: 1600,
        xp: 800,
        roleSyncStatus: { status: 'failed', retryCount: 1 }
      }
    }
  });
  const context = makePolicyContext(store);
  context.client = { guilds: { cache: new Map([[store.guildId, guild]]) } };

  // Startup full member sync
  await syncAllGuildMembers(context, guild);
  // Scheduled sweep & retry
  await runScheduledSweep(context);
  await retryPendingRoleSyncs(context, guild);
  // Join event
  const joinHandlers = new Map();
  registerGuildMemberAddEvent({ on: (e, fn) => joinHandlers.set(e, fn) }, context);
  const newJoiner = makeFakeGuildMember('100000000000000005', 'newJoiner', [], guild, roleMutations);
  await assignAutoMemberRole(context, newJoiner);
  await joinHandlers.get(Events.GuildMemberAdd)(newJoiner);

  assert.equal(roleMutations.length, 0);
  assert.deepEqual([...m1.roles.cache.keys()], ['role_b']);
  assert.deepEqual([...newJoiner.roles.cache.keys()], []);

  // Manual syncMember read keeps exact Discord roles cleanly
  await syncMember(context, m1);
  assert.equal(roleMutations.length, 0);
});
