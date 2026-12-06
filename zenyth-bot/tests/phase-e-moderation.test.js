import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';

import {
  authorizeModerator,
  bulkDeleteMessages,
  recordModerationCase
} from '../src/services/moderationService.js';
import { createAutomodHandler, evaluateAutomodRules } from '../src/services/automodService.js';
import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';

function createMockModStore() {
  const collections = new Map();
  const getCol = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  let seq = 0;
  return {
    _collections: collections,
    moderation: {
      doc: (id = `mod_${++seq}`) => ({
        id,
        async set(data) {
          getCol('moderation').set(id, { ...data });
        }
      })
    },
    logs: {
      doc: (id = `log_${++seq}`) => ({
        id,
        async set(data) {
          getCol('logs').set(id, { ...data });
        }
      })
    }
  };
}

test('authorizeModerator checks configured admin roles and Discord permission flags', async () => {
  let lastReply = null;
  const makeInteraction = ({ roleIds = [], hasBan = false }) => ({
    member: {
      id: '111111111111111111',
      guild: { ownerId: '999999999999999999' },
      roles: { cache: new Map(roleIds.map((id) => [id, { id }])) },
      permissions: { has: (perm) => hasBan && perm === PermissionFlagsBits.BanMembers }
    },
    replied: false,
    deferred: false,
    async reply(payload) {
      lastReply = payload;
    }
  });

  const context = {
    configManager: {
      async getState() {
        return { general: { adminRoleIds: ['222222222222222222'] } };
      }
    }
  };

  const denied = await authorizeModerator(
    makeInteraction({ roleIds: [], hasBan: false }),
    context,
    PermissionFlagsBits.BanMembers
  );
  assert.equal(denied, false);
  assert.match(lastReply.content, /do not have permission/i);

  const byRole = await authorizeModerator(
    makeInteraction({ roleIds: ['222222222222222222'], hasBan: false }),
    context,
    PermissionFlagsBits.BanMembers
  );
  assert.equal(byRole, true);

  const byPerm = await authorizeModerator(
    makeInteraction({ roleIds: [], hasBan: true }),
    context,
    PermissionFlagsBits.BanMembers
  );
  assert.equal(byPerm, true);
});

test('recordModerationCase stores moderation and audit log documents', async () => {
  const store = createMockModStore();
  const context = {
    store,
    client: null,
    configManager: { async getState() { return { general: {} }; } }
  };

  const created = await recordModerationCase(context, {
    type: 'warn',
    targetId: '111111111111111111',
    moderatorId: '222222222222222222',
    reason: 'Disruptive behavior'
  });

  assert.equal(created.type, 'warn');
  assert.equal(store._collections.get('moderation').size, 1);
  assert.equal(store._collections.get('logs').size, 1);
});

test('bulkDeleteMessages filters by age, user, and text content', async () => {
  const now = Date.now();
  const fakeMessages = [
    { id: '1', createdTimestamp: now - 1000, author: { id: 'u1' }, content: 'spam link' },
    { id: '2', createdTimestamp: now - 2000, author: { id: 'u2' }, content: 'spam link' },
    { id: '3', createdTimestamp: now - 3000, author: { id: 'u1' }, content: 'normal chat' },
    { id: '4', createdTimestamp: now - 15 * 86400_000, author: { id: 'u1' }, content: 'spam old' }
  ];
  let deletedIds = [];
  const fakeCollection = {
    filter(fn) {
      const items = fakeMessages.filter(fn);
      return { size: items.length, items };
    }
  };
  const channel = {
    messages: { async fetch() { return fakeCollection; } },
    async bulkDelete(filtered) {
      deletedIds = filtered.items.map((m) => m.id);
      return { size: deletedIds.length };
    }
  };

  const count = await bulkDeleteMessages({
    channel,
    amount: 50,
    targetUserId: 'u1',
    containsText: 'spam'
  });
  assert.equal(count, 1);
  assert.deepEqual(deletedIds, ['1']);
});

