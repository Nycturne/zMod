import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { Timestamp } from 'firebase-admin/firestore';

import {
  cancelGiveaway,
  checkGiveawayEligibility,
  enterGiveaway,
  finalizeGiveaway,
  pickRandomWinners,
  rerollGiveaway
} from '../src/services/giveawayService.js';
import {
  cancelClanEvent,
  endClanEvent,
  startClanEvent,
  updateEventRegistration
} from '../src/services/eventService.js';
import {
  closeTicket,
  createSupportTicket,
  removeTicketMember,
  reopenTicket
} from '../src/services/ticketService.js';
import { votePoll, voteSuggestion } from '../src/services/communityService.js';
import { runScheduledSweep } from '../src/schedulers/taskScheduler.js';
import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';

function createRichMockStore(initial = {}) {
  const collections = new Map();
  for (const [name, docs] of Object.entries(initial)) {
    const map = new Map();
    for (const [id, data] of Object.entries(docs)) {
      map.set(id, { ...data });
    }
    collections.set(name, map);
  }
  const getCol = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  let seq = 0;

  const makeSnap = (colName, id, data) => ({
    exists: data !== undefined,
    id,
    ref: makeDocRef(colName, id),
    data: () => (data ? { ...data } : undefined),
    get: (field) => (data ? data[field] : undefined)
  });

  const makeDocRef = (colName, id) => ({
    id,
    _col: colName,
    async get() {
      return makeSnap(colName, id, getCol(colName).get(id));
    },
    async set(data, opts = {}) {
      const col = getCol(colName);
      const prev = opts.merge ? col.get(id) ?? {} : {};
      col.set(id, { ...prev, ...data });
    },
    async update(data) {
      const col = getCol(colName);
      if (!col.has(id)) throw new Error(`Missing ${colName}/${id}`);
      col.set(id, { ...col.get(id), ...data });
    },
    async delete() {
      getCol(colName).delete(id);
    }
  });

  const buildQuery = (colName, filters = [], limitCount = null) => ({
    where(field, op, value) {
      return buildQuery(colName, [...filters, { field, op, value }], limitCount);
    },
    limit(n) {
      return buildQuery(colName, filters, n);
    },
    async get() {
      const docs = [];
      for (const [id, raw] of getCol(colName).entries()) {
        let match = true;
        for (const f of filters) {
          const val = raw[f.field]?.toMillis ? raw[f.field].toMillis() : raw[f.field];
          const cmp = f.value?.toMillis ? f.value.toMillis() : f.value;
          if (f.op === '==' && val !== cmp) match = false;
          if (f.op === '<=' && !(val <= cmp)) match = false;
          if (f.op === '<' && !(val < cmp)) match = false;
        }
        if (match) docs.push(makeSnap(colName, id, raw));
      }
      const sliced = limitCount ? docs.slice(0, limitCount) : docs;
      return { empty: sliced.length === 0, size: sliced.length, docs: sliced };
    }
  });

  const makeCollection = (colName) => ({
    doc: (id = `auto_${++seq}`) => makeDocRef(colName, id),
    where: (field, op, value) => buildQuery(colName, [{ field, op, value }])
  });

  return {
    _collections: collections,
    members: makeCollection('members'),
    activity: makeCollection('activity'),
    giveaways: makeCollection('giveaways'),
    events: makeCollection('events'),
    tickets: makeCollection('tickets'),
    polls: makeCollection('polls'),
    suggestions: makeCollection('suggestions'),
    sessions: makeCollection('sessions'),
    logs: makeCollection('logs'),
    db: {
      async runTransaction(fn) {
        const tx = {
          get: (ref) => ref.get(),
          set: (ref, data, opts) => ref.set(data, opts),
          update: (ref, data) => ref.update(data)
        };
        return fn(tx);
      },
      batch() {
        const ops = [];
        return {
          delete(ref) {
            ops.push(() => ref.delete());
          },
          async commit() {
            for (const op of ops) await op();
          }
        };
      }
    }
  };
}

