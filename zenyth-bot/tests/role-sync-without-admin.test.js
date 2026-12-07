import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';

import {
  COMMUNITY_ROLE_DEFINITIONS,
  COMPETITIVE_RANK_DEFINITIONS,
  computeTwoWayDiscordRoleUpdate,
  matchMemberRoles,
  resolveRoleMappingsWithGuild
} from '../src/database/role-mappings.js';
import { buildMemberSyncPayload, syncMember, syncMemberRankRole } from '../src/services/memberSyncService.js';

test('all 5 community roles and all 7 competitive ranks synchronize accurately', () => {
  const guildRoles = [
    { id: 'r_mgr', name: 'Manager' },
    { id: 'r_staff', name: 'Server Staff' },
    { id: 'r_boost', name: 'Server Booster' },
    { id: 'r_rec', name: 'Recruiter' },
    { id: 'r_eval', name: 'Evaluator' },
    { id: 'r_d', name: '✦ D • Rookie' },
    { id: 'r_c', name: '✦ C • Intermediate' },
    { id: 'r_b', name: '✦ B • Adept' },
    { id: 'r_a', name: '✦ A • Advanced' },
    { id: 'r_s', name: '✦ S • Elite' },
    { id: 'r_ss', name: '✦ SS • Master' },
    { id: 'r_sss', name: '✦ SSS • Grandmaster' },
    { id: 'r_unrelated_admin', name: 'Discord Server Admin' }
  ];

  const mappings = resolveRoleMappingsWithGuild(null, guildRoles);
  assert.equal(mappings.communityRoles.length, 5);
  assert.equal(mappings.competitiveRanks.length, 7);

  // Verify each of the 7 competitive ranks resolves properly
  for (const rankDef of COMPETITIVE_RANK_DEFINITIONS) {
    const mapped = mappings.competitiveRanks.find((r) => r.id === rankDef.id);
    const result = matchMemberRoles({
      discordRoleIds: ['r_mgr', 'r_staff', mapped.roleId, 'r_unrelated_admin'],
      roleMappings: mappings
    });
    assert.equal(result.competitiveRank.id, rankDef.id);
    assert.equal(result.competitiveRank.name, rankDef.name);
    assert.deepEqual(
      result.clanRoles.map((c) => c.key),
      ['manager', 'server_staff']
    );
    assert.equal(result.discordRoles.includes('r_unrelated_admin'), true);
  }
});

test('Manager and Server Staff roles sync into clanRoles without creating isOwner or adminPermissions', async () => {
  const memberDataMap = new Map();
  const store = {
    members: {
      doc: (id) => ({
        async get() {
          const d = memberDataMap.get(id);
          return { exists: Boolean(d), data: () => d, get: (k) => d?.[k] };
        },
        async set(data, opts) {
          const prev = opts?.merge ? memberDataMap.get(id) ?? {} : {};
          memberDataMap.set(id, { ...prev, ...data });
        }
      })
    },
    activity: {
      doc: () => ({
        async get() {
          return { exists: false };
        },
        async set() {}
      })
    },
    db: {
      async runTransaction(fn) {
        return fn({
          get: (ref) => ref.get(),
          set: (ref, data, opts) => ref.set(data, opts)
        });
      }
    }
  };

  const mappings = resolveRoleMappingsWithGuild(null, [
    { id: 'r_mgr', name: 'Manager' },
    { id: 'r_staff', name: 'Server Staff' },
    { id: 'r_s', name: '✦ S • Elite' },
    { id: 'r_custom', name: 'Tournament Guest' }
  ]);

  const context = {
    store,
    configManager: {
      async getState() {
        return {
          xp: { startingElo: 1000, levelXpBase: 100 },
          rankTiers: [{ id: 'unranked', name: 'Unranked', order: 0, minElo: 0, minXp: 0, roleId: null }],
          roleMappings: mappings
        };
      }
    }
  };

  const fakeMember = {
    id: '222222222222222222',
    guild: { id: '1527208292844179617' },
    joinedAt: new Date('2026-02-01T00:00:00Z'),
    user: {
      username: 'mgr_user',
      globalName: 'Manager User',
      avatar: null,
      bot: false,
      displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png'
    },
    roles: {
      cache: new Map([
        ['r_mgr', { id: 'r_mgr', name: 'Manager' }],
        ['r_staff', { id: 'r_staff', name: 'Server Staff' }],
        ['r_s', { id: 'r_s', name: '✦ S • Elite' }],
        ['r_custom', { id: 'r_custom', name: 'Tournament Guest' }]
      ])
    }
  };

  await syncMember(context, fakeMember);
  const stored = memberDataMap.get('222222222222222222');

  assert.equal(stored.competitiveRank.name, '✦ S • Elite');
  assert.deepEqual(stored.clanRoles.map((r) => r.name), ['Manager', 'Server Staff']);
  assert.deepEqual(stored.adminPermissions, []);
  assert.equal(stored.isOwner, undefined);

  // Removing Manager + Elite updates Firestore cleanly while preserving custom role
  fakeMember.roles.cache.delete('r_mgr');
  fakeMember.roles.cache.delete('r_s');
  await syncMember(context, fakeMember);
  const afterRemoval = memberDataMap.get('222222222222222222');

  assert.deepEqual(afterRemoval.clanRoles.map((r) => r.name), ['Server Staff']);
  assert.equal(afterRemoval.competitiveRank.id, 'unranked');
  assert.equal(afterRemoval.discordRoles.includes('r_custom'), true);
});

