import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getOAuthStateCookieOptions,
  getSessionCookieOptions,
  hashSessionToken
} from '../src/lib/session-crypto.js';
import { verifyGuildMemberWithBot } from '../src/lib/discord.js';
import { computeWinRate } from '../src/lib/formatters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dashboardRoot = path.resolve(__dirname, '..');

test('cookie security options enforce HttpOnly, SameSite=Lax, and production Secure flag', () => {
  const prodSession = getSessionCookieOptions({ isProduction: true, sessionMaxAgeSec: 604800 });
  assert.equal(prodSession.httpOnly, true);
  assert.equal(prodSession.secure, true);
  assert.equal(prodSession.sameSite, 'lax');
  assert.equal(prodSession.path, '/');

  const devState = getOAuthStateCookieOptions({ isProduction: false });
  assert.equal(devState.httpOnly, true);
  assert.equal(devState.secure, false);
  assert.equal(devState.maxAge, 600);
});

test('verifyGuildMemberWithBot rejects non-members (404) and returns member for valid members (200)', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      assert.match(url, /\/guilds\/1527208292844179617\/members\//);
      assert.equal(init.headers.Authorization, 'Bot bot_secret');
      if (url.endsWith('/nonmember')) {
        return new Response(JSON.stringify({ message: 'Unknown Member' }), { status: 404 });
      }
      return new Response(
        JSON.stringify({ user: { id: 'valid_user', username: 'ZenythAce' }, roles: ['r1'] }),
        { status: 200 }
      );
    };

    const env = { guildId: '1527208292844179617', botToken: 'bot_secret' };
    const nonMember = await verifyGuildMemberWithBot(env, 'nonmember');
    assert.equal(nonMember, null);

    const validMember = await verifyGuildMemberWithBot(env, 'valid_user');
    assert.equal(validMember.user.username, 'ZenythAce');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('session hashing is irreversible and computeWinRate matches leaderboard expectations', () => {
  const token = 'a'.repeat(64);
  const hash = hashSessionToken(token);
  assert.equal(hash.length, 64);
  assert.notEqual(hash, token);
  assert.equal(computeWinRate(10, 5, 5), 50);
});

test('dashboard source contains no TODOs, secrets, or NEXT_PUBLIC_ secret leaks', () => {
  const srcRoot = path.join(dashboardRoot, 'src');
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) files.push(p);
    }
  }
  walk(srcRoot);

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(/\bTODO\b/i.test(text), false, `Found TODO in ${file}`);
    assert.equal(/BEGIN PRIVATE KEY/.test(text), false, `Found private key literal in ${file}`);
    assert.equal(/NEXT_PUBLIC_.*(SECRET|TOKEN|PRIVATE_KEY)/i.test(text), false, `Found NEXT_PUBLIC secret in ${file}`);
  }
});
