import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getDashboardServerEnv } from '../src/lib/env.js';
import {
  checkRateLimit,
  timingSafeEqualStrings,
  verifySameOrigin
} from '../src/lib/security.js';
import { buildDiscordAuthorizeUrl } from '../src/lib/discord.js';
import { generateOpaqueToken, hashSessionToken } from '../src/lib/session-crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dashboardRoot = path.resolve(__dirname, '..');

test('getDashboardServerEnv validates all required OAuth and Firebase variables', () => {
  assert.throws(() => getDashboardServerEnv({}), /Missing required dashboard environment variable/);
  assert.throws(
    () =>
      getDashboardServerEnv({
        DISCORD_CLIENT_ID: '1579184050009022466',
        DISCORD_CLIENT_SECRET: 'sec',
        DISCORD_REDIRECT_URI: 'ftp://bad.example.com/cb',
        DISCORD_BOT_TOKEN: 'bot',
        DISCORD_GUILD_ID: '1527208292844179617',
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'e@p.iam.gserviceaccount.com',
        FIREBASE_PRIVATE_KEY: 'key'
      }),
    /http or https/
  );

  const env = getDashboardServerEnv({
    DISCORD_CLIENT_ID: '1579184050009022466',
    DISCORD_CLIENT_SECRET: 'sec',
    DISCORD_REDIRECT_URI: 'http://localhost:3000/api/auth/callback',
    DISCORD_BOT_TOKEN: 'bot',
    DISCORD_GUILD_ID: '1527208292844179617',
    FIREBASE_PROJECT_ID: 'p',
    FIREBASE_CLIENT_EMAIL: 'e@p.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'key',
    SESSION_TTL_DAYS: '14'
  });
  assert.equal(env.sessionCookieName, 'zenyth_session');
  assert.equal(env.sessionMaxAgeSec, 14 * 86400);
});

test('security helpers verify timing-safe strings, rate limits, and same-origin CSRF', () => {
  assert.equal(timingSafeEqualStrings('abc123', 'abc123'), true);
  assert.equal(timingSafeEqualStrings('abc123', 'abc124'), false);
  assert.equal(timingSafeEqualStrings('short', 'muchlonger'), false);

  const k = `test_rl_${Date.now()}`;
  assert.equal(checkRateLimit(k, { limit: 2, windowMs: 10000, nowMs: 1000 }).allowed, true);
  assert.equal(checkRateLimit(k, { limit: 2, windowMs: 10000, nowMs: 2000 }).allowed, true);
  const blocked = checkRateLimit(k, { limit: 2, windowMs: 10000, nowMs: 3000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  const goodReq = {
    headers: new Headers({
      host: 'localhost:3000',
      origin: 'http://localhost:3000'
    })
  };
  const evilReq = {
    headers: new Headers({
      host: 'localhost:3000',
      origin: 'https://evil.example.com'
    })
  };
  assert.equal(verifySameOrigin(goodReq, ['http://localhost:3000']), true);
  assert.equal(verifySameOrigin(evilReq, ['http://localhost:3000']), false);
});

test('Discord authorize URL and session token hashing work deterministically', () => {
  const url = new URL(
    buildDiscordAuthorizeUrl(
      {
        clientId: '1579184050009022466',
        redirectUri: 'http://localhost:3000/api/auth/callback'
      },
      'state_xyz'
    )
  );
  assert.equal(url.origin, 'https://discord.com');
  assert.equal(url.searchParams.get('scope'), 'identify');
  assert.equal(url.searchParams.get('state'), 'state_xyz');

  const raw = generateOpaqueToken(32);
  assert.equal(raw.length, 64);
  const h1 = hashSessionToken(raw);
  const h2 = hashSessionToken(raw);
  assert.equal(h1, h2);
  assert.notEqual(h1, raw);
});

test('dashboard .env.example never exposes secrets via NEXT_PUBLIC_', () => {
  const content = fs.readFileSync(path.join(dashboardRoot, '.env.example'), 'utf8');
  assert.equal(/NEXT_PUBLIC_/i.test(content), false);
});
