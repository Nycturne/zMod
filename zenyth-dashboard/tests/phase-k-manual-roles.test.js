import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyExplicitWebsiteRoleChanges,
  assignMemberRolesAsOwner
} from '../src/lib/owner-sync.js';

function createDashboardRoleMockRefs(initial = {}) {
  const cols = new Map();
  let seq = 0;
  function colMap(name) {
    if (!cols.has(name)) cols.set(name, new Map());
    return cols.get(name);
  }
  for (const [k, docs] of Object.entries(initial)) {
    const m = colMap(k);
    for (const [id, data] of Object.entries(docs)) m.set(id, structuredClone(data));
  }
  function makeCol(name) {
    const m = colMap(name);
    return {
      doc: (id = `doc_${++seq}`) => ({
        id,
        async get() {
          const d = m.get(id);
          return { id, exists: d !== undefined, data: () => (d ? structuredClone(d) : undefined), get: (f) => d?.[f] };
        },
        async set(val, opts = {}) {
          const cur = m.get(id) ?? {};
          m.set(id, opts.merge ? { ...cur, ...structuredClone(val) } : structuredClone(val));
        }
      }),
      _all: () => [...m.values()]
    };
  }
  return {
    members: makeCol('members'),
    config: makeCol('config'),
    logs: makeCol('logs')
  };
}

const TEST_ENV = {
  guildId: '1527208292844179617',
  clientId: '1579184050009022466',
  botToken: 'fake_token',
  ownerDiscordId: '1533505317332062550'
};

const ROLE_A = '100000000000000010';
const ROLE_S = '100000000000000011';
const ROLE_CUSTOM = '100000000000000012';
const ROLE_ADMIN_ABOVE = '100000000000000099';
const ROLE_MGR = '100000000000000020';

function makeRolesMap() {
  return new Map([
    [ROLE_A, { id: ROLE_A, name: '✦ A • Advanced', position: 4, managed: false }],
    [ROLE_S, { id: ROLE_S, name: '✦ S • Elite', position: 5, managed: false }],
    [ROLE_CUSTOM, { id: ROLE_CUSTOM, name: 'Custom Supporter', position: 2, managed: false }],
    [ROLE_MGR, { id: ROLE_MGR, name: 'Manager', position: 6, managed: false }],
    [ROLE_ADMIN_ABOVE, { id: ROLE_ADMIN_ABOVE, name: 'Server Admin', position: 50, managed: false }]
  ]);
}

test('Case 8: Website owner explicitly changes a member rank/role, preserves unrelated roles, verifies Discord, updates DB, and logs', async () => {
  let discordMemberRoles = [ROLE_A, ROLE_CUSTOM];
  const targetId = '200000000000000001';
  const refs = createDashboardRoleMockRefs({
    members: {
      [targetId]: {
        discordId: targetId,
        username: 'targetUser',
        isMember: true,
        elo: 1200,
        xp: 200,
        discordRoles: [...discordMemberRoles]
      }
    }
  });

  // Explicit request: remove A, add S (leaving ROLE_CUSTOM untouched)
  const res = await applyExplicitWebsiteRoleChanges(
    TEST_ENV,
    {
      actorDiscordId: TEST_ENV.ownerDiscordId,
      targetDiscordId: targetId,
      addRoleIds: [ROLE_S],
      removeRoleIds: [ROLE_A]
    },
    {
      refs,
      fetchGuildRolesMap: async () => makeRolesMap(),
      fetchBotRoleCapabilities: async () => ({ hasManageRoles: true, botHighestPosition: 20 }),
      verifyGuildMemberWithBot: async () => ({ user: { id: targetId }, roles: [...discordMemberRoles] }),
      updateGuildMemberRoles: async (_env, _uid, nextRoles) => {
        discordMemberRoles = [...nextRoles];
        return { ok: true, status: 200 };
      }
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.deepEqual(discordMemberRoles.sort(), [ROLE_CUSTOM, ROLE_S].sort());
  assert.equal(res.member.competitiveRank.id, 's_elite');
  assert.equal(res.member.competitiveRank.source, 'owner_dashboard');

  const logs = refs.logs._all();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].action, 'website_roles_updated');
  assert.equal(logs[0].actorId, TEST_ENV.ownerDiscordId);
  assert.deepEqual(logs[0].details.oldRoles.sort(), [ROLE_A, ROLE_CUSTOM].sort());
  assert.deepEqual(logs[0].details.newRoles.sort(), [ROLE_CUSTOM, ROLE_S].sort());
  assert.equal(logs[0].details.result, 'success');

  // Verify adding a second rank role via assignMemberRolesAsOwner does NOT strip existing competitive rank unless removed explicitly
  const res2 = await assignMemberRolesAsOwner(
    TEST_ENV,
    {
      actorDiscordId: TEST_ENV.ownerDiscordId,
      targetDiscordId: targetId,
      clanRoleKeys: ['manager'],
      competitiveRankId: 'a_advanced'
    },
    {
      refs,
      fetchGuildRolesMap: async () => makeRolesMap(),
      fetchBotRoleCapabilities: async () => ({ hasManageRoles: true, botHighestPosition: 20 }),
      verifyGuildMemberWithBot: async () => ({ user: { id: targetId }, roles: [...discordMemberRoles] }),
      updateGuildMemberRoles: async (_env, _uid, nextRoles) => {
        discordMemberRoles = [...nextRoles];
        return { ok: true, status: 200 };
      }
    }
  );
  assert.equal(res2.ok, true);
  assert.equal(discordMemberRoles.includes(ROLE_S), true);
  assert.equal(discordMemberRoles.includes(ROLE_A), true);
  assert.equal(discordMemberRoles.includes(ROLE_MGR), true);
  assert.equal(discordMemberRoles.includes(ROLE_CUSTOM), true);
});