function makeMockContext(store, sentMessages = []) {
  const fakeChannel = {
    id: 'ch_1',
    isTextBased: () => true,
    async send(msg) {
      sentMessages.push(msg);
      return { id: `msg_${sentMessages.length}` };
    },
    messages: {
      async fetch() {
        return { async edit() {} };
      }
    }
  };
  return {
    env: { guildId: '1527208292844179617' },
    store,
    client: {
      user: { id: '777777777777777777' },
      channels: { async fetch() { return fakeChannel; } }
    },
    configManager: {
      async getState() {
        return {
          general: { staffRoleIds: ['staff_role_1', 'deleted_role'] },
          xp: { startingElo: 1000, levelXpBase: 100, eventParticipationXp: 100 },
          rankTiers: [{ id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0, roleId: null }]
        };
      }
    }
  };
}

test('giveaways enforce eligibility, prevent duplicates, and finalize atomically', async () => {
  const store = createRichMockStore({
    members: {
      u1: { isMember: true, elo: 1200, xp: 500 },
      u2: { isMember: true, elo: 900, xp: 100 }
    },
    giveaways: {
      g1: {
        id: 'g1',
        prize: 'Nitro',
        winnerCount: 1,
        hostId: 'admin1',
        channelId: 'ch_1',
        entries: [],
        winners: [],
        requirements: { minElo: 1100, minXp: 200, requiredRoleId: null },
        status: 'active',
        endAt: Timestamp.fromMillis(Date.now() + 60_000)
      }
    }
  });
  const sent = [];
  const context = makeMockContext(store, sent);

  assert.equal(checkGiveawayEligibility({ minElo: 1100 }, { roles: { cache: new Map() } }, { elo: 900 }).ok, false);
  await assert.rejects(
    () => enterGiveaway(context, 'g1', { id: 'u2', roles: { cache: new Map() } }),
    /Requires at least \*\*1100 ELO\*\*/
  );

  const first = await enterGiveaway(context, 'g1', { id: 'u1', roles: { cache: new Map() } });
  assert.equal(first.entered, true);

  const dup = await enterGiveaway(context, 'g1', { id: 'u1', roles: { cache: new Map() } });
  assert.equal(dup.entered, false);

  const ended = await finalizeGiveaway(context, 'g1', 'admin1');
  assert.equal(ended.finalized, true);
  assert.deepEqual(ended.winners, ['u1']);

  // Second finalize call must not re-announce
  const secondEnd = await finalizeGiveaway(context, 'g1', 'admin1');
  assert.equal(secondEnd.finalized, false);

  const rerolled = await rerollGiveaway(context, 'g1', 'admin1');
  assert.deepEqual(rerolled.winners, ['u1']);

  assert.equal(pickRandomWinners(['a', 'a', 'b', 'c'], 2).length, 2);

  await store.giveaways.doc('g2').set({
    id: 'g2',
    prize: 'Skin',
    winnerCount: 1,
    hostId: 'admin1',
    channelId: 'ch_1',
    entries: [],
    status: 'active',
    endAt: Timestamp.fromMillis(Date.now() + 60_000)
  });
  await cancelGiveaway(context, 'g2', 'admin1');
  assert.equal((await store.giveaways.doc('g2').get()).get('status'), 'cancelled');
});

test('events enforce participant caps, lifecycle transitions, and XP awards', async () => {
  const store = createRichMockStore({
    members: {
      u1: { isMember: true, elo: 1000, xp: 0, clanRankId: 'unranked' },
      u2: { isMember: true, elo: 1000, xp: 0, clanRankId: 'unranked' }
    },
    events: {
      ev1: {
        id: 'ev1',
        title: 'Scrim Night',
        description: 'Clan scrims',
        hostId: 'host1',
        channelId: 'ch_1',
        startsAt: Timestamp.fromMillis(Date.now() + 30 * 60_000),
        maxParticipants: 1,
        xpReward: 100,
        registrations: [],
        attendees: [],
        status: 'scheduled',
        reminderSent: false
      }
    }
  });
  const context = makeMockContext(store);

  await updateEventRegistration(context, 'ev1', 'u1', 'register');
  await assert.rejects(() => updateEventRegistration(context, 'ev1', 'u2', 'register'), /reached its limit/);

  await startClanEvent(context, 'ev1', 'host1');
  assert.equal((await store.events.doc('ev1').get()).get('status'), 'live');

  const res = await endClanEvent(context, 'ev1', 'host1', null);
  assert.equal(res.awardedCount, 1);
  assert.equal((await store.members.doc('u1').get()).get('xp'), 100);
  assert.equal((await store.activity.doc('u1').get()).get('eventXp'), 100);

  await store.events.doc('ev2').set({
    id: 'ev2',
    title: 'Cancelled Event',
    hostId: 'host1',
    channelId: 'ch_1',
    startsAt: Timestamp.fromMillis(Date.now() + 120_000),
    registrations: [],
    status: 'scheduled'
  });
  await cancelClanEvent(context, 'ev2', 'host1', 'Rescheduled');
  assert.equal((await store.events.doc('ev2').get()).get('status'), 'cancelled');
});

