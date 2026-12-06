# ZENYTH Web Dashboard (`zenyth-dashboard`)

Minimalist dark/monochrome Next.js 15 App Router dashboard with Discord OAuth2 authentication and server-side Firebase Admin SDK queries.

## Pages
- `/` — Landing page
- `/login` — Discord OAuth2 sign-in and rejection notices
- `/dashboard` — Authenticated member profile, rank, ELO, XP, points, W/L/D, win rate, leaderboard rank, join date, and recent matches
- `/leaderboard` — Sortable (`elo`, `xp`, `points`, `wins`) and paginated rankings
- `/roster` — Searchable/filterable active & former clan roster with Discord roles and avatars
- `/matches` — Paginated personal and clan-wide 1v1 match history

## Quick Start
1. Copy `.env.example` to `.env.local` and configure Discord OAuth2, Bot Token, Guild ID, and Firebase Admin credentials.
2. `npm install`
3. `npm run dev` (or `npm run build && npm start`)

Never expose secrets with `NEXT_PUBLIC_`.
