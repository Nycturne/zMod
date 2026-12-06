# ZENYTH QA & Security Test Report

**Test Date:** 2026-12-06  
**Firebase Project:** `zmod-7a894`  
**Discord Guild Tested:** `1527208292844179617` (`Zenyth`, `195` non-bot members)  
**Bot Application Tested:** `zMod#0354` (`1579184050009022466`)  

---

## Automated Test Suites Executed

1. **Bot Unit & Integration Suite (`zenyth-bot`: `npm test`):** `33/33` passed (`0` failed, `0` skipped) across:
   - `tests/firebase-schema.test.js` (`9` tests)
   - `tests/phase-c-sync.test.js` (`5` tests)
   - `tests/phase-d-clan.test.js` (`5` tests)
   - `tests/phase-e-moderation.test.js` (`6` tests)
   - `tests/phase-f-community.test.js` (`5` tests)
   - `tests/phase-i-security-qa.test.js` (`3` tests)
2. **Dashboard Unit & Security Suite (`zenyth-dashboard`: `npm test`):** `12/12` passed (`0` failed, `0` skipped) across:
   - `tests/phase-g-auth.test.js` (`4` tests)
   - `tests/phase-h-data.test.js` (`4` tests)
   - `tests/phase-i-security-qa.test.js` (`4` tests)
3. **Production Build (`zenyth-dashboard`: `npm run build`):** Passed (`Next.js 15.5.29`, 14 routes compiled).
4. **Live Firestore Connectivity & Rules/Indexes:**
   - `firebase deploy --only firestore:rules,firestore:indexes --project zmod-7a894`: Passed (`20` composite indexes + `firestore.rules` released).
   - `npm run verify:firebase`: Passed (live Admin SDK transaction write/read/delete + guild config/rankTier check).
   - Live query audit across all `20` composite Firestore queries in `zmod-7a894`: `20/20` passed.
5. **Live Next.js HTTP & Firestore Session Verification (`node scripts/verify-dashboard-http.mjs`):**
   - Static secret scan across `29` compiled client JS chunks: Passed (`0` secret leaks).
   - Live HTTP integration tests on `next start -p 3199` against live Firestore: `8/8` scenarios passed.

---

## 28-Item Verification Matrix (Honest Status Breakdown)

| # | Requirement | Status | Evidence & Notes |
|---|---|---|---|
| 1 | Discord bot startup | **LIVE VERIFIED** | `zMod#0354` connected via `scripts/smoke-bot-startup.js` and `npm start`. |
| 2 | Slash command registration | **LIVE VERIFIED** | `npm run deploy` registered all `42` guild slash commands to `1527208292844179617`. |
| 3 | Discord member synchronization | **LIVE VERIFIED** | `195/195` non-bot members synced into `guilds/1527208292844179617/members` & `activity`. Also live `/profile` index bug discovered and fixed + re-verified across all `20` live Firestore queries. |
| 4 | Username and avatar updates | **UNIT VERIFIED (Mocked)** | `phase-c-sync.test.js` verified `buildMemberSyncPayload` & `syncMember` preserve `messageCount` and update username/avatar/roles. |
| 5 | Role synchronization | **UNIT VERIFIED (Mocked)** | `phase-i-security-qa.test.js` verified `syncMemberRankRole` adds/removes rank roles within bot hierarchy. |
| 6 | Rank calculations | **UNIT VERIFIED (Mocked)** | `firebase-schema.test.js` verified dual-threshold `resolveRankTier` requires both `minElo` and `minXp`. |
| 7 | ELO calculations | **UNIT VERIFIED (Mocked)** | `phase-d-clan.test.js` verified 1v1 win, upset draw, and `minElo` clamp. |
| 8 | XP calculations | **UNIT VERIFIED (Mocked)** | `phase-d-clan.test.js` & `firebase-schema.test.js` verified cooldown XP, level curve, and bot/unsynced filtering. |
| 9 | Match transaction integrity | **UNIT VERIFIED (Mocked)** | `phase-d-clan.test.js` verified atomic `members` + `activity` + `matches` + tier updates for wins & draws. |
| 10 | Duplicate match prevention | **UNIT VERIFIED (Mocked)** | `phase-d-clan.test.js` verified duplicate `match_ref` submissions throw `Duplicate match blocked`. |
| 11 | Giveaway entries | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified eligibility checks & duplicate-entry blocking. |
| 12 | Giveaway automatic ending | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified atomic `finalizeGiveaway` prevents double-ending. |
| 13 | Giveaway restart recovery | **LIVE + UNIT VERIFIED** | Live `runScheduledSweep()` executed cleanly on bot startup against deployed indexes; overdue finalization verified in `phase-f-community.test.js`. |
| 14 | Event registrations | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified registration, participant caps, and XP rewards. |
| 15 | Event reminders | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified atomic 1-hour reminder claim in `runScheduledSweep`. |
| 16 | Ticket creation | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified private overwrites (bot + owner + valid staff roles) & duplicate-open guard. |
| 17 | Ticket permissions | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified non-owner/non-staff closure block, staff-only reopen, and owner removal block. |
| 18 | Ticket closure | **UNIT VERIFIED (Mocked)** | `phase-f-community.test.js` verified chronological transcript archival on close. |
| 19 | Moderation permissions | **UNIT VERIFIED (Mocked)** | `phase-c-sync.test.js` & `phase-e-moderation.test.js` verified role/Discord perm checks and self/bot/owner/role hierarchy guards. |
| 20 | Warning history | **UNIT VERIFIED (Mocked)** | `phase-e-moderation.test.js` & `phase-i-security-qa.test.js` verified `warn` storage and `/warnings` null-timestamp safety. |
| 21 | Anti-spam | **UNIT VERIFIED (Mocked)** | `phase-e-moderation.test.js` verified rate, repeat, mention, invite, and blocked-word rules + staff/channel exemptions. |
| 22 | Discord OAuth2 | **UNIT + HTTP PARTIAL** | `phase-g-auth.test.js` verified authorize URL & timing-safe state; live HTTP confirmed invalid state redirect; **live `discord.com` OAuth code exchange awaits `DISCORD_CLIENT_SECRET` in `zenyth-dashboard/.env.local`.** |
| 23 | Non-member login rejection | **UNIT VERIFIED (Mocked)** | `phase-i-security-qa.test.js` verified `verifyGuildMemberWithBot` rejects HTTP `404` non-members; `/login?error=not_member` verified via live HTTP. |
| 24 | Dashboard member information | **LIVE HTTP + FIRESTORE VERIFIED** | `verify-dashboard-http.mjs` verified `GET /api/me` returns accurate stats & win rate for an isolated authenticated QA member in Firestore. |
| 25 | Leaderboard accuracy | **LIVE HTTP + FIRESTORE VERIFIED** | `verify-dashboard-http.mjs` verified `GET /api/leaderboard` against live Firestore; `phase-h-data.test.js` verified win-rate math. |
| 26 | Roster accuracy | **LIVE HTTP + FIRESTORE VERIFIED** | `verify-dashboard-http.mjs` verified `GET /api/roster` search & filtering against live Firestore. |
| 27 | Unauthorized API access | **LIVE HTTP VERIFIED** | `verify-dashboard-http.mjs` verified `401` on `/api/me`, `/api/leaderboard`, `/api/roster`, `/api/matches` (missing/forged cookies) & `403` cross-origin logout. |
| 28 | Session expiration | **LIVE HTTP + FIRESTORE VERIFIED** | `verify-dashboard-http.mjs` verified expired cookie returns `401` and deletes the expired Firestore session document. |
