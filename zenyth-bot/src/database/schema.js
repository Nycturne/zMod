/**
 * Canonical Firestore collection registry, guild-scoped paths,
 * defaults, and validation helpers shared across Zenyth services.
 */

export const COLLECTIONS = Object.freeze({
  GUILDS: 'guilds',
  MEMBERS: 'members',
  MATCHES: 'matches',
  RANK_TIERS: 'rankTiers',
  ACTIVITY: 'activity',
  CONFIG: 'config',
  GIVEAWAYS: 'giveaways',
  EVENTS: 'events',
  TICKETS: 'tickets',
  MODERATION: 'moderation',
  LOGS: 'logs',
  SUGGESTIONS: 'suggestions',
  POLLS: 'polls',
  SESSIONS: 'sessions'
});

export const REWARD_COLLECTIONS = Object.freeze({
  TOKEN_LEDGER: 'tokenLedger',
  MISSIONS: 'missions',
  MISSION_PROGRESS: 'missionProgress',
  ACHIEVEMENTS: 'achievements',
  ACHIEVEMENT_UNLOCKS: 'achievementUnlocks',
  SHOP_ITEMS: 'shopItems',
  INVENTORY: 'inventory',
  SHOP_PURCHASES: 'shopPurchases',
  SEASONS: 'seasons',
  BATTLE_PASS_PROGRESS: 'battlePassProgress',
  PAYMENT_ORDERS: 'paymentOrders',
  PAYMENT_WEBHOOKS: 'paymentWebhooks',
  MONETIZATION_METRICS: 'monetizationMetrics'
});

export const GUILD_SUBCOLLECTIONS = Object.freeze([
  COLLECTIONS.MEMBERS,
  COLLECTIONS.MATCHES,
  COLLECTIONS.RANK_TIERS,
  COLLECTIONS.ACTIVITY,
  COLLECTIONS.CONFIG,
  COLLECTIONS.GIVEAWAYS,
  COLLECTIONS.EVENTS,
  COLLECTIONS.TICKETS,
  COLLECTIONS.MODERATION,
  COLLECTIONS.LOGS,
  COLLECTIONS.SUGGESTIONS,
  COLLECTIONS.POLLS,
  COLLECTIONS.SESSIONS
]);

/**
 * Validate a Discord snowflake ID string (17 to 20 digits).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidSnowflake(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

/**
 * Return the root guild document path and all 13 guild-scoped subcollection paths.
 * @param {string} guildId
 */
export function guildPaths(guildId) {
  if (!isValidSnowflake(guildId)) {
    throw new Error(`Invalid Discord guild ID: ${String(guildId)}`);
  }
  const root = `${COLLECTIONS.GUILDS}/${guildId}`;
  return {
    root,
    members: `${root}/${COLLECTIONS.MEMBERS}`,
    matches: `${root}/${COLLECTIONS.MATCHES}`,
    rankTiers: `${root}/${COLLECTIONS.RANK_TIERS}`,
    activity: `${root}/${COLLECTIONS.ACTIVITY}`,
    config: `${root}/${COLLECTIONS.CONFIG}`,
    giveaways: `${root}/${COLLECTIONS.GIVEAWAYS}`,
    events: `${root}/${COLLECTIONS.EVENTS}`,
    tickets: `${root}/${COLLECTIONS.TICKETS}`,
    moderation: `${root}/${COLLECTIONS.MODERATION}`,
    logs: `${root}/${COLLECTIONS.LOGS}`,
    suggestions: `${root}/${COLLECTIONS.SUGGESTIONS}`,
    polls: `${root}/${COLLECTIONS.POLLS}`,
    sessions: `${root}/${COLLECTIONS.SESSIONS}`,
    tokenLedger: `${root}/${REWARD_COLLECTIONS.TOKEN_LEDGER}`,
    missions: `${root}/${REWARD_COLLECTIONS.MISSIONS}`,
    missionProgress: `${root}/${REWARD_COLLECTIONS.MISSION_PROGRESS}`,
    achievements: `${root}/${REWARD_COLLECTIONS.ACHIEVEMENTS}`,
    achievementUnlocks: `${root}/${REWARD_COLLECTIONS.ACHIEVEMENT_UNLOCKS}`,
    shopItems: `${root}/${REWARD_COLLECTIONS.SHOP_ITEMS}`,
    inventory: `${root}/${REWARD_COLLECTIONS.INVENTORY}`,
    shopPurchases: `${root}/${REWARD_COLLECTIONS.SHOP_PURCHASES}`,
    seasons: `${root}/${REWARD_COLLECTIONS.SEASONS}`,
    battlePassProgress: `${root}/${REWARD_COLLECTIONS.BATTLE_PASS_PROGRESS}`,
    paymentOrders: `${root}/${REWARD_COLLECTIONS.PAYMENT_ORDERS}`,
    paymentWebhooks: `${root}/${REWARD_COLLECTIONS.PAYMENT_WEBHOOKS}`,
    monetizationMetrics: `${root}/${REWARD_COLLECTIONS.MONETIZATION_METRICS}`
  };
}

/**
 * Neutral base tier seeded only when guilds/{guildId}/rankTiers is empty.
 * Competitive Zenyth thresholds must be configured in Firestore rankTiers.
 */
export const DEFAULT_BASE_RANK_TIER = Object.freeze({
  id: 'unranked',
  name: 'Unranked',
  order: 0,
  minElo: 0,
  minXp: 0,
  roleId: null,
  isDefault: true
});

