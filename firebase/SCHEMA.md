# ZENYTH Firestore Database Schema

Firestore is the single source of truth for both `zenyth-bot` and `zenyth-dashboard`.  
All client/browser access is blocked by `firebase/firestore.rules` (`allow read, write: if false;`). Only trusted backend runtimes using the Firebase Admin SDK may read or write Firestore.

All guild data is scoped under `guilds/{guildId}`.

---

## Collections Overview (14 Required Collections)

1. **`guilds/{guildId}`** — Root guild metadata
   - `guildId` (string, Discord Guild ID)
   - `name` (string)
   - `icon` (string | null)
   - `memberCount` (number)
   - `initializedAt` (Timestamp)
   - `updatedAt` (Timestamp)

2. **`guilds/{guildId}/members/{discordId}`** — Clan & Discord member profile
   - `discordId` (string, Discord User ID)
   - `username` (string)
   - `globalName` (string | null)
   - `avatar` (string | null)
   - `avatarUrl` (string)
   - `roles` (string[], Discord Role IDs)
   - `isMember` (boolean, `false` when member leaves; match records remain intact)
   - `elo` (number, default `1000`)
   - `xp` (number, default `0`)
   - `points` (number, default `0`)
   - `wins` (number, default `0`)
   - `losses` (number, default `0`)
   - `draws` (number, default `0`)
   - `matchesPlayed` (number, default `0`)
   - `clanRankId` (string)
   - `clanRankName` (string)
   - `clanRankOrder` (number)
   - `joinedAt` (Timestamp)
   - `leftAt` (Timestamp | null)
   - `lastSyncedAt` (Timestamp)
   - `updatedAt` (Timestamp)

3. **`guilds/{guildId}/matches/{matchId}`** — Competitive 1v1 match history
   - `matchId` (string)
   - `idempotencyKey` (string, deterministic/unique key preventing duplicate match processing)
   - `matchType` (`"1v1"`)
   - `outcome` (`"win"` | `"draw"`)
   - `player1Id` (string, Discord User ID)
   - `player2Id` (string, Discord User ID)
   - `winnerId` (string | null; `null` for draws)
   - `loserId` (string | null; `null` for draws)
   - `eloBefore` (`{ [discordId]: number }`)
   - `eloAfter` (`{ [discordId]: number }`)
   - `eloChanges` (`{ [discordId]: number }`)
   - `pointsAwarded` (`{ [discordId]: number }`)
   - `xpAwarded` (`{ [discordId]: number }`)
   - `recordedBy` (string, Discord User ID)
   - `note` (string)
   - `status` (`"completed"`)
   - `createdAt` (Timestamp)

4. **`guilds/{guildId}/rankTiers/{tierId}`** — Configurable competitive rank thresholds
   - `id` (string, e.g. `"tier_1"`)
   - `name` (string, configurable display name)
   - `order` (number, ascending progression index; higher = higher rank)
   - `minElo` (number, both `minElo` AND `minXp` must be met)
   - `minXp` (number)
   - `roleId` (string | null, Discord Role ID for auto-sync)
   - `isDefault` (boolean)
   - `updatedAt` (Timestamp)

5. **`guilds/{guildId}/activity/{discordId}`** — Separate activity & leveling stats
   - `discordId` (string)
   - `isMember` (boolean)
   - `totalXp` (number)
   - `level` (number)
   - `messageCount` (number, preserved across syncs; never stores message content)
   - `eventXp` (number)
   - `matchXp` (number)
   - `messageXp` (number)
   - `lastMessageAt` (Timestamp | null)
   - `lastActivityAt` (Timestamp | null)
   - `updatedAt` (Timestamp)

6. **`guilds/{guildId}/config/{configDoc}`** — Configurable guild settings
   - `config/general`: `adminRoleIds`, `leaderRoleIds`, `staffRoleIds`, `autoMemberRoleId`, `welcomeChannelId`, `goodbyeChannelId`, `logChannelId`, `ticketCategoryId`, `eventChannelId`, `suggestionChannelId`
   - `config/xp`: `messageXpAmount`, `messageCooldownSeconds`, `matchWinXp`, `matchLossXp`, `matchDrawXp`, `eventParticipationXp`, `defaultWinPoints`, `defaultDrawPoints`, `eloKFactor`
   - `config/automod`: `enabled`, `rateWindowMs`, `rateMaxMessages`, `repeatThreshold`, `maxMentions`, `blockedWords` (string[]), `blockInvites` (boolean), `timeoutMs`, `exemptRoleIds` (string[]), `exemptChannelIds` (string[])

