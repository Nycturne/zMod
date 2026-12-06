import { Field } from '../database/firebase.js';
import { computeLevelFromXp, resolveRankTier } from '../database/schema.js';
import { calculate1v1Elo } from './eloService.js';
import { syncMemberRankRole } from './memberSyncService.js';
import { recordAuditEvent } from './auditLogService.js';

/**
 * Build a deterministic Firestore document ID for match idempotency.
 * Explicit matchRef enables rapid rematches while blocking duplicate submissions of the same match.
 */
export function buildMatchIdempotencyId({
  player1Id,
  player2Id,
  outcome,
  matchRef = null,
  nowMs = Date.now(),
  dedupeWindowMs = 15_000
}) {
  if (matchRef && String(matchRef).trim().length > 0) {
    const slug = String(matchRef)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 64);
    return `ref_${slug}`;
  }
  const [a, b] = [player1Id, player2Id].sort();
  const winnerTag = outcome === 'win' ? player1Id : 'draw';
  const bucket = Math.floor(nowMs / dedupeWindowMs);
  return `auto_${a}_${b}_${outcome}_${winnerTag}_${bucket}`;
}

/**
 * Record a 1v1 match result inside a single Firestore transaction, updating ELO,
 * XP, points, W/L/D counters, activity XP, and rank tiers while preventing duplicates.
 */
