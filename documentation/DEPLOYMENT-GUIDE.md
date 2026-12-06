# ZENYTH Deployment Guide

## Architecture Summary
- **Website (`zenyth-dashboard`):** Deployed to **Vercel** (Next.js App Router + serverless API routes).
- **Discord Bot (`zenyth-bot`):** Deployed as an **always-on Node.js worker** (e.g., Railway, Fly.io, Render worker, or VPS). Vercel serverless functions cannot keep a Discord WebSocket gateway connection alive.
- **Database (`firebase/`):** Shared **Cloud Firestore** project with rules and indexes deployed via Firebase CLI.

---

## 1. Deploy Firestore Rules & Indexes
From the repository root:
```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

## 2. Deploy Dashboard to Vercel
1. Push your repository to a **private** GitHub repository (verify `.env` and `.env.local` are not tracked).
2. In Vercel → **Add New → Project**, import the repository and set **Root Directory** to `zenyth-dashboard`.
3. Add all environment variables from `zenyth-dashboard/.env.example` under **Project Settings → Environment Variables**.
4. Set `DISCORD_REDIRECT_URI` to `https://YOUR-VERCEL-DOMAIN/api/auth/callback` and `NODE_ENV=production`.
5. Add that exact production callback URL in **Discord Developer Portal → OAuth2 → Redirects**.
6. Deploy and verify `https://YOUR-VERCEL-DOMAIN/login` and authenticated `/dashboard`.

## 3. Deploy Discord Bot Worker (Railway / Always-On Worker)
1. Create a Railway project from the same GitHub repository and set **Root Directory** to `zenyth-bot`.
2. `zenyth-bot/railway.json` and `zenyth-bot/Procfile` configure `npm ci` and `npm start`.
3. Add all variables from `zenyth-bot/.env.example` in service **Variables**.
4. Run **one** worker replica to prevent duplicate scheduled sweeps or message XP processing.
5. Run `npm run deploy` once (locally or via one-off command) whenever slash command definitions change.
6. Confirm startup logs show `Zenyth bot online as ...` and `Initial member sync complete`.
