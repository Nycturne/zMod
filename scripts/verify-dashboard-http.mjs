import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const dashboardRoot = path.join(repoRoot, 'zenyth-dashboard');

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = JSON.parse(val);
    }
    out[key] = val;
  }
  return out;
}

function scanBuiltClientChunksForSecrets() {
  const staticDir = path.join(dashboardRoot, '.next', 'static');
  assert.equal(fs.existsSync(staticDir), true, '.next/static must exist (run npm run build first)');

  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js')) files.push(p);
    }
  }
  walk(staticDir);
  assert.ok(files.length > 0, 'Expected compiled client JS chunks');

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/BEGIN PRIVATE KEY/.test(content), false, `Secret key leaked in client chunk: ${file}`);
    assert.equal(/firebase-adminsdk/.test(content), false, `Admin service email leaked in client chunk: ${file}`);
    assert.equal(/DISCORD_CLIENT_SECRET/.test(content), false, `Client secret identifier leaked in chunk: ${file}`);
  }
  console.log(`Static secret scan PASSED across ${files.length} compiled client JS chunk(s).`);
}

async function waitForServer(baseUrl, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/login`);
      if (res.status === 200) return;
    } catch {
      // keep polling until Next.js server listens
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Next.js server did not become ready within ${timeoutMs}ms`);
}