export const DEFAULT_CONFIG = Object.freeze({
  general: {
    adminRoleIds: [],
    leaderRoleIds: [],
    staffRoleIds: [],
    autoMemberRoleId: null,
    welcomeChannelId: null,
    goodbyeChannelId: null,
    welcomeMessageTemplate: null,
    goodbyeMessageTemplate: null,
    logChannelId: null,
    ticketCategoryId: null,
    eventChannelId: null,
    suggestionChannelId: null
  },
  xp: {
    messageXpAmount: 5,
    messageCooldownSeconds: 60,
    matchWinXp: 50,
    matchLossXp: 20,
    matchDrawXp: 30,
    eventParticipationXp: 100,
    defaultWinPoints: 10,
    defaultDrawPoints: 5,
    eloKFactor: 32,
    startingElo: 1000,
    minElo: 100,
    levelXpBase: 100
  },
  automod: {
    enabled: true,
    rateWindowMs: 10000,
    rateMaxMessages: 7,
    repeatThreshold: 3,
    maxMentions: 6,
    blockedWords: [],
    blockInvites: false,
    deleteViolations: true,
    timeoutMs: 120000,
    exemptRoleIds: [],
    exemptChannelIds: []
  },
  features: {
    disabledCommands: [],
    xpEnabled: true,
    giveawaysEnabled: true,
    eventsEnabled: true,
    ticketsEnabled: true,
    pollsEnabled: true,
    suggestionsEnabled: true,
    rewardsEnabled: true,
    shopEnabled: true,
    battlePassEnabled: true,
    premiumShopEnabled: false
  },
  rewards: {
    timezone: 'Asia/Kolkata',
    messageTokenReward: 2,
    messageTokenCooldownSeconds: 300,
    messageTokenDailyCap: 20,
    dailyTokenCap: 500,
    matchPlayedTokens: 10,
    matchVictoryBonusTokens: 15,
    eventAttendanceTokens: 25,
    matchSeasonXp: 25,
    matchWinSeasonXpBonus: 15,
    eventSeasonXp: 40,
    dailyClaimSeasonXp: 20,
    streakFreezeMaxHeld: 2,
    streakFreezeMonthlyLimit: 2
  },
  website: {
    brandTitle: 'ZENYTH',
    tagline: 'Clan Competitive Platform',
    heroDescription: 'Verified clan identity, dual-threshold competitive rankings, live match records, and Discord-authenticated member access.',
    loginDescription: 'Sign in with Discord. Membership in the official Zenyth server is verified server-side before any session is issued.',
    announcementBanner: '',
    defaultLeaderboardSort: 'elo',
    showLeaderboard: true,
    showRoster: true,
    showMatches: true
  }
});

/**
 * Validate a configurable Firestore rank tier object.
 * @param {object} tier
 */
export function validateRankTier(tier) {
  if (!tier || typeof tier !== 'object') {
    throw new Error('Rank tier must be an object.');
  }
  if (typeof tier.id !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(tier.id)) {
    throw new Error('Rank tier id must match /^[a-z0-9_-]{1,40}$/.');
  }
  if (typeof tier.name !== 'string' || tier.name.trim().length === 0 || tier.name.length > 64) {
    throw new Error('Rank tier name must be a non-empty string up to 64 characters.');
  }
  if (!Number.isInteger(tier.order) || tier.order < 0) {
    throw new Error('Rank tier order must be a non-negative integer.');
  }
  if (!Number.isFinite(tier.minElo) || tier.minElo < 0) {
    throw new Error('Rank tier minElo must be a non-negative number.');
  }
  if (!Number.isFinite(tier.minXp) || tier.minXp < 0) {
    throw new Error('Rank tier minXp must be a non-negative number.');
  }
  if (tier.roleId !== null && tier.roleId !== undefined && !isValidSnowflake(tier.roleId)) {
    throw new Error('Rank tier roleId must be null or a valid Discord snowflake.');
  }
  return {
    id: tier.id,
    name: tier.name.trim(),
    order: tier.order,
    minElo: Number(tier.minElo),
    minXp: Number(tier.minXp),
    roleId: tier.roleId ?? null,
    isDefault: Boolean(tier.isDefault)
  };
}

/**
 * Determine the highest qualified rank tier where BOTH minElo and minXp are met.
 * @param {Array<object>} tiers
 * @param {number} elo
 * @param {number} xp
 */
export function resolveRankTier(tiers, elo = 1000, xp = 0) {
  const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : [DEFAULT_BASE_RANK_TIER];
  const sortedDesc = [...list].sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  const qualified = sortedDesc.find((tier) => elo >= tier.minElo && xp >= tier.minXp);
  if (qualified) return qualified;
  return sortedDesc[sortedDesc.length - 1] ?? DEFAULT_BASE_RANK_TIER;
}

/**
 * Compute activity level from total XP using a deterministic quadratic curve.
 * Level 0 starts at 0 XP; level 1 requires levelXpBase XP.
 * @param {number} totalXp
 * @param {number} levelXpBase
 */
export function computeLevelFromXp(totalXp = 0, levelXpBase = 100) {
  const safeXp = Math.max(0, Number(totalXp) || 0);
  const safeBase = Math.max(1, Number(levelXpBase) || 100);
  return Math.floor(Math.sqrt(safeXp / safeBase));
}