test('tickets create private channels with bot overwrite, enforce close/reopen perms, and store transcript', async () => {
  const store = createRichMockStore();
  const context = makeMockContext(store);

  let createdChannelOpts = null;
  const edits = [];
  const fakeTicketChannel = {
    id: 'ticket_ch_1',
    messages: {
      async fetch() {
        const msgs = [
          { id: 'm2', createdTimestamp: 2000, author: { tag: 'Staff#0' }, content: 'How can we help?', attachments: new Map() },
          { id: 'm1', createdTimestamp: 1000, author: { tag: 'User#0' }, content: 'Hello', attachments: new Map() }
        ];
        return {
          size: msgs.length,
          values: () => msgs.values(),
          last: () => msgs[msgs.length - 1]
        };
      }
    },
    permissionOverwrites: {
      async edit(id, perms) {
        edits.push({ id, perms });
      },
      async delete() {}
    },
    async send() {}
  };

  const guild = {
    id: '1527208292844179617',
    client: { user: { id: '777777777777777777' } },
    roles: {
      everyone: { id: '1527208292844179617' },
      cache: new Map([['staff_role_1', { id: 'staff_role_1' }]])
    },
    channels: {
      cache: new Map(),
      async create(opts) {
        createdChannelOpts = opts;
        return fakeTicketChannel;
      }
    },
    members: {
      me: { permissions: { has: () => true } }
    }
  };

  const created = await createSupportTicket(context, guild, { id: 'u1', username: 'Alice' });
  assert.equal(created.alreadyOpen, false);
  // Bot, owner, @everyone, and valid staff role only (deleted_role safely excluded)
  assert.equal(
    createdChannelOpts.permissionOverwrites.some((o) => o.id === '777777777777777777'),
    true
  );
  assert.equal(
    createdChannelOpts.permissionOverwrites.some((o) => o.id === 'deleted_role'),
    false
  );

  // Duplicate open ticket returns existing channel
  const dup = await createSupportTicket(context, guild, { id: 'u1', username: 'Alice' });
  assert.equal(dup.alreadyOpen, true);

  // Non-owner, non-staff cannot close
  const stranger = { id: 'u99', guild: { ownerId: 'owner' }, roles: { cache: new Map() }, permissions: { has: () => false } };
  await assert.rejects(
    () => closeTicket(context, { channel: fakeTicketChannel, actor: stranger }),
    /Only the ticket owner or staff/
  );

  // Owner closes ticket and transcript is saved chronologically
  const owner = { id: 'u1', guild: { ownerId: 'owner' }, roles: { cache: new Map() }, permissions: { has: () => false } };
  const closed = await closeTicket(context, { channel: fakeTicketChannel, actor: owner });
  assert.equal(closed.messageCount, 2);
  assert.match(closed.transcriptText, /User#0: Hello[\s\S]*Staff#0: How can we help\?/);

  // Owner cannot reopen (staff-only), staff can reopen
  await assert.rejects(() => reopenTicket(context, { channel: fakeTicketChannel, actor: owner }), /Only Zenyth staff/);
  const staffMember = {
    id: 'staff1',
    guild: { ownerId: 'owner' },
    roles: { cache: new Map([['staff_role_1', { id: 'staff_role_1' }]]) },
    permissions: { has: (p) => p === PermissionFlagsBits.ManageChannels }
  };
  await reopenTicket(context, { channel: fakeTicketChannel, actor: staffMember });
  assert.equal((await store.tickets.doc(created.ticketId).get()).get('status'), 'open');

  await assert.rejects(
    () => removeTicketMember(context, { channel: fakeTicketChannel, actor: staffMember, targetUser: { id: 'u1' } }),
    /Cannot remove the ticket owner/
  );
  assert.ok(ChannelType.GuildText !== undefined);
});

test('polls, suggestions, and scheduled restart recovery work end-to-end', async () => {
  const past = Timestamp.fromMillis(Date.now() - 10_000);
  const soon = Timestamp.fromMillis(Date.now() + 20 * 60_000);
  const store = createRichMockStore({
    giveaways: {
      due_gw: {
        id: 'due_gw',
        prize: 'Role',
        winnerCount: 1,
        hostId: 'admin',
        channelId: 'ch_1',
        entries: ['u1'],
        status: 'active',
        endAt: past
      }
    },
    events: {
      soon_ev: {
        id: 'soon_ev',
        title: 'Tournament',
        channelId: 'ch_1',
        startsAt: soon,
        registrations: ['u1'],
        status: 'scheduled',
        reminderSent: false
      }
    },
    polls: {
      p1: {
        id: 'p1',
        channelId: 'ch_1',
        question: 'Map?',
        options: [{ index: 0, label: 'A' }, { index: 1, label: 'B' }],
        votes: {},
        status: 'active',
        endsAt: past
      }
    },
    suggestions: {
      s1: {
        id: 's1',
        channelId: 'ch_1',
        authorName: 'Alice',
        content: 'Add weekly scrims',
        upvotes: [],
        downvotes: [],
        status: 'open'
      }
    },
    sessions: {
      old_sess: { discordId: 'u1', expiresAt: past }
    }
  });
  const sent = [];
  const context = makeMockContext(store, sent);

  const sVoted = await voteSuggestion(context, 's1', 'up', 'u1');
  assert.deepEqual(sVoted.upvotes, ['u1']);

  await store.polls.doc('p_open').set({
    id: 'p_open',
    channelId: 'ch_1',
    question: 'Mode?',
    options: [{ index: 0, label: '1v1' }, { index: 1, label: '2v2' }],
    votes: {},
    status: 'active',
    endsAt: null
  });
  const pVoted = await votePoll(context, 'p_open', 1, 'u1');
  assert.equal(pVoted.votes.u1, 1);

  await runScheduledSweep(context);

  assert.equal((await store.giveaways.doc('due_gw').get()).get('status'), 'ended');
  assert.equal((await store.events.doc('soon_ev').get()).get('reminderSent'), true);
  assert.equal((await store.polls.doc('p1').get()).get('status'), 'closed');
  assert.equal((await store.sessions.doc('old_sess').get()).exists, false);
});

test('buildCommandRegistry includes all 54 required slash commands (42 core + 12 rewards)', () => {
  const names = getCommandPayloads(buildCommandRegistry()).map((c) => c.name);
  const expectedAll = [
    'ping', 'help', 'botinfo', 'serverinfo', 'userinfo', 'avatar', 'roleinfo', 'channelinfo', 'poll', 'suggest', 'announce',
    'rank', 'profile', 'leaderboard', 'stats', 'elo', 'xp', 'match-result', 'match-history', 'compare', 'rank-list', 'clan-info', 'roster', 'top-wins',
    'ban', 'unban', 'kick', 'timeout', 'untimeout', 'warn', 'warnings', 'clear', 'purge', 'slowmode', 'lock', 'unlock', 'nick', 'role', 'modstats',
    'giveaway', 'event', 'ticket',
    'daily', 'wallet', 'streak', 'rewards', 'missions', 'claim', 'shop', 'buy', 'inventory', 'achievements', 'battlepass', 'token-leaderboard'
  ];
  for (const name of expectedAll) {
    assert.equal(names.includes(name), true, `Missing slash command: /${name}`);
  }
  assert.equal(names.length, 54);
});
