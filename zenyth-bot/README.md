# ZENYTH Discord Bot (`zenyth-bot`)

Modular `discord.js` v14 worker running on Node.js 20+ with Firebase Admin SDK.

## Commands (`42` Slash Commands)
- **Clan (`13`):** `/rank`, `/profile`, `/leaderboard`, `/stats`, `/elo`, `/xp`, `/match-result`, `/match-history`, `/compare`, `/rank-list`, `/clan-info`, `/roster`, `/top-wins`
- **Moderation (`15`):** `/ban`, `/unban`, `/kick`, `/timeout`, `/untimeout`, `/warn`, `/warnings`, `/clear`, `/purge`, `/slowmode`, `/lock`, `/unlock`, `/nick`, `/role`, `/modstats`
- **Giveaways (`5` subcommands):** `/giveaway start|end|reroll|list|cancel`
- **Events (`8` subcommands):** `/event create|list|register|unregister|participants|start|end|cancel`
- **Tickets (`6` subcommands):** `/ticket setup|add|remove|close|reopen|transcript`
- **Utility (`11`):** `/help`, `/ping`, `/botinfo`, `/serverinfo`, `/userinfo`, `/avatar`, `/roleinfo`, `/channelinfo`, `/poll`, `/suggest`, `/announce`

## Quick Start
1. Copy `.env.example` to `.env` and fill in Discord + Firebase credentials.
2. `npm install`
3. `npm run seed:firebase`
4. `npm run deploy`
5. `npm start`

Run a single always-on worker instance to avoid duplicate message XP/automod processing.
