import { Timestamp } from 'firebase-admin/firestore';

export const DEFAULT_REWARDS_TIMEZONE = 'Asia/Kolkata';

export const DAILY_REWARD_SCHEDULE = Object.freeze([
  { day: 1, xp: 50, tokens: 10, label: 'Day 1 · Ember Spark' },
  { day: 2, xp: 60, tokens: 15, label: 'Day 2 · Rising Cadence' },
  { day: 3, xp: 75, tokens: 20, label: 'Day 3 · Iron Resolve' },
  { day: 4, xp: 90, tokens: 25, label: 'Day 4 · Obsidian Pulse' },
  { day: 5, xp: 110, tokens: 30, label: 'Day 5 · Vanguard Stride' },
  { day: 6, xp: 130, tokens: 40, label: 'Day 6 · Zenith Ascent' },
  { day: 7, xp: 200, tokens: 75, label: 'Day 7 · Weekly Apex Bonus', weeklyBonus: true }
]);

export const STREAK_MILESTONES = Object.freeze([
  {
    id: 'streak_7',
    days: 7,
    tokens: 100,
    recognition: '7-day badge',
    cosmeticType: 'badge',
    cosmeticValue: '7-Day Flame Badge'
  },
  {
    id: 'streak_14',
    days: 14,
    tokens: 200,
    recognition: 'Dedicated title',
    cosmeticType: 'title',
    cosmeticValue: 'Dedicated'
  },
  {
    id: 'streak_30',
    days: 30,
    tokens: 500,
    recognition: 'Rare profile frame',
    cosmeticType: 'frame',
    cosmeticValue: 'Obsidian Eclipse Frame'
  },
  {
    id: 'streak_60',
    days: 60,
    tokens: 1000,
    recognition: 'Cosmetic role',
    cosmeticType: 'role',
    cosmeticValue: 'Solar Ascendant Cosmetic Role'
  },
  {
    id: 'streak_100',
    days: 100,
    tokens: 2000,
    recognition: 'Legendary streak badge/frame',
    cosmeticType: 'frame',
    cosmeticValue: 'Eternal Zenith Frame'
  }
]);

export const DEFAULT_MISSIONS = Object.freeze([
  {
    id: 'daily_active_participant',
    title: 'Active Participant',
    description: 'Send 3 eligible messages in Zenyth channels today.',
    type: 'daily',
    metric: 'message_eligible',
    target: 3,
    tokenReward: 20,
    xpReward: 15,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'daily_match_participant',
    title: 'Match Participant',
    description: 'Play 1 valid recorded clan match today.',
    type: 'daily',
    metric: 'match_played',
    target: 1,
    tokenReward: 25,
    xpReward: 20,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'daily_event_attendee',
    title: 'Event Attendee',
    description: 'Complete attendance in 1 clan event.',
    type: 'daily',
    metric: 'event_attended',
    target: 1,
    tokenReward: 30,
    xpReward: 25,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'weekly_competitor',
    title: 'Weekly Competitor',
    description: 'Play 5 valid recorded matches this week.',
    type: 'weekly',
    metric: 'match_played',
    target: 5,
    tokenReward: 100,
    xpReward: 75,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'weekly_community_regular',
    title: 'Community Regular',
    description: 'Attend 2 confirmed clan events this week.',
    type: 'weekly',
    metric: 'event_attended',
    target: 2,
    tokenReward: 100,
    xpReward: 75,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'weekly_streak_keeper',
    title: 'Streak Keeper',
    description: 'Claim daily rewards on 5 days this week.',
    type: 'weekly',
    metric: 'daily_claim',
    target: 5,
    tokenReward: 100,
    xpReward: 75,
    seasonXpReward: 0,
    active: true
  },
  {
    id: 'season_challenger',
    title: 'Seasonal Challenger',
    description: 'Complete 15 valid clan matches during Season 1.',
    type: 'seasonal',
    metric: 'match_played',
    target: 15,
    tokenReward: 0,
    xpReward: 0,
    seasonXpReward: 300,
    seasonId: 'season_1',
    active: true
  },
  {
    id: 'season_victor',
    title: 'Seasonal Victor',
    description: 'Achieve 8 verified match victories during Season 1.',
    type: 'seasonal',
    metric: 'match_won',
    target: 8,
    tokenReward: 0,
    xpReward: 0,
    seasonXpReward: 350,
    seasonId: 'season_1',
    active: true
  },
  {
    id: 'season_devotion',
    title: 'Seasonal Devotion',
    description: 'Complete 14 daily login claims during Season 1.',
    type: 'seasonal',
    metric: 'daily_claim',
    target: 14,
    tokenReward: 0,
    xpReward: 0,
    seasonXpReward: 250,
    seasonId: 'season_1',
    active: true
  },
  {
    id: 'season_ambassador',
    title: 'Seasonal Ambassador',
    description: 'Attend 5 confirmed clan events during Season 1.',
    type: 'seasonal',
    metric: 'event_attended',
    target: 5,
    tokenReward: 0,
    xpReward: 0,
    seasonXpReward: 300,
    seasonId: 'season_1',
    active: true
  }
]);