7. **`guilds/{guildId}/giveaways/{giveawayId}`** — Persistent giveaways
   - `id` (string)
   - `prize` (string)
   - `winnerCount` (number)
   - `hostId` (string)
   - `channelId` (string)
   - `messageId` (string | null)
   - `entries` (string[], unique Discord User IDs)
   - `winners` (string[])
   - `requirements` (`{ minXp?: number, minElo?: number, requiredRoleId?: string | null }`)
   - `status` (`"active"` | `"ended"` | `"cancelled"`)
   - `endAt` (Timestamp)
   - `endedAt` (Timestamp | null)
   - `createdAt` (Timestamp)
   - `updatedAt` (Timestamp)

8. **`guilds/{guildId}/events/{eventId}`** — Persistent clan events
   - `id` (string)
   - `title` (string)
   - `description` (string)
   - `hostId` (string)
   - `channelId` (string)
   - `messageId` (string | null)
   - `startsAt` (Timestamp)
   - `maxParticipants` (number | null)
   - `xpReward` (number)
   - `registrations` (string[])
   - `attendees` (string[])
   - `status` (`"scheduled"` | `"live"` | `"completed"` | `"cancelled"`)
   - `reminderSent` (boolean)
   - `startedAt` (Timestamp | null)
   - `completedAt` (Timestamp | null)
   - `createdAt` (Timestamp)
   - `updatedAt` (Timestamp)

9. **`guilds/{guildId}/tickets/{ticketId}`** — Support tickets & transcripts
   - `id` (string)
   - `ownerId` (string)
   - `channelId` (string)
   - `participants` (string[])
   - `status` (`"open"` | `"closed"`)
   - `transcript` (string | null)
   - `messageCount` (number)
   - `createdAt` (Timestamp)
   - `closedAt` (Timestamp | null)
   - `closedBy` (string | null)
   - `reopenedAt` (Timestamp | null)
   - `updatedAt` (Timestamp)

10. **`guilds/{guildId}/moderation/{caseId}`** — Moderation cases & warnings
    - `id` (string)
    - `type` (`"ban"` | `"unban"` | `"kick"` | `"timeout"` | `"untimeout"` | `"warn"` | `"clear"` | `"purge"` | `"lock"` | `"unlock"` | `"slowmode"` | `"nick"` | `"role"` | `"automod"`)
    - `targetId` (string | null)
    - `moderatorId` (string)
    - `reason` (string)
    - `durationMinutes` (number | null)
    - `metadata` (object)
    - `createdAt` (Timestamp)

11. **`guilds/{guildId}/logs/{logId}`** — System & security audit logs
    - `category` (`"match"` | `"moderation"` | `"automod"` | `"sync"` | `"giveaway"` | `"event"` | `"ticket"` | `"auth"` | `"config"` | `"system"`)
    - `action` (string)
    - `actorId` (string | null)
    - `targetId` (string | null)
    - `details` (object)
    - `createdAt` (Timestamp)

12. **`guilds/{guildId}/suggestions/{suggestionId}`** — Member suggestions
    - `id` (string)
    - `authorId` (string)
    - `channelId` (string)
    - `messageId` (string | null)
    - `content` (string)
    - `status` (`"open"` | `"approved"` | `"rejected"`)
    - `upvotes` (string[])
    - `downvotes` (string[])
    - `createdAt` (Timestamp)

13. **`guilds/{guildId}/polls/{pollId}`** — Server polls
    - `id` (string)
    - `creatorId` (string)
    - `channelId` (string)
    - `messageId` (string | null)
    - `question` (string)
    - `options` (`Array<{ index: number, label: string }>`)
    - `votes` (`Record<string, number>`, keyed by Discord User ID)
    - `status` (`"active"` | `"closed"`)
    - `endsAt` (Timestamp | null)
    - `createdAt` (Timestamp)