export async function record1v1Match(context, {
  guild,
  player1Id,
  player2Id,
  outcome = 'win',
  pointsOverride = null,
  matchRefKey = null,
  note = '',
  recordedBy
}) {
  if (player1Id === player2Id) {
    throw new Error('Both players must be different Discord members.');
  }
  if (outcome !== 'win' && outcome !== 'draw') {
    throw new Error('Match outcome must be "win" or "draw".');
  }

  const { store, configManager } = context;
  const { xp: xpConfig, rankTiers } = await configManager.getState();

  const matchDocId = buildMatchIdempotencyId({
    player1Id,
    player2Id,
    outcome,
    matchRef: matchRefKey
  });

  const matchDocRef = store.matches.doc(matchDocId);
  const p1Ref = store.members.doc(player1Id);
  const p2Ref = store.members.doc(player2Id);
  const a1Ref = store.activity.doc(player1Id);
  const a2Ref = store.activity.doc(player2Id);

  const txResult = await store.db.runTransaction(async (tx) => {
    const [matchSnap, p1Snap, p2Snap, a1Snap, a2Snap] = await Promise.all([
      tx.get(matchDocRef),
      tx.get(p1Ref),
      tx.get(p2Ref),
      tx.get(a1Ref),
      tx.get(a2Ref)
    ]);

    if (matchSnap.exists) {
      throw new Error(
        matchRefKey
          ? `Duplicate match blocked: match reference "${matchRefKey}" was already recorded.`
          : 'Duplicate match submission blocked. Wait 15 seconds or supply a unique match_ref.'
      );
    }

    if (!p1Snap.exists || !p2Snap.exists || p1Snap.get('isMember') !== true || p2Snap.get('isMember') !== true) {
      throw new Error('Both players must be active, synced Zenyth members.');
    }

    const p1 = p1Snap.data();
    const p2 = p2Snap.data();

    const eloResult = calculate1v1Elo({
      player1Elo: p1.elo ?? xpConfig.startingElo,
      player2Elo: p2.elo ?? xpConfig.startingElo,
      outcome,
      kFactor: xpConfig.eloKFactor,
      minElo: xpConfig.minElo
    });

    const p1Points = outcome === 'win'
      ? (pointsOverride ?? xpConfig.defaultWinPoints)
      : (pointsOverride ?? xpConfig.defaultDrawPoints);
    const p2Points = outcome === 'win'
      ? 0
      : (pointsOverride ?? xpConfig.defaultDrawPoints);

    const p1XpGain = outcome === 'win' ? xpConfig.matchWinXp : xpConfig.matchDrawXp;
    const p2XpGain = outcome === 'win' ? xpConfig.matchLossXp : xpConfig.matchDrawXp;

    const p1NextXp = (Number(p1.xp) || 0) + p1XpGain;
    const p2NextXp = (Number(p2.xp) || 0) + p2XpGain;

    const p1Tier = resolveRankTier(rankTiers, eloResult.player1After, p1NextXp);
    const p2Tier = resolveRankTier(rankTiers, eloResult.player2After, p2NextXp);

    tx.update(p1Ref, {
      elo: eloResult.player1After,
      xp: p1NextXp,
      points: (Number(p1.points) || 0) + p1Points,
      wins: (Number(p1.wins) || 0) + (outcome === 'win' ? 1 : 0),
      draws: (Number(p1.draws) || 0) + (outcome === 'draw' ? 1 : 0),
      matchesPlayed: (Number(p1.matchesPlayed) || 0) + 1,
      clanRankId: p1Tier.id,
      clanRankName: p1Tier.name,
      clanRankOrder: p1Tier.order ?? 0,
      updatedAt: Field.serverTimestamp()
    });

    tx.update(p2Ref, {
      elo: eloResult.player2After,
      xp: p2NextXp,
      points: (Number(p2.points) || 0) + p2Points,
      losses: (Number(p2.losses) || 0) + (outcome === 'win' ? 1 : 0),
      draws: (Number(p2.draws) || 0) + (outcome === 'draw' ? 1 : 0),
      matchesPlayed: (Number(p2.matchesPlayed) || 0) + 1,
      clanRankId: p2Tier.id,
      clanRankName: p2Tier.name,
      clanRankOrder: p2Tier.order ?? 0,
      updatedAt: Field.serverTimestamp()
    });

    const a1Prev = a1Snap.exists ? a1Snap.data() : {};
    const a2Prev = a2Snap.exists ? a2Snap.data() : {};

    tx.set(
      a1Ref,
      {
        discordId: player1Id,
        isMember: true,
        totalXp: p1NextXp,
        level: computeLevelFromXp(p1NextXp, xpConfig.levelXpBase),
        matchXp: (Number(a1Prev.matchXp) || 0) + p1XpGain,
        lastActivityAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    tx.set(
      a2Ref,
      {
        discordId: player2Id,
        isMember: true,
        totalXp: p2NextXp,
        level: computeLevelFromXp(p2NextXp, xpConfig.levelXpBase),
        matchXp: (Number(a2Prev.matchXp) || 0) + p2XpGain,
        lastActivityAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    const matchRecord = {
      matchId: matchDocId,
      idempotencyKey: matchDocId,
      matchType: '1v1',
      outcome,
      player1Id,
      player2Id,
      winnerId: outcome === 'win' ? player1Id : null,
      loserId: outcome === 'win' ? player2Id : null,
      eloBefore: { [player1Id]: eloResult.player1Before, [player2Id]: eloResult.player2Before },
      eloAfter: { [player1Id]: eloResult.player1After, [player2Id]: eloResult.player2After },
      eloChanges: { [player1Id]: eloResult.player1Delta, [player2Id]: eloResult.player2Delta },
      pointsAwarded: { [player1Id]: p1Points, [player2Id]: p2Points },
      xpAwarded: { [player1Id]: p1XpGain, [player2Id]: p2XpGain },
      recordedBy,
      note: String(note ?? '').slice(0, 200),
      status: 'completed',
      createdAt: Field.serverTimestamp()
    };

    tx.set(matchDocRef, matchRecord);

    return {
      match: matchRecord,
      eloResult,
      p1Points,
      p2Points,
      p1Tier,
      p2Tier,
      p1PrevTierId: p1.clanRankId,
      p2PrevTierId: p2.clanRankId
    };
  });

  if (guild) {
    await Promise.allSettled([
      syncMemberRankRole(context, guild, player1Id),
      syncMemberRankRole(context, guild, player2Id)
    ]);
  }

  await recordAuditEvent(context, {
    category: 'match',
    action: outcome === 'win' ? 'match_win_recorded' : 'match_draw_recorded',
    actorId: recordedBy,
    targetId: player1Id,
    summary:
      outcome === 'win'
        ? `Match \`${matchDocId}\`: <@${player1Id}> defeated <@${player2Id}> (${txResult.eloResult.player1Delta >= 0 ? '+' : ''}${txResult.eloResult.player1Delta} / ${txResult.eloResult.player2Delta} ELO).`
        : `Match \`${matchDocId}\` (Draw): <@${player1Id}> vs <@${player2Id}> (${txResult.eloResult.player1Delta >= 0 ? '+' : ''}${txResult.eloResult.player1Delta} / ${txResult.eloResult.player2Delta} ELO).`,
    details: {
      matchId: matchDocId,
      outcome,
      player1Id,
      player2Id,
      eloChanges: txResult.match.eloChanges
    }
  });

  return txResult;
}

/**
 * Fetch recent 1v1 matches for a Discord user ordered newest first.
 */
export async function getMemberMatches(store, discordId, limit = 10) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
  const [asP1, asP2] = await Promise.all([
    store.matches.where('player1Id', '==', discordId).orderBy('createdAt', 'desc').limit(safeLimit).get(),
    store.matches.where('player2Id', '==', discordId).orderBy('createdAt', 'desc').limit(safeLimit).get()
  ]);

  const byId = new Map();
  for (const doc of [...asP1.docs, ...asP2.docs]) {
    byId.set(doc.id, { id: doc.id, ...doc.data() });
  }

  return [...byId.values()]
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
    .slice(0, safeLimit);
}

/**
 * Query paginated leaderboard entries from Firestore.
 */
export async function getLeaderboardPage(store, { by = 'elo', page = 1, pageSize = 10 } = {}) {
  const safeField = ['elo', 'xp', 'points', 'wins'].includes(by) ? by : 'elo';
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeSize = Math.min(25, Math.max(1, Math.floor(Number(pageSize) || 10)));
  const offset = (safePage - 1) * safeSize;

  const baseQuery = store.members.where('isMember', '==', true).orderBy(safeField, 'desc');
  const [countSnap, pageSnap] = await Promise.all([
    store.members.where('isMember', '==', true).count().get(),
    baseQuery.offset(offset).limit(safeSize).get()
  ]);

  const total = countSnap.data().count;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const items = pageSnap.docs.map((doc, idx) => ({
    position: offset + idx + 1,
    discordId: doc.id,
    ...doc.data()
  }));

  return { items, page: safePage, pageSize: safeSize, total, totalPages, by: safeField };
}

/**
 * Calculate a member's 1-based leaderboard rank for a numeric metric.
 */
export async function getMemberLeaderboardPosition(store, memberData, by = 'elo') {
  if (!memberData || memberData.isMember === false) return null;
  const metricValue = Number(memberData[by]) || 0;
  const higherCountSnap = await store.members
    .where('isMember', '==', true)
    .where(by, '>', metricValue)
    .orderBy(by, 'desc')
    .count()
    .get();
  return higherCountSnap.data().count + 1;
}
