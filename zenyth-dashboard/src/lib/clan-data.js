import { getGuildRefs } from './firebase-admin.js';
import { getDashboardServerEnv } from './env.js';
import { fetchGuildRolesMap } from './discord.js';
import { computeWinRate, memberAvatarUrl, serializeTimestamp } from './formatters.js';

if (typeof window !== 'undefined') {
  throw new Error('clan-data.js must only be imported on the server.');
}

const ALLOWED_LEADERBOARD_SORTS = new Set(['elo', 'xp', 'points', 'wins']);

export function sanitizeMemberRecord(id, data, rolesMap = null) {
  const wins = Number(data.wins) || 0;
  const losses = Number(data.losses) || 0;
  const draws = Number(data.draws) || 0;
  const discordRoles = Array.isArray(data.discordRoles)
    ? data.discordRoles
    : Array.isArray(data.roles)
      ? data.roles
      : [];

  const resolvedRoles = discordRoles
    .map((roleId) => {
      const role = rolesMap?.get(roleId);
      return role
        ? { id: role.id, name: role.name, color: role.color, position: role.position }
        : { id: roleId, name: roleId, color: null, position: 0 };
    })
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));

  const clanRoles = Array.isArray(data.clanRoles) ? data.clanRoles : [];
  const competitiveRank = data.competitiveRank && typeof data.competitiveRank === 'object'
    ? data.competitiveRank
    : {
        id: data.clanRankId || 'unranked',
        name: data.clanRankName || 'Unranked',
        order: Number(data.clanRankOrder) || 0,
        roleId: null,
        source: 'elo_xp'
      };

  return {
    discordId: id,
    username: data.username || id,
    globalName: data.globalName ?? null,
    avatar: data.avatar ?? null,
    avatarUrl: memberAvatarUrl({ ...data, discordId: id }),
    isMember: data.isMember !== false,
    elo: Number(data.elo) || 1000,
    xp: Number(data.xp) || 0,
    points: Number(data.points) || 0,
    wins,
    losses,
    draws,
    matchesPlayed: Number(data.matchesPlayed) || wins + losses + draws,
    winRate: computeWinRate(wins, losses, draws),
    clanRankId: competitiveRank.id || data.clanRankId || 'unranked',
    clanRankName: competitiveRank.name || data.clanRankName || 'Unranked',
    clanRankOrder: Number(competitiveRank.order ?? data.clanRankOrder) || 0,
    competitiveRank,
    calculatedRank: data.calculatedRank && typeof data.calculatedRank === 'object' ? data.calculatedRank : null,
    roleDiscrepancy: Boolean(data.roleDiscrepancy),
    clanRoles,
    discordRoles,
    roles: resolvedRoles,
    roleSyncedAt: serializeTimestamp(data.roleSyncedAt ?? data.lastSyncedAt),
    roleSyncStatus: data.roleSyncStatus
      ? {
          status: data.roleSyncStatus.status || 'synced',
          error: data.roleSyncStatus.error || null,
          retryCount: Number(data.roleSyncStatus.retryCount) || 0,
          lastAttemptAt: serializeTimestamp(data.roleSyncStatus.lastAttemptAt)
        }
      : { status: 'synced', error: null, retryCount: 0, lastAttemptAt: null },
    tokens: Number(data.tokens) || 0,
    lifetimeTokensEarned: Number(data.lifetimeTokensEarned) || 0,
    lifetimeTokensSpent: Number(data.lifetimeTokensSpent) || 0,
    streak: Number(data.streak) || 0,
    longestStreak: Number(data.longestStreak) || 0,
    streakFreezes: Number(data.streakFreezes) || 0,
    lastDailyClaimDay: data.lastDailyClaimDay || null,
    milestonesUnlocked: Array.isArray(data.milestonesUnlocked) ? data.milestonesUnlocked : [],
    seasonXp: Number(data.seasonXp) || 0,
    activeSeasonId: data.activeSeasonId || 'season_1',
    battlePassPremium: Boolean(data.battlePassPremium),
    activeCosmetics: data.activeCosmetics && typeof data.activeCosmetics === 'object' ? data.activeCosmetics : {},
    joinedAt: serializeTimestamp(data.joinedAt)
  };
}

export async function getMemberLeaderboardPosition(guildId, memberData, by = 'elo') {
  if (!memberData || memberData.isMember === false) return null;
  const safeField = ALLOWED_LEADERBOARD_SORTS.has(by) ? by : 'elo';
  const metricValue = Number(memberData[safeField]) || 0;
  const refs = getGuildRefs(guildId);

  const countSnap = await refs.members
    .where('isMember', '==', true)
    .where(safeField, '>', metricValue)
    .orderBy(safeField, 'desc')
    .count()
    .get();

  return countSnap.data().count + 1;
}

export async function getLeaderboardData(guildId, { by = 'elo', page = 1, pageSize = 20 } = {}) {
  const safeField = ALLOWED_LEADERBOARD_SORTS.has(by) ? by : 'elo';
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeSize = Math.min(50, Math.max(1, Math.floor(Number(pageSize) || 20)));
  const offset = (safePage - 1) * safeSize;
  const refs = getGuildRefs(guildId);

  const [countSnap, pageSnap] = await Promise.all([
    refs.members.where('isMember', '==', true).count().get(),
    refs.members
      .where('isMember', '==', true)
      .orderBy(safeField, 'desc')
      .offset(offset)
      .limit(safeSize)
      .get()
  ]);

  const total = countSnap.data().count;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const items = pageSnap.docs.map((doc, idx) => ({
    position: offset + idx + 1,
    ...sanitizeMemberRecord(doc.id, doc.data())
  }));

  return { items, by: safeField, page: safePage, pageSize: safeSize, total, totalPages };
}

