import test from 'node:test';
import assert from 'node:assert/strict';

import { calculate1v1Elo, computeWinRate } from '../src/services/eloService.js';
import { buildMatchIdempotencyId, record1v1Match } from '../src/services/matchService.js';
import { awardMessageXp } from '../src/services/xpService.js';
import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';

function createStatefulMockStore(initial = {}) {
  const collections = new Map();
  for (const [colName, docs] of Object.entries(initial)) {
    const map = new Map();
    for (const [id, data] of Object.entries(docs)) {
      map.set(id, { ...data });
    }
    collections.set(colName, map);
  }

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
      if (!col.has(id)) throw new Error(`Document ${colName}/${id} does not exist`);
      col.set(id, { ...col.get(id), ...data });
    }
  });

  const makeCollection = (name) => ({
    doc: (id = `doc_${Date.now()}_${Math.random().toString(16).slice(2)}`) => makeDocRef(name, id)
  });

  return {
    _collections: collections,
    members: makeCollection('members'),
    matches: makeCollection('matches'),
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

function makeTestContext(store) {
  return {
    env: { guildId: '1527208292844179617' },
    store,
    client: null,
    configManager: {
      async getState() {
        return {
          general: {},
          xp: {
            messageXpAmount: 5,
            messageCooldownSeconds: 60,
            matchWinXp: 50,
            matchLossXp: 20,
            matchDrawXp: 30,
            eventParticipationXp: 100,
            defaultWinPoints: 10,
            defaultDrawPoints: 5,
            eloKFactor: 32,
            startingElo: 1000,
            minElo: 100,
            levelXpBase: 100
          },
          rankTiers: [
            { id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0, roleId: null },
            { id: 'contender', name: 'Contender', order: 1, minElo: 1010, minXp: 50, roleId: null }
          ]
        };
      }
    }
  };
}

test('calculate1v1Elo computes wins, upsets, draws, and minElo clamping', () => {
  const evenWin = calculate1v1Elo({ player1Elo: 1000, player2Elo: 1000, outcome: 'win', kFactor: 32 });
  assert.equal(evenWin.player1Delta, 16);
  assert.equal(evenWin.player2Delta, -16);
  assert.equal(evenWin.player1After, 1016);
  assert.equal(evenWin.player2After, 984);

  const upsetDraw = calculate1v1Elo({ player1Elo: 800, player2Elo: 1200, outcome: 'draw', kFactor: 32 });
  assert.ok(upsetDraw.player1Delta > 0);
  assert.equal(upsetDraw.player1Delta, -upsetDraw.player2Delta);

  const floored = calculate1v1Elo({ player1Elo: 105, player2Elo: 105, outcome: 'win', kFactor: 32, minElo: 100 });
  assert.equal(floored.player2After, 100);
  assert.equal(floored.player2Delta, -5);

  assert.equal(computeWinRate(3, 1, 1), 60);
  assert.equal(computeWinRate(0, 0, 0), 0);
});

test('record1v1Match updates ELO, XP, points, rank tiers, and prevents duplicate submissions', async () => {
  const store = createStatefulMockStore({
    members: {
      '111111111111111111': {
        discordId: '111111111111111111',
        isMember: true,
        elo: 1000,
        xp: 0,
        points: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        matchesPlayed: 0,
        clanRankId: 'unranked',
        clanRankName: 'Unranked',
        clanRankOrder: 0
      },
      '222222222222222222': {
        discordId: '222222222222222222',
        isMember: true,
        elo: 1000,
        xp: 0,
        points: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        matchesPlayed: 0,
        clanRankId: 'unranked',
        clanRankName: 'Unranked',
        clanRankOrder: 0
      }
    }
  });
  const context = makeTestContext(store);

  const res = await record1v1Match(context, {
    guild: null,
    player1Id: '111111111111111111',
    player2Id: '222222222222222222',
    outcome: 'win',
    matchRefKey: 'scrim-001',
    recordedBy: '999999999999999999'
  });

  assert.equal(res.eloResult.player1After, 1016);
  assert.equal(res.eloResult.player2After, 984);
  assert.equal(res.p1Tier.id, 'contender');
  assert.equal(res.p2Tier.id, 'unranked');

  const p1 = (await store.members.doc('111111111111111111').get()).data();
  const a1 = (await store.activity.doc('111111111111111111').get()).data();
  assert.equal(p1.wins, 1);
  assert.equal(p1.xp, 50);
  assert.equal(p1.points, 10);
  assert.equal(p1.clanRankId, 'contender');
  assert.equal(a1.matchXp, 50);

  // Submitting the same match reference twice must fail
  await assert.rejects(
    () =>
      record1v1Match(context, {
        guild: null,
        player1Id: '111111111111111111',
        player2Id: '222222222222222222',
        outcome: 'win',
        matchRefKey: 'scrim-001',
        recordedBy: '999999999999999999'
      }),
    /Duplicate match blocked/
  );
});

test('record1v1Match handles draw outcomes correctly', async () => {
  const store = createStatefulMockStore({
    members: {
      '111111111111111111': { isMember: true, elo: 1000, xp: 0, points: 0, wins: 0, losses: 0, draws: 0, matchesPlayed: 0 },
      '222222222222222222': { isMember: true, elo: 1000, xp: 0, points: 0, wins: 0, losses: 0, draws: 0, matchesPlayed: 0 }
    }
  });
  const context = makeTestContext(store);

  await record1v1Match(context, {
    guild: null,
    player1Id: '111111111111111111',
    player2Id: '222222222222222222',
    outcome: 'draw',
    matchRefKey: 'draw-001',
    recordedBy: '999999999999999999'
  });

  const p1 = (await store.members.doc('111111111111111111').get()).data();
  const p2 = (await store.members.doc('222222222222222222').get()).data();
  assert.equal(p1.draws, 1);
  assert.equal(p2.draws, 1);
  assert.equal(p1.points, 5);
  assert.equal(p2.points, 5);
  assert.equal(p1.xp, 30);
  assert.equal(p2.xp, 30);
});

test('awardMessageXp grants cooldown-gated XP to synced members and blocks bots/unsynced users', async () => {
  const store = createStatefulMockStore({
    members: {
      '111111111111111111': { isMember: true, elo: 1000, xp: 0, clanRankId: 'unranked' }
    },
    activity: {
      '111111111111111111': { discordId: '111111111111111111', messageCount: 3, messageXp: 15, lastMessageAt: null }
    }
  });
  const context = makeTestContext(store);

  const first = await awardMessageXp(context, {
    guild: { id: '1527208292844179617' },
    guildId: '1527208292844179617',
    author: { id: '111111111111111111', bot: false }
  });
  assert.equal(first.awarded, true);
  assert.equal(first.totalXp, 5);

  // Simulate recent Timestamp for cooldown check
  await store.activity.doc('111111111111111111').set(
    { lastMessageAt: { toMillis: () => Date.now() - 5_000 } },
    { merge: true }
  );
  const cooled = await awardMessageXp(context, {
    guild: { id: '1527208292844179617' },
    guildId: '1527208292844179617',
    author: { id: '111111111111111111', bot: false }
  });
  assert.equal(cooled.awarded, false);
  assert.equal(cooled.reason, 'cooldown');

  const unsynced = await awardMessageXp(context, {
    guild: { id: '1527208292844179617' },
    guildId: '1527208292844179617',
    author: { id: '333333333333333333', bot: false }
  });
  assert.equal(unsynced.awarded, false);
  assert.equal(unsynced.reason, 'unsynced_member');
});

test('buildCommandRegistry registers all 13 clan commands and /ping', () => {
  const payloads = getCommandPayloads(buildCommandRegistry());
  const names = payloads.map((p) => p.name);
  const expected = [
    'ping',
    'rank',
    'profile',
    'leaderboard',
    'stats',
    'elo',
    'xp',
    'match-result',
    'match-history',
    'compare',
    'rank-list',
    'clan-info',
    'roster',
    'top-wins'
  ];
  for (const name of expected) {
    assert.equal(names.includes(name), true, `Missing registered command: /${name}`);
  }
  assert.ok(names.length >= expected.length);
  assert.ok(buildMatchIdempotencyId({ player1Id: '1', player2Id: '2', outcome: 'win' }).startsWith('auto_'));
});