async function main() {
  scanBuiltClientChunksForSecrets();

  const localEnv = parseEnvFile(path.join(dashboardRoot, '.env.local'));
  const botEnv = parseEnvFile(path.join(repoRoot, 'zenyth-bot', '.env'));

  const guildId = localEnv.DISCORD_GUILD_ID || botEnv.DISCORD_GUILD_ID || '1527208292844179617';
  const firebaseProjectId = localEnv.FIREBASE_PROJECT_ID;
  const firebaseClientEmail = localEnv.FIREBASE_CLIENT_EMAIL;
  const firebasePrivateKey = localEnv.FIREBASE_PRIVATE_KEY;

  if (!firebaseProjectId || !firebaseClientEmail || !firebasePrivateKey) {
    throw new Error('Firebase Admin credentials must be configured in zenyth-dashboard/.env.local.');
  }

  const testEnv = {
    ...process.env,
    NODE_ENV: 'production',
    DISCORD_CLIENT_ID: localEnv.DISCORD_CLIENT_ID || botEnv.DISCORD_CLIENT_ID || '1579184050009022466',
    DISCORD_CLIENT_SECRET: localEnv.DISCORD_CLIENT_SECRET || 'qa_dummy_oauth_secret_for_local_http_test',
    DISCORD_REDIRECT_URI: 'http://127.0.0.1:3199/api/auth/callback',
    DISCORD_BOT_TOKEN: localEnv.DISCORD_BOT_TOKEN || 'qa_dummy_bot_token_for_local_http_test',
    DISCORD_GUILD_ID: guildId,
    ZENYTH_OWNER_DISCORD_ID: '999999999999999902',
    FIREBASE_PROJECT_ID: firebaseProjectId,
    FIREBASE_CLIENT_EMAIL: firebaseClientEmail,
    FIREBASE_PRIVATE_KEY: firebasePrivateKey,
    SESSION_COOKIE_NAME: 'zenyth_session'
  };

  // Initialize Firebase Admin SDK directly to seed and clean isolated QA test docs
  const requireFromDashboard = createRequire(path.join(dashboardRoot, 'package.json'));
  const { initializeApp, cert, getApps } = requireFromDashboard('firebase-admin/app');
  const { getFirestore } = requireFromDashboard('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({
    credential: cert({
      projectId: firebaseProjectId,
      clientEmail: firebaseClientEmail,
      privateKey: firebasePrivateKey.replace(/\\n/g, '\n')
    })
  });
  const db = getFirestore(app);

  const qaMemberId = '999999999999999901';
  const qaOwnerId = '999999999999999902';
  const qaMatchId = 'qa_test_match_001';
  const qaGwId = 'qa_test_gw_001';
  const qaEvId = 'qa_test_ev_001';
  const qaModId = 'qa_test_mod_001';
  const qaSugId = 'qa_test_sug_001';
  const qaPollId = 'qa_test_poll_001';
  const qaTierId = '_qa_temp_tier';
  const validRawToken = 'qa_valid_token_' + 'a'.repeat(50);
  const validHash = createHash('sha256').update(validRawToken).digest('hex');
  const ownerRawToken = 'qa_owner_token_' + 'c'.repeat(50);
  const ownerHash = createHash('sha256').update(ownerRawToken).digest('hex');
  const expiredRawToken = 'qa_expired_token_' + 'b'.repeat(48);
  const expiredHash = createHash('sha256').update(expiredRawToken).digest('hex');

  const qaMemberRef = db.doc(`guilds/${guildId}/members/${qaMemberId}`);
  const qaOwnerRef = db.doc(`guilds/${guildId}/members/${qaOwnerId}`);
  const qaActRef = db.doc(`guilds/${guildId}/activity/${qaMemberId}`);
  const qaMatchRef = db.doc(`guilds/${guildId}/matches/${qaMatchId}`);
  const qaGwRef = db.doc(`guilds/${guildId}/giveaways/${qaGwId}`);
  const qaEvRef = db.doc(`guilds/${guildId}/events/${qaEvId}`);
  const qaModRef = db.doc(`guilds/${guildId}/moderation/${qaModId}`);
  const qaSugRef = db.doc(`guilds/${guildId}/suggestions/${qaSugId}`);
  const qaPollRef = db.doc(`guilds/${guildId}/polls/${qaPollId}`);
  const qaTierRef = db.doc(`guilds/${guildId}/rankTiers/${qaTierId}`);
  const websiteConfigRef = db.doc(`guilds/${guildId}/config/website`);
  const prevWebsiteSnap = await websiteConfigRef.get();
  const validSessionRef = db.doc(`guilds/${guildId}/sessions/${validHash}`);
  const ownerSessionRef = db.doc(`guilds/${guildId}/sessions/${ownerHash}`);
  const expiredSessionRef = db.doc(`guilds/${guildId}/sessions/${expiredHash}`);

  const nextBin = path.join(dashboardRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
  const child = spawn(process.execPath, [nextBin, 'start', '-p', '3199', '-H', '127.0.0.1'], {
    cwd: dashboardRoot,
    env: testEnv,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stderr.on('data', (chunk) => process.stderr.write(`[next-start] ${chunk}`));

  const baseUrl = 'http://127.0.0.1:3199';

  try {
    await Promise.all([
      qaMemberRef.set({
        discordId: qaMemberId,
        username: 'qa_test_member',
        globalName: 'QA Test Member',
        avatar: null,
        roles: [],
        isMember: true,
        elo: 1250,
        xp: 400,
        points: 35,
        wins: 3,
        losses: 1,
        draws: 0,
        matchesPlayed: 4,
        clanRankId: 'unranked',
        clanRankName: 'Unranked',
        clanRankOrder: 0,
        clanRoles: [
          { id: 'manager', key: 'manager', name: 'Manager', roleId: null },
          { id: 'server_staff', key: 'server_staff', name: 'Server Staff', roleId: null }
        ],
        // Even if someone tampers DB isOwner=true, only ZENYTH_OWNER_DISCORD_ID authorizes owner access
        isOwner: true,
        adminPermissions: ['forged_perm'],
        joinedAt: new Date('2026-01-01T00:00:00Z')
      }),
      qaOwnerRef.set({
        discordId: qaOwnerId,
        username: 'qa_owner_member',
        globalName: 'QA Owner',
        avatar: null,
        roles: [],
        isMember: true,
        elo: 1500,
        xp: 1000,
        points: 100,
        wins: 5,
        losses: 0,
        draws: 0,
        matchesPlayed: 5,
        clanRankId: 'sss_grandmaster',
        clanRankName: '✦ SSS • Grandmaster',
        clanRankOrder: 7,
        joinedAt: new Date('2026-01-01T00:00:00Z')
      }),
      validSessionRef.set({
        sessionHash: validHash,
        discordId: qaMemberId,
        guildId,
        createdAt: new Date(),
        lastAccessedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600_000)
      }),
      ownerSessionRef.set({
        sessionHash: ownerHash,
        discordId: qaOwnerId,
        guildId,
        createdAt: new Date(),
        lastAccessedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600_000)
      }),
      expiredSessionRef.set({
        sessionHash: expiredHash,
        discordId: qaMemberId,
        guildId,
        createdAt: new Date(Date.now() - 7200_000),
        lastAccessedAt: new Date(Date.now() - 7200_000),
        expiresAt: new Date(Date.now() - 60_000)
      }),
      qaActRef.set({
        discordId: qaMemberId,
        isMember: true,
        totalXp: 400,
        level: 2,
        matchXp: 50
      }),
      qaMatchRef.set({
        matchId: qaMatchId,
        matchType: '1v1',
        outcome: 'win',
        player1Id: qaMemberId,
        player2Id: qaOwnerId,
        winnerId: qaMemberId,
        loserId: qaOwnerId,
        eloChanges: { [qaMemberId]: 16, [qaOwnerId]: -16 },
        pointsAwarded: { [qaMemberId]: 10, [qaOwnerId]: 0 },
        xpAwarded: { [qaMemberId]: 50, [qaOwnerId]: 20 },
        status: 'completed',
        note: 'qa initial',
        createdAt: new Date()
      }),
      qaGwRef.set({
        id: qaGwId,
        prize: 'QA Prize',
        winnerCount: 1,
        entries: [qaMemberId],
        status: 'active',
        endAt: new Date(Date.now() + 60_000),
        createdAt: new Date()
      }),
      qaEvRef.set({
        id: qaEvId,
        title: 'QA Event',
        description: 'Initial',
        startsAt: new Date(Date.now() + 3600_000),
        registrations: [qaMemberId],
        attendees: [],
        xpReward: 100,
        status: 'scheduled',
        createdAt: new Date()
      }),
      qaModRef.set({
        id: qaModId,
        type: 'warn',
        targetId: qaMemberId,
        moderatorId: qaOwnerId,
        reason: 'QA initial reason',
        createdAt: new Date()
      }),
      qaSugRef.set({
        id: qaSugId,
        authorId: qaMemberId,
        content: 'QA suggestion',
        status: 'open',
        createdAt: new Date()
      }),
      qaPollRef.set({
        id: qaPollId,
        question: 'QA poll?',
        options: [{ index: 0, label: 'Yes' }, { index: 1, label: 'No' }],
        votes: {},
        status: 'active',
        createdAt: new Date()
      })
    ]);

    await waitForServer(baseUrl);

    // 1. Security headers & landing page
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(homeRes.headers.get('x-powered-by'), null);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /ZENYTH/);
    assert.equal(homeHtml.includes(validRawToken), false);

    // 2. Login error display
    const loginErrRes = await fetch(`${baseUrl}/login?error=not_member`);
    assert.equal(loginErrRes.status, 200);
    const loginHtml = await loginErrRes.text();
    assert.match(loginHtml, /not a member of the Zenyth Discord server/i);

    // 3. Unauthorized API access blocked on all protected endpoints
    for (const apiPath of ['/api/me', '/api/leaderboard', '/api/roster', '/api/matches']) {
      const unauthRes = await fetch(`${baseUrl}${apiPath}`);
      assert.equal(unauthRes.status, 401, `Expected 401 for unauthenticated ${apiPath}`);
      assert.match(unauthRes.headers.get('cache-control') || '', /no-store/);
    }

    // 4. Forged session cookie rejected
    const forgedRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: 'zenyth_session=forged_invalid_token' }
    });
    assert.equal(forgedRes.status, 401);

    // 5. Expired session cookie rejected AND deleted from Firestore
    const expiredRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: `zenyth_session=${expiredRawToken}` }
    });
    assert.equal(expiredRes.status, 401);
    const expiredSnapAfter = await expiredSessionRef.get();
    assert.equal(expiredSnapAfter.exists, false, 'Expired session must be deleted on access');

    // 6. OAuth callback rejects invalid state
    const cbRes = await fetch(`${baseUrl}/api/auth/callback?code=fake&state=wrong`, {
      redirect: 'manual'
    });
    assert.equal(cbRes.status, 307);
    assert.match(cbRes.headers.get('location') || '', /\/login\?error=oauth_state/);

    // 7. Cross-origin CSRF logout blocked
    const csrfLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' }
    });
    assert.equal(csrfLogout.status, 403);

    // 8. Authenticated API access with valid QA session returns real data & accurate win rate
    const meRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.discordId, qaMemberId);
    assert.equal(meJson.user.elo, 1250);
    assert.equal(meJson.user.winRate, 75);

    const lbRes = await fetch(`${baseUrl}/api/leaderboard?by=elo&page=1&pageSize=10`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(lbRes.status, 200);
    const lbJson = await lbRes.json();
    assert.ok(Array.isArray(lbJson.items) && lbJson.items.length >= 1);

    const rosterRes = await fetch(`${baseUrl}/api/roster?search=qa_test_member`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(rosterRes.status, 200);
    const rosterJson = await rosterRes.json();
    assert.equal(rosterJson.items.some((m) => m.discordId === qaMemberId), true);

    const matchesRes = await fetch(`${baseUrl}/api/matches?scope=mine`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(matchesRes.status, 200);
    const matchesJson = await matchesRes.json();
    assert.ok(Array.isArray(matchesJson.items));

    // 9. Manager / Server Staff / forged DB isOwner=true MUST be denied owner access (403)
    assert.equal(meJson.user.isOwner, false);
    const nonOwnerApi = await fetch(`${baseUrl}/api/owner/members`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(nonOwnerApi.status, 403);
    const nonOwnerPost = await fetch(`${baseUrl}/api/owner/members/${qaMemberId}/roles`, {
      method: 'POST',
      headers: {
        Cookie: `zenyth_session=${validRawToken}`,
        'Content-Type': 'application/json',
        Origin: baseUrl
      },
      body: JSON.stringify({ clanRoleKeys: ['manager'], competitiveRankId: 'sss_grandmaster' })
    });
    assert.equal(nonOwnerPost.status, 403);
    const nonOwnerPage = await fetch(`${baseUrl}/owner`, {
      headers: { Cookie: `zenyth_session=${validRawToken}` }
    });
    assert.equal(nonOwnerPage.status, 200);
    assert.match(await nonOwnerPage.text(), /Owner Authorization Required/i);

    // 10. Configured ZENYTH_OWNER_DISCORD_ID accesses /api/owner/members, /api/owner/overview & editing ops
    const ownerHeaders = {
      Cookie: `zenyth_session=${ownerRawToken}`,
      'Content-Type': 'application/json',
      Origin: baseUrl
    };
    const ownerApi = await fetch(`${baseUrl}/api/owner/members`, { headers: ownerHeaders });
    assert.equal(ownerApi.status, 200);
    const ownerJson = await ownerApi.json();
    assert.ok(Array.isArray(ownerJson.members));

    const ovRes = await fetch(`${baseUrl}/api/owner/overview`, { headers: ownerHeaders });
    assert.equal(ovRes.status, 200);
    const ovJson = await ovRes.json();
    assert.ok(ovJson.configs?.website && ovJson.configs?.features);

    // 11. Non-owner (Manager/Staff) blocked from all new owner mutation endpoints (403)
    const nonOwnerHeaders = {
      Cookie: `zenyth_session=${validRawToken}`,
      'Content-Type': 'application/json',
      Origin: baseUrl
    };
    for (const [method, urlPath, body] of [
      ['GET', '/api/owner/overview', null],
      ['PATCH', `/api/owner/members/${qaMemberId}`, { elo: 9999 }],
      ['POST', '/api/owner/rank-tiers', { id: qaTierId, name: 'Hack', order: 9, minElo: 0, minXp: 0 }],
      ['PATCH', `/api/owner/matches/${qaMatchId}`, { action: 'void_rollback' }],
      ['PATCH', `/api/owner/collections/giveaways/${qaGwId}`, { prize: 'Hack' }],
      ['PATCH', '/api/owner/config', { section: 'website', patch: { brandTitle: 'HACK' } }]
    ]) {
      const r = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: nonOwnerHeaders,
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      assert.equal(r.status, 403, `Expected 403 for non-owner ${method} ${urlPath}`);
    }

    // 12. Owner edits member profile/stats + rolls back cleanly
    const patchMemberRes = await fetch(`${baseUrl}/api/owner/members/${qaMemberId}`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ elo: 1450, xp: 900, points: 75, wins: 6, losses: 2, draws: 1, globalName: 'QA Edited', adminPermissions: ['custom_flag'] })
    });
    assert.equal(patchMemberRes.status, 200);
    const patchMemberJson = await patchMemberRes.json();
    assert.equal(patchMemberJson.member.elo, 1450);
    assert.equal(patchMemberJson.member.matchesPlayed, 9);
    assert.ok(patchMemberJson.logId);

    const rollbackRes = await fetch(`${baseUrl}/api/owner/members/${qaMemberId}`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ action: 'rollback', logId: patchMemberJson.logId })
    });
    assert.equal(rollbackRes.status, 200);
    const rollbackJson = await rollbackRes.json();
    assert.equal(rollbackJson.member.elo, 1250);
    assert.equal(rollbackJson.member.wins, 3);

    // 13. Owner rank tier upsert + delete
    const upsertTierRes = await fetch(`${baseUrl}/api/owner/rank-tiers`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ id: qaTierId, name: 'QA Tier', order: 99, minElo: 1800, minXp: 5000 })
    });
    assert.equal(upsertTierRes.status, 200);
    const delTierRes = await fetch(`${baseUrl}/api/owner/rank-tiers?id=${qaTierId}`, {
      method: 'DELETE',
      headers: ownerHeaders
    });
    assert.equal(delTierRes.status, 200);

    // 14. Owner match note edit + void/rollback
    const matchNoteRes = await fetch(`${baseUrl}/api/owner/matches/${qaMatchId}`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ action: 'update_note', note: 'QA verified note' })
    });
    assert.equal(matchNoteRes.status, 200);
    const voidRes = await fetch(`${baseUrl}/api/owner/matches/${qaMatchId}`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ action: 'void_rollback' })
    });
    assert.equal(voidRes.status, 200);
    const voidJson = await voidRes.json();
    assert.equal(voidJson.match.status, 'voided');
    const qaMemberAfterVoid = (await qaMemberRef.get()).data();
    assert.equal(qaMemberAfterVoid.elo, 1234); // 1250 - 16 rolled back!

    // 15. Owner giveaway, event, moderation, suggestion, poll & website config edits
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/giveaways/${qaGwId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ prize: 'QA Updated Prize', reroll: true }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/events/${qaEvId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ title: 'QA Updated Event', xpReward: 250 }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/moderation/${qaModId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ reason: 'QA Updated Warn' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/moderation/${qaModId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ deleteCase: true }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/suggestions/${qaSugId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ status: 'approved' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/collections/polls/${qaPollId}`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ status: 'closed' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/owner/config`, { method: 'PATCH', headers: ownerHeaders, body: JSON.stringify({ section: 'website', patch: { tagline: 'QA Tagline Check' } }) })).status, 200);

    console.log('Live Next.js HTTP security & Firestore integration checks PASSED (all 15 scenarios).');
  } finally {
    child.kill('SIGTERM');
    if (prevWebsiteSnap.exists) {
      await websiteConfigRef.set(prevWebsiteSnap.data()).catch(() => {});
    } else {
      await websiteConfigRef.delete().catch(() => {});
    }
    await Promise.allSettled([
      qaMemberRef.delete(),
      qaOwnerRef.delete(),
      qaActRef.delete(),
      qaMatchRef.delete(),
      qaGwRef.delete(),
      qaEvRef.delete(),
      qaModRef.delete(),
      qaSugRef.delete(),
      qaPollRef.delete(),
      qaTierRef.delete(),
      validSessionRef.delete(),
      ownerSessionRef.delete(),
      expiredSessionRef.delete()
    ]);
  }
}

main().catch((err) => {
  console.error('HTTP verification FAILED:', err);
  process.exit(1);
});