export const DEFAULT_ACHIEVEMENTS = Object.freeze([
  {
    id: 'ach_first_daily',
    name: 'First Dawn',
    description: 'Claim your first daily reward.',
    category: 'daily',
    metric: 'totalDailyClaims',
    target: 1,
    tokenReward: 25,
    cosmeticType: 'badge',
    cosmeticValue: 'First Dawn Badge'
  },
  {
    id: 'ach_first_match',
    name: 'Arena Initiate',
    description: 'Complete your first recorded competitive match.',
    category: 'matches',
    metric: 'matchesPlayed',
    target: 1,
    tokenReward: 30,
    cosmeticType: 'badge',
    cosmeticValue: 'Arena Initiate Crest'
  },
  {
    id: 'ach_match_veteran_10',
    name: 'Proven Contender',
    description: 'Play 10 verified clan matches.',
    category: 'matches',
    metric: 'matchesPlayed',
    target: 10,
    tokenReward: 150,
    cosmeticType: 'title',
    cosmeticValue: 'Contender'
  },
  {
    id: 'ach_win_5',
    name: 'Fivefold Victor',
    description: 'Win 5 recorded clan matches.',
    category: 'matches',
    metric: 'wins',
    target: 5,
    tokenReward: 100,
    cosmeticType: null,
    cosmeticValue: null
  },
  {
    id: 'ach_events_3',
    name: 'Gathering Pillar',
    description: 'Attend 3 confirmed clan events.',
    category: 'events',
    metric: 'eventsAttended',
    target: 3,
    tokenReward: 120,
    cosmeticType: 'badge',
    cosmeticValue: 'Gathering Pillar Seal'
  },
  {
    id: 'ach_first_shop',
    name: 'Collector Start',
    description: 'Unlock your first cosmetic from the Earnable Token Shop.',
    category: 'economy',
    metric: 'shopPurchasesCount',
    target: 1,
    tokenReward: 25,
    cosmeticType: null,
    cosmeticValue: null
  },
  {
    id: 'ach_season_lvl_10',
    name: 'Season Vanguard',
    description: 'Reach Level 10 in the Battle Pass.',
    category: 'battlepass',
    metric: 'seasonLevel',
    target: 10,
    tokenReward: 200,
    cosmeticType: 'title',
    cosmeticValue: 'Vanguard'
  },
  {
    id: 'ach_season_lvl_30',
    name: 'Season Paragon',
    description: 'Complete all 30 levels of the Battle Pass.',
    category: 'battlepass',
    metric: 'seasonLevel',
    target: 30,
    tokenReward: 500,
    cosmeticType: 'frame',
    cosmeticValue: 'Paragon Obsidian Frame'
  }
]);