test('evaluateAutomodRules detects rate spam, repeats, mentions, invites, and blocked words', () => {
  const cfg = {
    enabled: true,
    rateWindowMs: 10000,
    rateMaxMessages: 4,
    repeatThreshold: 3,
    maxMentions: 5,
    blockedWords: ['badword'],
    blockInvites: true
  };
  const now = 1_000_000;

  assert.equal(
    evaluateAutomodRules({
      content: 'hi',
      mentionCount: 0,
      recentTimestamps: [now - 3000, now - 2000, now - 1000, now],
      recentContents: [],
      nowMs: now,
      config: cfg
    }).rule,
    'message_rate'
  );

  assert.equal(
    evaluateAutomodRules({
      content: 'ping',
      mentionCount: 5,
      recentTimestamps: [now],
      recentContents: [],
      nowMs: now,
      config: cfg
    }).rule,
    'excessive_mentions'
  );

  assert.equal(
    evaluateAutomodRules({
      content: 'hello',
      mentionCount: 0,
      recentTimestamps: [now],
      recentContents: [
        { ts: now - 2000, text: 'hello' },
        { ts: now - 1000, text: 'hello' },
        { ts: now, text: 'hello' }
      ],
      nowMs: now,
      config: cfg
    }).rule,
    'repeated_message'
  );

  assert.equal(
    evaluateAutomodRules({
      content: 'join https://discord.gg/test123',
      mentionCount: 0,
      recentTimestamps: [now],
      recentContents: [],
      nowMs: now,
      config: cfg
    }).rule,
    'discord_invite'
  );

  assert.equal(
    evaluateAutomodRules({
      content: 'this contains BADWORD inside',
      mentionCount: 0,
      recentTimestamps: [now],
      recentContents: [],
      nowMs: now,
      config: cfg
    }).rule,
    'blocked_word'
  );
});

test('createAutomodHandler exempts staff/channels and logs/deletes/timeouts offenders', async () => {
  const store = createMockModStore();
  const handleAutomod = createAutomodHandler();
  let deleted = false;
  let timedOut = false;

  const permsObj = { has: () => true };
  const guild = {
    ownerId: '999999999999999999',
    members: { me: { permissions: permsObj } }
  };
  const context = {
    env: { guildId: '1527208292844179617' },
    store,
    client: { user: { id: '777777777777777777' } },
    configManager: {
      async getState() {
        return {
          general: { adminRoleIds: ['admin_role'], staffRoleIds: ['staff_role'] },
          automod: {
            enabled: true,
            rateWindowMs: 10000,
            rateMaxMessages: 7,
            repeatThreshold: 3,
            maxMentions: 5,
            blockedWords: [],
            blockInvites: true,
            deleteViolations: true,
            timeoutMs: 120000,
            exemptRoleIds: ['vip_role'],
            exemptChannelIds: ['exempt_ch']
          }
        };
      }
    }
  };

  const exemptMsg = {
    guild,
    guildId: '1527208292844179617',
    channelId: 'exempt_ch',
    author: { id: 'u1', bot: false },
    content: 'discord.gg/abc'
  };
  assert.equal(await handleAutomod(context, exemptMsg), false);

  const badMsg = {
    guild,
    guildId: '1527208292844179617',
    channelId: 'general_ch',
    channel: { permissionsFor: () => permsObj },
    author: { id: 'u2', bot: false },
    member: {
      id: 'u2',
      guild,
      roles: { cache: new Map() },
      permissions: { has: () => false },
      moderatable: true,
      async timeout() {
        timedOut = true;
      }
    },
    content: 'check out discord.gg/spam',
    deletable: true,
    async delete() {
      deleted = true;
    },
    mentions: { users: { size: 0 }, roles: { size: 0 }, everyone: false }
  };

  assert.equal(await handleAutomod(context, badMsg), true);
  assert.equal(deleted, true);
  assert.equal(timedOut, true);
  assert.equal(store._collections.get('moderation').size, 1);
});

test('buildCommandRegistry registers all 15 moderation commands', () => {
  const names = getCommandPayloads(buildCommandRegistry()).map((c) => c.name);
  const expectedMod = [
    'ban',
    'unban',
    'kick',
    'timeout',
    'untimeout',
    'warn',
    'warnings',
    'clear',
    'purge',
    'slowmode',
    'lock',
    'unlock',
    'nick',
    'role',
    'modstats'
  ];
  for (const name of expectedMod) {
    assert.equal(names.includes(name), true, `Missing moderation command: /${name}`);
  }
  assert.ok(names.length >= 29);
});
