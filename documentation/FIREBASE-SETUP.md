# ZENYTH Firebase Setup & Deployment Guide

## 1. Create the Firebase Project
1. Go to the Firebase Console and create a project (e.g., `zenyth-clan-production`).
2. Enable **Cloud Firestore** in **Production mode** (do not start in Test mode).
3. Choose a Firestore region close to your Discord bot worker and Vercel region.

## 2. Generate Dedicated Service Account Credentials
1. In Firebase Console → **Project Settings** → **Service accounts**, click **Generate new private key**.
2. Extract these three values from the downloaded JSON file (never commit the JSON file to Git):
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY` (keep escaped `\n` newlines inside double quotes)
3. Copy `zenyth-bot/.env.example` to `zenyth-bot/.env` and `zenyth-dashboard/.env.example` to `zenyth-dashboard/.env.local`, and populate those variables along with `DISCORD_GUILD_ID`.

## 3. Deploy Firestore Security Rules and Indexes
From the `ZENYTH-PRODUCTION` root directory (using Firebase CLI):

```bash
npx firebase-tools login
npx firebase-tools use --add
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

- Rules file: `firebase/firestore.rules` (blocks all browser/client access; only Firebase Admin SDK may access data).
- Indexes file: `firebase/firestore.indexes.json` (20 composite indexes for leaderboards, roster, matches, giveaways, events, tickets, moderation, logs, suggestions, polls, and sessions).

## 4. Seed & Verify Database Connectivity
From `zenyth-bot/`:

```bash
npm install
npm run seed:firebase
node scripts/verify-firebase.js
```

## 5. Configure Zenyth Rank Tiers in Firestore
Competitive rank thresholds are never hardcoded in application logic. After seeding, configure your tiers under:
`guilds/{DISCORD_GUILD_ID}/rankTiers/{tierId}`

Each document requires:
- `id`: lowercase slug (e.g. `recruit`, `tier_1`)
- `name`: display label
- `order`: ascending integer (`0`, `1`, `2`, ...)
- `minElo`: minimum ELO required
- `minXp`: minimum XP required
- `roleId`: Discord Role ID string or `null`
- `isDefault`: boolean