export const DEFAULT_SHOP_ITEMS = Object.freeze([
  {
    id: 'item_title_nightblade',
    name: 'Title: Nightblade',
    description: 'Equippable monochrome profile title for your Discord & website card.',
    storeType: 'token',
    category: 'title',
    priceTokens: 120,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: 'Nightblade',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 10
  },
  {
    id: 'item_badge_onyx',
    name: 'Badge: Onyx Crest',
    description: 'Permanent Onyx Crest badge displayed beside your Zenyth identity.',
    storeType: 'token',
    category: 'badge',
    priceTokens: 150,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: 'Onyx Crest',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 20
  },
  {
    id: 'item_color_silver',
    name: 'Accent: Liquid Silver',
    description: 'Silver metallic profile border accent on website reward cards.',
    storeType: 'token',
    category: 'color',
    priceTokens: 180,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: '#e5e5e5',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 30
  },
  {
    id: 'item_frame_monochrome',
    name: 'Frame: Obsidian Halo',
    description: 'Rare permanent Obsidian Halo avatar frame.',
    storeType: 'token',
    category: 'frame',
    priceTokens: 300,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: 'Obsidian Halo Frame',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 40
  },
  {
    id: 'item_streak_freeze',
    name: 'Chrono Streak Freeze',
    description: 'Protects your daily claim streak if you miss 1 full calendar day (max 2 held).',
    storeType: 'token',
    category: 'streak_freeze',
    priceTokens: 150,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 20,
    cosmeticValue: 'streak_freeze',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 50
  },
  {
    id: 'item_event_ticket',
    name: 'Community Event Ticket',
    description: 'Cosmetic priority RSVP token for special Zenyth community showcases.',
    storeType: 'token',
    category: 'event_ticket',
    priceTokens: 200,
    priceUsdCents: null,
    durationHours: null,
    stock: null,
    maxPerMember: 5,
    cosmeticValue: 'VIP Showcase Pass',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 60
  },
  {
    id: 'item_role_patron_7d',
    name: '7-Day Patron Cosmetic Role',
    description: 'Temporary 7-day cosmetic display flair (zero server permissions).',
    storeType: 'token',
    category: 'role',
    priceTokens: 250,
    priceUsdCents: null,
    durationHours: 168,
    stock: null,
    maxPerMember: null,
    cosmeticValue: 'Zenyth Patron (7d)',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 70
  },
  {
    id: 'prem_frame_celestial',
    name: 'Celestial Eclipse Frame',
    description: 'Premium cosmetic-only profile frame. Grants zero competitive advantages.',
    storeType: 'premium',
    category: 'frame',
    priceTokens: null,
    priceUsdCents: 499,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: 'Celestial Eclipse Frame',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 100
  },
  {
    id: 'prem_pack_monolith',
    name: 'Monolith Cosmetic Bundle',
    description: 'Premium cosmetic-only bundle: Monolith Title, Crest Badge & Halo Frame.',
    storeType: 'premium',
    category: 'title',
    priceTokens: null,
    priceUsdCents: 799,
    durationHours: null,
    stock: null,
    maxPerMember: 1,
    cosmeticValue: 'Monolith Sovereign',
    roleId: null,
    active: true,
    complianceApproved: true,
    sortOrder: 110
  }
]);

