# ZENYTH Owner Control — Gap Analysis

**Scope:** Existing `ZENYTH-PRODUCTION` owner dashboard (`/owner`, `/api/owner/*`), bot configuration (`zenyth-bot/src/`), and Firestore schema (`guilds/{guildId}/*`).  
**Authorization Rule:** Exclusive access via `ZENYTH_OWNER_DISCORD_ID` verified server-side on every request.

| # | Area | Current Classification | Observed State & Gaps to Fill |
|---|---|---|---|
| 1 | Member info & editable profile fields | **Implemented but missing editing functionality** | `/owner` displays member profiles and roles, but cannot edit `globalName`, `isMember`, `adminPermissions`, or live Discord nickname (`nick` via Discord Bot API). |
| 2 | Member stats (ELO, XP, points, W/L/D) | **Missing** (in Owner Dashboard) | No owner API/UI to edit `elo`, `xp`, `points`, `wins`, `losses`, `draws`, recalculate `matchesPlayed`/`activity`/`rankTiers`, or roll back stat edits. |
| 3 | Competitive rank assignments & configs | **Partially implemented** | Assigning a member's rank role works; missing CRUD UI/API for `rankTiers` (`minElo`, `minXp`, `order`, `name`, `roleId`, `isDefault`). |
| 4 | Community role assignments & mappings | **Already implemented and working** | `/api/owner/members/[discordId]/roles`, `/api/owner/role-mappings`, and `/api/owner/members/[discordId]/retry-sync` handle all 5 community + 7 competitive roles with two-way sync. |
| 5 | Match records, corrections & history | **Missing** (in Owner Dashboard) | Read-only `/matches` exists; missing owner API/UI to edit match notes/records, void/rollback a match (transactionally reversing ELO/XP/points/W-L-D), or create an owner correction match. |
| 6 | Giveaway settings, entries & results | **Missing** (in Owner Dashboard) | Bot commands exist; missing owner API/UI to edit `prize`/`winnerCount`/`endAt`/`requirements`, remove entries, end, reroll, or cancel giveaways. |
| 7 | Event info, participants & attendance | **Missing** (in Owner Dashboard) | Bot commands exist; missing owner API/UI to edit event details (`title`, `description`, `startsAt`, `maxParticipants`, `xpReward`, `status`), manage `registrations`/`attendees`, or cancel/complete events. |
| 8 | Ticket records, categories & settings | **Missing** (in Owner Dashboard) | Bot commands exist; missing owner API/UI to inspect ticket transcripts, close/reopen tickets (with Discord channel permission overwrite sync), or edit `ticketCategoryId`/`staffRoleIds`. |
| 9 | Moderation records & configuration | **Missing** (in Owner Dashboard) | Bot commands exist; missing owner API/UI to inspect/revoke `moderation` cases (or remove Discord timeout) and edit `config/automod` rules. |
| 10 | Bot commands & feature settings | **Missing** (in Owner Dashboard) | Missing `config/xp` editor, `config/features` (`disabledCommands`, feature toggles enforced by bot `interactionCreate.js`), and owner UI controls. |
| 11 | Welcome, announcement & logging configs | **Missing** (in Owner Dashboard) | Missing `config/general` channel/welcome/goodbye template editor and owner announcement publisher via Discord Bot API. |
| 12 | Website dashboard content & display settings | **Missing** | Landing, login, and dashboard display flags/copy are static; needs Firestore `config/website` + owner editor + live reads in `/`, `/login`, `/dashboard`. |
| 13 | Clan configuration & admin settings | **Partially implemented** | `config/general` role IDs exist in backend; missing owner UI/API to edit `adminRoleIds`, `leaderRoleIds`, `staffRoleIds`, `guilds/{id}` name, and per-member `adminPermissions`. |
| 14 | Permitted DB records & sync operations | **Partially implemented** | Role sync & retry exist; missing owner UI/API for audit logs (`logs`), `suggestions`/`polls` moderation, and full guild Discord member/role sync trigger. |
