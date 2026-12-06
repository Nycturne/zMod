import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PermissionFlagsBits } from 'discord.js';

import { syncMemberRankRole } from '../src/services/memberSyncService.js';
import { warningsCommand } from '../src/commands/moderation/warnings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '..', 'src');

test('syncMemberRankRole promotes/demotes configured Discord roles and respects hierarchy', async () => {
  const addedRoles = [];
  const removedRoles = [];
  const updatedDocs = [];

  const memberRolesCache = new Map([
    ['role_tier1', { id: 'role_tier1' }]
  ]);

  const fakeDiscordMember = {
    id: '111111111111111111',
    roles: {
      cache: memberRolesCache,
      async add(roleId) {
        addedRoles.push(roleId);
      },
      async remove(roleIds) {
        removedRoles.push(...roleIds);
      }
    }
  };

  const guild = {
    roles: {
      cache: new Map([
        ['role_tier1', { id: 'role_tier1', managed: false, position: 2 }],
        ['role_tier2', { id: 'role_tier2', managed: false, position: 4 }],
        ['role_above_bot', { id: 'role_above_bot', managed: false, position: 20 }]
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

  const store = {
    members: {
      doc: (id) => ({
        async get() {
          return {
            exists: true,
            data: () => ({
              discordId: id,
              isMember: true,
              elo: 1400,
              xp: 800,
              clanRankId: 'tier_1',
              clanRankName: 'Tier 1',
              clanRankOrder: 1
            }),
            get: (f) => (f === 'isMember' ? true : undefined)
          };
        },
        async update(patch) {
          updatedDocs.push(patch);
        },
        async set(patch) {
          updatedDocs.push(patch);
        }
      })
    },
    logs: {
      doc: () => ({ async set() {} })
    }
  };

  const context = {
    store,
    configManager: {
      async getState() {
        return {
          rankTiers: [
            { id: 'tier_1', name: 'Tier 1', order: 1, minElo: 1000, minXp: 0, roleId: 'role_tier1' },
            { id: 'tier_2', name: 'Tier 2', order: 2, minElo: 1300, minXp: 500, roleId: 'role_tier2' },
            { id: 'tier_3', name: 'Tier 3', order: 3, minElo: 2000, minXp: 5000, roleId: 'role_above_bot' }
          ]
        };
      }
    }
  };

  const tier = await syncMemberRankRole(context, guild, '111111111111111111');
  assert.equal(tier.id, 'tier_2');
  assert.deepEqual(removedRoles, ['role_tier1']);
  assert.deepEqual(addedRoles, ['role_tier2']);
  assert.equal(updatedDocs[0].clanRankId, 'tier_2');
});

test('/warnings handles null and valid createdAt timestamps without crashing', async () => {
  let replyPayload = null;
  const interaction = {
    member: {
      id: 'mod1',
      guild: { ownerId: 'owner' },
      roles: { cache: new Map() },
      permissions: { has: () => true }
    },
    options: {
      getUser: () => ({
        id: 'u1',
        username: 'PlayerOne',
        displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png'
      })
    },
    async reply(payload) {
      replyPayload = payload;
    }
  };

  const docs = [
    {
      id: 'case_1',
      data: () => ({
        reason: 'Pending timestamp warning',
        moderatorId: 'mod1',
        createdAt: null
      })
    },
    {
      id: 'case_2',
      data: () => ({
        reason: 'Valid timestamp warning',
        moderatorId: 'mod1',
        createdAt: { toMillis: () => 1700000000000 }
      })
    }
  ];

  const context = {
    configManager: { async getState() { return { general: {} }; } },
    store: {
      moderation: {
        where: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                async get() {
                  return { empty: false, size: docs.length, docs };
                }
              })
            })
          })
        })
      }
    }
  };

  await warningsCommand.execute(interaction, context);
  assert.ok(replyPayload?.embeds?.[0]);
  const desc = replyPayload.embeds[0].data.description;
  assert.match(desc, /Pending timestamp warning/);
  assert.match(desc, /Valid timestamp warning/);
});

test('zenyth-bot source contains no TODOs or private key literals', () => {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js')) files.push(p);
    }
  }
  walk(srcRoot);

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(/\bTODO\b/i.test(text), false, `Found TODO in ${file}`);
    assert.equal(/BEGIN PRIVATE KEY/.test(text), false, `Found private key literal in ${file}`);
  }
});
