# ZENYTH Clan Platform

Production Discord clan management bot and Next.js member dashboard sharing one Firebase Firestore database (`zmod-7a894`).

## Repository Structure

- `zenyth-bot/` — Always-on Node.js (`discord.js` v14) worker with 42 slash commands, member/role sync, dual-threshold Firestore rank tiers, 1v1 ELO/XP match transactions, moderation, basic automoderation, giveaways, events, tickets, and schedulers.
- `zenyth-dashboard/` — Next.js 15 App Router dashboard with Discord OAuth2 membership verification, SHA-256 hashed HTTP-only sessions, member overview, paginated leaderboard, clan roster, and match history.
- `firebase/` — Firestore security rules (`firestore.rules`), 20 composite indexes (`firestore.indexes.json`), and collection schema (`SCHEMA.md`).
- `scripts/` — End-to-end verification helpers (`verify-dashboard-http.mjs`).
- `documentation/` — Installation, Discord Developer Portal, Firebase setup, local testing, deployment, backup/recovery guides, and test report.

## Quick Links

- [Installation Guide](documentation/INSTALLATION-GUIDE.md)
- [Discord Developer Portal Setup](documentation/DISCORD-PORTAL-SETUP.md)
- [Firebase Setup Guide](documentation/FIREBASE-SETUP.md)
- [Local Testing Guide](documentation/LOCAL-TESTING-GUIDE.md)
- [Deployment Guide](documentation/DEPLOYMENT-GUIDE.md)
- [Backup & Recovery Guide](documentation/BACKUP-RECOVERY-GUIDE.md)
- [Test Report](documentation/TEST-REPORT.md)
