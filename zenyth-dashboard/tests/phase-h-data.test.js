import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  computeWinRate,
  formatDateTime,
  formatShortDate,
  memberAvatarUrl,
  serializeTimestamp
} from '../src/lib/formatters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dashboardRoot = path.resolve(__dirname, '..');

test('computeWinRate calculates accurate percentages and handles zero matches', () => {
  assert.equal(computeWinRate(0, 0, 0), 0);
  assert.equal(computeWinRate(3, 1, 0), 75);
  assert.equal(computeWinRate(2, 1, 1), 50);
  assert.equal(computeWinRate(1, 2, 0), 33.3);
});

test('serializeTimestamp normalizes Firestore, Date, and ISO timestamps', () => {
  assert.equal(serializeTimestamp(null), null);
  assert.equal(serializeTimestamp('2026-12-01T00:00:00.000Z'), '2026-12-01T00:00:00.000Z');
  assert.equal(
    serializeTimestamp({ toDate: () => new Date('2026-12-01T12:00:00.000Z') }),
    '2026-12-01T12:00:00.000Z'
  );
  assert.equal(
    serializeTimestamp({ _seconds: 1700000000 }),
    new Date(1700000000 * 1000).toISOString()
  );
  assert.notEqual(formatShortDate('2026-12-01T00:00:00.000Z'), 'Unavailable');
  assert.notEqual(formatDateTime('2026-12-01T00:00:00.000Z'), 'Unavailable');
});

test('memberAvatarUrl builds real Discord CDN URLs with safe default fallback', () => {
  assert.equal(
    memberAvatarUrl({ discordId: '123456789012345678', avatar: 'hash_abc' }),
    'https://cdn.discordapp.com/avatars/123456789012345678/hash_abc.png?size=128'
  );
  assert.equal(
    memberAvatarUrl({ discordId: '123456789012345678', avatar: null }),
    'https://cdn.discordapp.com/embed/avatars/0.png'
  );
});

test('all required dashboard pages and API route files exist', () => {
  const requiredFiles = [
    'src/app/page.js',
    'src/app/login/page.js',
    'src/app/dashboard/page.js',
    'src/app/leaderboard/page.js',
    'src/app/roster/page.js',
    'src/app/matches/page.js',
    'src/app/api/auth/discord/route.js',
    'src/app/api/auth/callback/route.js',
    'src/app/api/auth/logout/route.js',
    'src/app/api/me/route.js',
    'src/app/api/leaderboard/route.js',
    'src/app/api/roster/route.js',
    'src/app/api/matches/route.js'
  ];
  for (const rel of requiredFiles) {
    assert.equal(fs.existsSync(path.join(dashboardRoot, rel)), true, `Missing required file: ${rel}`);
  }
});
