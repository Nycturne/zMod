# ZENYTH Local Testing Guide

Use a dedicated Discord **test server** and test accounts rather than live clan competitive records.

## 1. Automated Unit & Integration Tests

### Bot Test Suite (`zenyth-bot/`)
```bash
cd zenyth-bot
npm test
```
Runs `node --test tests/*.test.js` covering Firestore schema/indexes, rank tier dual-threshold qualification, member sync (`messageCount` preservation), ELO/draw calculations, match transaction & duplicate prevention, XP cooldowns, moderation permissions/hierarchy, automoderation rules, giveaways, events, tickets, polls, suggestions, and scheduler recovery.

### Dashboard Unit Tests & Production Build (`zenyth-dashboard/`)
```bash
cd zenyth-dashboard
npm test
npm run build
```

### Live HTTP, Security Headers & Firestore Session Tests (Repository Root)
```bash
node scripts/verify-dashboard-http.mjs
```
Requires `zenyth-dashboard/.env.local` Firebase Admin variables and runs `next start` on port `3199` using isolated temporary test documents (`999999999999999901`) that are cleaned up in `finally`.

## 2. Live Discord & OAuth2 Smoke Verification
1. Verify Firestore connectivity:
   ```bash
   cd zenyth-bot
   npm run verify:firebase
   ```
2. Deploy slash commands to your test guild:
   ```bash
   npm run deploy
   ```
3. Verify bot login + full member sync (`scripts/smoke-bot-startup.js`) or start the worker (`npm start`).
4. Start the dashboard (`cd zenyth-dashboard && npm run dev`), open `http://localhost:3000`, and test:
   - Logging in with a Discord account **in** the configured server → redirects to `/dashboard`.
   - Logging in with a Discord account **not in** the configured server → redirects to `/login?error=not_member`.
   - Logging out → revokes Firestore session and redirects to `/login?logged_out=1`.