export async function getRosterData(guildId, { page = 1, pageSize = 24, search = '', status = 'active' } = {}) {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeSize = Math.min(60, Math.max(1, Math.floor(Number(pageSize) || 24)));
  const refs = getGuildRefs(guildId);

  let env = null;
  try {
    env = getDashboardServerEnv();
  } catch {
    env = null;
  }

  const [rolesMap, snap] = await Promise.all([
    env ? fetchGuildRolesMap(env) : Promise.resolve(new Map()),
    status === 'all'
      ? refs.members.orderBy('username', 'asc').limit(500).get()
      : refs.members
          .where('isMember', '==', status !== 'former')
          .orderBy('username', 'asc')
          .limit(500)
          .get()
  ]);

  const needle = String(search ?? '').trim().toLowerCase();
  let members = snap.docs.map((doc) => sanitizeMemberRecord(doc.id, doc.data(), rolesMap));
  if (needle) {
    members = members.filter(
      (m) =>
        m.username.toLowerCase().includes(needle) ||
        (m.globalName && m.globalName.toLowerCase().includes(needle)) ||
        m.clanRankName.toLowerCase().includes(needle)
    );
  }

  const total = members.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const offset = (safePage - 1) * safeSize;
  const items = members.slice(offset, offset + safeSize);

  return { items, page: safePage, pageSize: safeSize, total, totalPages, status };
}

export async function getWebsiteDisplayConfig(guildId) {
  const defaults = {
    brandTitle: 'ZENYTH',
    tagline: 'Clan Competitive Platform',
    heroDescription:
      'Verified clan identity, dual-threshold competitive rankings, live match records, and Discord-authenticated member access.',
    loginDescription:
      'Sign in with Discord. Membership in the official Zenyth server is verified server-side before any session is issued.',
    announcementBanner: '',
    defaultLeaderboardSort: 'elo',
    showLeaderboard: true,
    showRoster: true,
    showMatches: true
  };
  try {
    const refs = getGuildRefs(guildId);
    const snap = await refs.config.doc('website').get();
    return snap.exists ? { ...defaults, ...snap.data() } : defaults;
  } catch {
    return defaults;
  }
}

export async function getMatchHistoryData(guildId, { discordId, scope = 'mine', page = 1, pageSize = 20 } = {}) {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeSize = Math.min(50, Math.max(1, Math.floor(Number(pageSize) || 20)));
  const refs = getGuildRefs(guildId);

  let rawMatches = [];
  let total = 0;

  if (scope === 'all') {
    const offset = (safePage - 1) * safeSize;
    const [countSnap, pageSnap] = await Promise.all([
      refs.matches.count().get(),
      refs.matches.orderBy('createdAt', 'desc').offset(offset).limit(safeSize).get()
    ]);
    total = countSnap.data().count;
    rawMatches = pageSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  } else {
    const fetchCap = safePage * safeSize;
    const [asP1, asP2] = await Promise.all([
      refs.matches.where('player1Id', '==', discordId).orderBy('createdAt', 'desc').limit(fetchCap).get(),
      refs.matches.where('player2Id', '==', discordId).orderBy('createdAt', 'desc').limit(fetchCap).get()
    ]);

    const byId = new Map();
    for (const doc of [...asP1.docs, ...asP2.docs]) {
      byId.set(doc.id, { id: doc.id, ...doc.data() });
    }
    const sorted = [...byId.values()].sort(
      (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
    total = sorted.length;
    const offset = (safePage - 1) * safeSize;
    rawMatches = sorted.slice(offset, offset + safeSize);
  }

  // Resolve real member profiles for all players in the page
  const playerIds = [...new Set(rawMatches.flatMap((m) => [m.player1Id, m.player2Id]).filter(Boolean))];
  const memberSnapshots = await Promise.all(playerIds.map((id) => refs.members.doc(id).get()));
  const profileMap = new Map();
  for (const snap of memberSnapshots) {
    if (snap.exists) {
      const d = snap.data();
      profileMap.set(snap.id, {
        discordId: snap.id,
        username: d.username || snap.id,
        globalName: d.globalName ?? null,
        avatarUrl: memberAvatarUrl({ ...d, discordId: snap.id })
      });
    }
  }

  const resolvePlayer = (id) =>
    profileMap.get(id) ?? {
      discordId: id,
      username: id,
      globalName: null,
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png'
    };

  const items = rawMatches.map((m) => ({
    id: m.id,
    matchType: m.matchType || '1v1',
    outcome: m.outcome || (m.winnerId ? 'win' : 'draw'),
    winnerId: m.winnerId ?? null,
    loserId: m.loserId ?? null,
    player1: resolvePlayer(m.player1Id),
    player2: resolvePlayer(m.player2Id),
    eloChanges: m.eloChanges ?? {},
    pointsAwarded: m.pointsAwarded ?? {},
    xpAwarded: m.xpAwarded ?? {},
    note: m.note ?? '',
    createdAt: serializeTimestamp(m.createdAt)
  }));

  return {
    items,
    scope: scope === 'all' ? 'all' : 'mine',
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize))
  };
}