test('two-way role computation and rank sync preserve unrelated and administrative Discord roles', async () => {
  const mappings = resolveRoleMappingsWithGuild(null, [
    { id: 'r_mgr', name: 'Manager' },
    { id: 'r_eval', name: 'Evaluator' },
    { id: 'r_d', name: '✦ D • Rookie' },
    { id: 'r_a', name: '✦ A • Advanced' }
  ]);

  const update = computeTwoWayDiscordRoleUpdate({
    currentDiscordRoleIds: ['r_admin_unrelated', 'r_mgr', 'r_d', 'r_vip_custom'],
    targetClanRoleKeys: ['evaluator'],
    targetCompetitiveRankId: 'a_advanced',
    roleMappings: mappings
  });

  assert.equal(update.changed, true);
  assert.equal(update.nextRoleIds.includes('r_admin_unrelated'), true);
  assert.equal(update.nextRoleIds.includes('r_vip_custom'), true);
  assert.equal(update.nextRoleIds.includes('r_eval'), true);
  assert.equal(update.nextRoleIds.includes('r_a'), true);
  assert.equal(update.nextRoleIds.includes('r_mgr'), false);
  assert.equal(update.nextRoleIds.includes('r_d'), false);

  // Verify syncMemberRankRole never mutates Discord roles (nor removes Manager/unrelated roles)
  const removed = [];
  const added = [];
  const fakeDiscordMember = {
    id: '333333333333333333',
    roles: {
      cache: new Map([
        ['r_mgr', { id: 'r_mgr' }],
        ['r_admin_unrelated', { id: 'r_admin_unrelated' }],
        ['r_d', { id: 'r_d' }]
      ]),
      async remove(ids) {
        removed.push(...ids);
      },
      async add(id) {
        added.push(id);
      }
    }
  };
  const guild = {
    roles: {
      cache: new Map([
        ['r_mgr', { id: 'r_mgr', managed: false, position: 2 }],
        ['r_admin_unrelated', { id: 'r_admin_unrelated', managed: false, position: 3 }],
        ['r_d', { id: 'r_d', managed: false, position: 1 }],
        ['r_a', { id: 'r_a', managed: false, position: 4 }]
      ])
    },
    members: {
      me: {
        permissions: { has: (p) => p === PermissionFlagsBits.ManageRoles },
        roles: { highest: { position: 10 } }
      },
      async fetch() {
        return fakeDiscordMember;
      }
    }
  };

  await syncMemberRankRole(
    {
      store: {
        members: {
          doc: () => ({
            async get() {
              return {
                exists: true,
                get: (f) => (f === 'isMember' ? true : undefined),
                data: () => ({ isMember: true, elo: 1500, xp: 1000, clanRankId: 'd_rookie' })
              };
            },
            async update() {},
            async set() {}
          })
        }
      },
      configManager: {
        async getState() {
          return {
            rankTiers: [
              { id: 'd_rookie', name: '✦ D • Rookie', order: 1, minElo: 0, minXp: 0, roleId: 'r_d' },
              { id: 'a_advanced', name: '✦ A • Advanced', order: 4, minElo: 1400, minXp: 500, roleId: 'r_a' }
            ],
            roleMappings: mappings
          };
        }
      }
    },
    guild,
    '333333333333333333'
  );

  assert.deepEqual(removed, []);
  assert.deepEqual(added, []);
  assert.equal(removed.includes('r_mgr'), false);
  assert.equal(removed.includes('r_admin_unrelated'), false);
  assert.equal(COMMUNITY_ROLE_DEFINITIONS.length, 5);
  assert.equal(typeof buildMemberSyncPayload, 'function');
});

test('config-utils supports features and website sections and interactionCreate enforces disabledCommands', async () => {
  const { mergeConfigSection, sanitizeConfigPatch } = await import('../src/database/config-utils.js');
  const { registerInteractionCreateEvent } = await import('../src/events/interactionCreate.js');

  const mergedFeatures = mergeConfigSection('features', { disabledCommands: ['poll'] });
  assert.deepEqual(mergedFeatures.disabledCommands, ['poll']);
  assert.equal(mergedFeatures.xpEnabled, true);

  const webPatch = sanitizeConfigPatch('website', { brandTitle: 'ZENYTH TEST', unknown: 'ignored' });
  assert.deepEqual(webPatch, { brandTitle: 'ZENYTH TEST' });

  let handler = null;
  const fakeClient = {
    on(evt, fn) {
      if (evt === 'interactionCreate') handler = fn;
    }
  };
  let repliedMsg = null;
  let executed = false;

  registerInteractionCreateEvent(fakeClient, {
    env: { guildId: '1527208292844179617' },
    configManager: {
      async getState() {
        return { features: { disabledCommands: ['poll'], giveawaysEnabled: true } };
      }
    },
    commands: new Map([
      ['poll', { async execute() { executed = true; } }]
    ])
  });

  await handler({
    guildId: '1527208292844179617',
    isChatInputCommand: () => true,
    commandName: 'poll',
    replied: false,
    deferred: false,
    async reply(payload) {
      repliedMsg = payload.content;
    }
  });

  assert.equal(executed, false);
  assert.match(repliedMsg, /currently disabled by the owner/i);
});
