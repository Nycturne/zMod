# ZENYTH Installation Guide

## Prerequisites
- **Node.js 20+** (verified on `v24.21.0`) and **npm 10+**
- **Firebase project** with Cloud Firestore enabled in Production mode
- **Discord application & bot** invited to your test or production Discord server

## 1. Clone & Configure Secrets
Never commit `.env`, `.env.local`, or Firebase service-account JSON files.

### Discord Bot (`zenyth-bot/`)
```bash
cd zenyth-bot
cp .env.example .env
npm install
```
Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, and optional role/channel IDs.

### Website Dashboard (`zenyth-dashboard/`)
```bash
cd zenyth-dashboard
cp .env.example .env.local
npm install
```
Fill in `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, and the **same** Firebase service account variables.

## 2. Deploy Firestore Rules & Indexes
From the repository root:
```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

## 3. Seed Database & Deploy Slash Commands
From `zenyth-bot/`:
```bash
npm run seed:firebase
npm run verify:firebase
npm run deploy
```

## 4. Start Both Services Locally
- Bot worker (`zenyth-bot/`): `npm start`
- Web dashboard (`zenyth-dashboard/`): `npm run dev` (or `npm run build && npm start`)