14. **`guilds/{guildId}/sessions/{sessionHash}`** — Dashboard OAuth2 sessions
    - `sessionHash` (string, SHA-256 hex digest of raw HTTP-only cookie token)
    - `discordId` (string)
    - `guildId` (string)
    - `createdAt` (Timestamp)
    - `lastAccessedAt` (Timestamp)
    - `expiresAt` (Timestamp)

---

## Daily Rewards, Zenyth Tokens (ZT), Shop & Battle Pass Extensions

### Additive Fields on `guilds/{guildId}/members/{discordId}`
- `tokens` (number, default `0` — Zenyth Tokens balance, earnable currency only)
- `lifetimeTokensEarned` (number, default `0`)
- `lifetimeTokensSpent` (number, default `0`)
- `streak` (number, default `0` — current consecutive daily claim streak in `Asia/Kolkata`)
- `longestStreak` (number, default `0` — permanently preserved max daily streak)
- `lastDailyClaimDay` (string | null, `YYYY-MM-DD` in `Asia/Kolkata`)
- `lastDailyClaimAt` (Timestamp | null)
- `totalDailyClaims` (number, default `0`)
- `streakFreezes` (number, default `0` — limited streak recovery charges)
- `milestonesUnlocked` (string[] — unlocked streak milestone IDs)
- `seasonXp` (number, default `0` — Battle Pass Season XP separate from XP and ZT)
- `activeSeasonId` (string | null)
- `battlePassPremium` (boolean, default `false`)
- `activeCosmetics` (`{ title?: string|null, frame?: string|null, badge?: string|null, profileColor?: string|null }`)

### New Collections (13 Economy & Progression Collections)
15. **`guilds/{guildId}/tokenLedger/{txId}`** — Immutable reward/spend/refund ledger with deterministic or unique `txId` preventing duplicate payouts.
16. **`guilds/{guildId}/missions/{missionId}`** — Daily, weekly, and seasonal mission templates (`type`: `daily` | `weekly` | `seasonal`, `metric`, `target`, `tokenReward`, `xpReward`, `seasonXpReward`).
17. **`guilds/{guildId}/missionProgress/{discordId__missionId__periodKey}`** — Per-member per-period progress tracking, expiry timestamps, and one-time claim state.
18. **`guilds/{guildId}/achievements/{achievementId}`** — Achievement catalog (milestones, matches, wins, events, economy).
19. **`guilds/{guildId}/achievementUnlocks/{discordId__achievementId}`** — Permanent one-time achievement unlock records.
20. **`guilds/{guildId}/shopItems/{itemId}`** — Earnable Token Shop (`storeType: "token"`) and compliance-gated Premium Cosmetic Shop (`storeType: "premium"`). Never sells ELO, wins, ranks, moderator powers, or competitive advantages.
21. **`guilds/{guildId}/inventory/{entryId}`** — Owned permanent and timed cosmetics (`role`, `title`, `badge`, `frame`, `color`, `event_ticket`, `streak_freeze`), equip state, and expiration timestamps.
22. **`guilds/{guildId}/shopPurchases/{purchaseId}`** — Purchase receipts and owner-issued refund records.
23. **`guilds/{guildId}/seasons/{seasonId}`** — Seasonal Battle Pass configuration with 30 levels (`freeReward` + `premiumReward`).
24. **`guilds/{guildId}/battlePassProgress/{seasonId__discordId}`** — Per-member per-season Season XP, level, premium unlock flag, and claimed level arrays.
25. **`guilds/{guildId}/paymentOrders/{orderId}`** — Server-verified premium cosmetic/Battle Pass orders (gated by `PREMIUM_PAYMENTS_ENABLED`).
26. **`guilds/{guildId}/paymentWebhooks/{eventId}`** — Idempotency ledger of verified HMAC-SHA256 webhook deliveries.
27. **`guilds/{guildId}/monetizationMetrics/{periodKey}`** — Aggregate monetization metrics (orders, gross cents, refunds, chargebacks).