test('Case 9: Failed Discord role change or unmanageable hierarchy leaves existing Discord and Firestore roles intact and logs failure', async () => {
  const initialRoles = [ROLE_A, ROLE_CUSTOM];
  let discordMemberRoles = [...initialRoles];
  const targetId = '200000000000000002';
  const refs = createDashboardRoleMockRefs({
    members: {
      [targetId]: { discordId: targetId, username: 'targetUser2', isMember: true, discordRoles: [...initialRoles] }
    }
  });

  // 9a. Hierarchy failure prevents patching Discord
  let patchCalled = false;
  const hierarchyFail = await applyExplicitWebsiteRoleChanges(
    TEST_ENV,
    {
      actorDiscordId: TEST_ENV.ownerDiscordId,
      targetDiscordId: targetId,
      addRoleIds: [ROLE_ADMIN_ABOVE]
    },
    {
      refs,
      fetchGuildRolesMap: async () => makeRolesMap(),
      fetchBotRoleCapabilities: async () => ({ hasManageRoles: true, botHighestPosition: 20 }),
      verifyGuildMemberWithBot: async () => ({ user: { id: targetId }, roles: [...discordMemberRoles] }),
      updateGuildMemberRoles: async () => { patchCalled = true; return { ok: true }; }
    }
  );
  assert.equal(hierarchyFail.ok, false);
  assert.equal(hierarchyFail.status, 403);
  assert.equal(patchCalled, false);
  assert.deepEqual(discordMemberRoles, initialRoles);

  // 9b. Discord PATCH 500 error leaves Discord & Firestore untouched and records failure audit log
  const discordErr = await applyExplicitWebsiteRoleChanges(
    TEST_ENV,
    {
      actorDiscordId: TEST_ENV.ownerDiscordId,
      targetDiscordId: targetId,
      addRoleIds: [ROLE_S]
    },
    {
      refs,
      fetchGuildRolesMap: async () => makeRolesMap(),
      fetchBotRoleCapabilities: async () => ({ hasManageRoles: true, botHighestPosition: 20 }),
      verifyGuildMemberWithBot: async () => ({ user: { id: targetId }, roles: [...discordMemberRoles] }),
      updateGuildMemberRoles: async () => ({ ok: false, status: 500, error: 'Discord 500' })
    }
  );
  assert.equal(discordErr.ok, false);
  assert.equal(discordErr.status, 502);
  assert.deepEqual((await refs.members.doc(targetId).get()).get('discordRoles'), initialRoles);
  assert.equal(refs.logs._all()[0].action, 'website_roles_failed');
  assert.equal(refs.logs._all()[0].details.result, 'failed');
});

test('Case 10: Unauthorized website user (even with Manager role) is strictly rejected with 403 and no Discord changes occur', async () => {
  let discordCalls = 0;
  const refs = createDashboardRoleMockRefs({
    members: {
      '200000000000000003': { discordId: '200000000000000003', isMember: true, discordRoles: [ROLE_A] }
    }
  });

  const nonOwnerActor = '999999999999999999'; // Not ZENYTH_OWNER_DISCORD_ID
  const res = await applyExplicitWebsiteRoleChanges(
    TEST_ENV,
    {
      actorDiscordId: nonOwnerActor,
      targetDiscordId: '200000000000000003',
      addRoleIds: [ROLE_S]
    },
    {
      refs,
      updateGuildMemberRoles: async () => { discordCalls += 1; return { ok: true }; }
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.equal(discordCalls, 0);
});