export function buildDefaultSeasonTiers() {
  const tiers = [];
  for (let level = 1; level <= 30; level += 1) {
    const freeTokens = level % 5 === 0 ? 75 : level % 2 === 0 ? 25 : 15;
    let freeReward = {
      type: 'tokens',
      amount: freeTokens,
      label: `${freeTokens} ZT`
    };
    if (level === 10) {
      freeReward = {
        type: 'badge',
        amount: 50,
        cosmeticValue: 'Season 1 Vanguard Badge',
        label: 'Season 1 Vanguard Badge + 50 ZT'
      };
    } else if (level === 20) {
      freeReward = {
        type: 'title',
        amount: 100,
        cosmeticValue: 'Season 1 Duelist',
        label: 'Title: Season 1 Duelist + 100 ZT'
      };
    } else if (level === 30) {
      freeReward = {
        type: 'frame',
        amount: 250,
        cosmeticValue: 'Season 1 Apex Frame',
        label: 'Season 1 Apex Frame + 250 ZT'
      };
    }

    let premiumReward = {
      type: 'badge',
      amount: 0,
      cosmeticValue: `Premium Emblem Tier ${level}`,
      label: `Cosmetic Crest Tier ${level}`
    };
    if (level % 3 === 0) {
      premiumReward = {
        type: 'tokens',
        amount: 40,
        label: '+40 Cosmetic Track ZT'
      };
    }
    if (level === 15) {
      premiumReward = {
        type: 'color',
        amount: 0,
        cosmeticValue: '#f5f5f5',
        label: 'Platinum Horizon Profile Accent'
      };
    }
    if (level === 30) {
      premiumReward = {
        type: 'frame',
        amount: 0,
        cosmeticValue: 'Obsidian Sovereign Mythic Frame',
        label: 'Obsidian Sovereign Mythic Frame'
      };
    }

    tiers.push({
      level,
      requiredSeasonXp: level * 100,
      freeReward,
      premiumReward
    });
  }
  return tiers;
}

export function getDefaultSeason1() {
  const now = Date.now();
  return {
    seasonId: 'season_1',
    name: 'Season 1 · Obsidian Genesis',
    description: 'Earn Season XP through seasonal missions, matches, events, and daily streaks.',
    status: 'active',
    xpPerLevel: 100,
    maxLevel: 30,
    premiumPriceUsdCents: 999,
    startsAt: Timestamp.fromMillis(now - 24 * 60 * 60 * 1000),
    endsAt: Timestamp.fromMillis(now + 89 * 24 * 60 * 60 * 1000),
    tiers: buildDefaultSeasonTiers()
  };
}

/**
 * Format a timestamp into YYYY-MM-DD in the given IANA timezone (default Asia/Kolkata).
 */
export function getCalendarDayKey(dateMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(new Date(dateMs));
}

export function getPreviousDayKey(dayKey) {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

export function getDaysBetweenKeys(earlierKey, laterKey) {
  const [y1, m1, d1] = String(earlierKey).split('-').map(Number);
  const [y2, m2, d2] = String(laterKey).split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / (24 * 60 * 60 * 1000));
}

export function getIsoWeekKey(dateMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE) {
  const dayKey = getCalendarDayKey(dateMs, timezone);
  const [y, m, d] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Calculate the exact epoch ms of the next 00:00 reset in Asia/Kolkata (+05:30).
 * Supports Asia/Kolkata deterministically without external timezone libraries.
 */
export function getNextResetAtMs(dateMs = Date.now(), timezone = DEFAULT_REWARDS_TIMEZONE) {
  if (timezone === 'Asia/Kolkata') {
    const istOffsetMs = (5 * 60 + 30) * 60 * 1000;
    const shifted = dateMs + istOffsetMs;
    const nextMidnightShifted = (Math.floor(shifted / 86400000) + 1) * 86400000;
    return nextMidnightShifted - istOffsetMs;
  }
  const currentDay = getCalendarDayKey(dateMs, timezone);
  let probe = dateMs + 60_000;
  for (let i = 0; i < 48 * 60; i += 15) {
    const candidate = dateMs + i * 60_000;
    if (getCalendarDayKey(candidate, timezone) !== currentDay) {
      return candidate;
    }
    probe = candidate;
  }
  return probe + 86400000;
}

export function getCycleDayReward(streakCount) {
  const idx = ((Math.max(1, Number(streakCount) || 1) - 1) % 7);
  return DAILY_REWARD_SCHEDULE[idx];
}

export function computeBattlePassLevel(seasonXp = 0, xpPerLevel = 100, maxLevel = 30) {
  const safeXp = Math.max(0, Number(seasonXp) || 0);
  const safePer = Math.max(1, Number(xpPerLevel) || 100);
  return Math.min(maxLevel, Math.floor(safeXp / safePer));
}
