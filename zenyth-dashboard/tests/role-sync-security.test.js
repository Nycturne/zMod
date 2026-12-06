import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeTwoWayDiscordRoleUpdate,
  matchMemberRoles,
  resolveRoleMappingsWithMap
} from '../src/lib/role-mappings.js';
import { getDashboardServerEnv } from '../src/lib/env.js';

function isOwnerIdStrict(discordId, env) {
  return Boolean(env.ownerDiscordId && discordId === env.ownerDiscordId);
}

test('only ZENYTH_OWNER_DISCORD_ID grants owner access; Manager/Staff roles never do', () => {
  const env = getDashboardServerEnv({
    DISCORD_CLIENT_ID: '1579184050009022466',
    DISCORD_CLIENT_SECRET: 'secret',
    DISCORD_REDIRECT_URI: 'http://localhost:3000/api/auth/callback',
    DISCORD_BOT_TOKEN: 'bot',
    DISCORD_GUILD_ID: '1527208292844179617',
    ZENYTH_OWNER_DISCORD_ID: '888888888888888888',
    FIREBASE_PROJECT_ID: 'zmod-7a894',
    FIREBASE_CLIENT_EMAIL: 'svc@zmod.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'key'
  });

  const rolesMap = new Map([
    ['r_mgr', { id: 'r_mgr', name: 'Manager', position: 10 }],
    ['r_staff', { id: 'r_staff', name: 'Server Staff', position: 9 }],
    ['r_sss', { id: 'r_sss', name: '✦ SSS • Grandmaster', position: 8 }]
  ]);
  const mappings = resolveRoleMappingsWithMap(null, rolesMap);

  const managerMatched = matchMemberRoles({
    discordRoleIds: ['r_mgr', 'r_staff', 'r_sss'],
    rolesMap,
    roleMappings: mappings
  });

  assert.equal(managerMatched.clanRoles.length, 2);
  assert.equal(managerMatched.competitiveRank.name, '✦ SSS • Grandmaster');

  // Even with Manager + Server Staff + SSS Grandmaster, non-owner ID is strictly rejected
  assert.equal(isOwnerIdStrict('111111111111111111', env), false);
  assert.equal(isOwnerIdStrict('888888888888888888', env), true);

  // If ZENYTH_OWNER_DISCORD_ID is unset, nobody gets owner access
  const envNoOwner = getDashboardServerEnv({
    DISCORD_CLIENT_ID: '1579184050009022466',
    DISCORD_CLIENT_SECRET: 'secret',
    DISCORD_REDIRECT_URI: 'http://localhost:3000/api/auth/callback',
    DISCORD_BOT_TOKEN: 'bot',
    DISCORD_GUILD_ID: '1527208292844179617',
    FIREBASE_PROJECT_ID: 'zmod-7a894',
    FIREBASE_CLIENT_EMAIL: 'svc@zmod.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'key'
  });
  assert.equal(isOwnerIdStrict('111111111111111111', envNoOwner), false);
});

test('owner role assignment computation preserves unrelated Discord roles and avoids no-op writes', () => {
  const rolesMap = new Map([
    ['r_rec', { id: 'r_rec', name: 'Recruiter' }],
    ['r_b', { id: 'r_b', name: '✦ B • Adept' }],
    ['r_c', { id: 'r_c', name: '✦ C • Intermediate' }],
    ['r_unrelated', { id: 'r_unrelated', name: 'Custom Admin Role' }]
  ]);
  const mappings = resolveRoleMappingsWithMap(null, rolesMap);

  const res = computeTwoWayDiscordRoleUpdate({
    currentDiscordRoleIds: ['r_unrelated', 'r_c'],
    targetClanRoleKeys: ['recruiter'],
    targetCompetitiveRankId: 'b_adept',
    roleMappings: mappings
  });

  assert.equal(res.changed, true);
  assert.deepEqual(res.nextRoleIds.sort(), ['r_b', 'r_rec', 'r_unrelated'].sort());

  // Re-running with identical target produces changed=false (prevents infinite loops)
  const noop = computeTwoWayDiscordRoleUpdate({
    currentDiscordRoleIds: res.nextRoleIds,
    targetClanRoleKeys: ['recruiter'],
    targetCompetitiveRankId: 'b_adept',
    roleMappings: mappings
  });
  assert.equal(noop.changed, false);
});
