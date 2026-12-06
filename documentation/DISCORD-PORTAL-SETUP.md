# Discord Developer Portal Setup Guide

## 1. Application & OAuth2 Settings
1. Open [Discord Developer Portal](https://discord.com/developers/applications) and select your Zenyth application.
2. Copy **Application ID** → `DISCORD_CLIENT_ID` (used in both `zenyth-bot/.env` and `zenyth-dashboard/.env.local`).
3. Go to **OAuth2 → General**:
   - Copy/reset **Client Secret** → `DISCORD_CLIENT_SECRET` (`zenyth-dashboard/.env.local` only).
   - Under **Redirects**, add:
     - Local development: `http://localhost:3000/api/auth/callback`
     - Production (Vercel): `https://YOUR-VERCEL-DOMAIN/api/auth/callback`
   - Click **Save Changes**.

## 2. Bot Settings & Privileged Intents
1. Go to **Bot**:
   - Copy/reset **Bot Token** → `DISCORD_TOKEN` (`zenyth-bot/.env`) and `DISCORD_BOT_TOKEN` (`zenyth-dashboard/.env.local`).
   - Enable **Server Members Intent** (required for member join/leave/update sync and startup sync).
   - Enable **Message Content Intent** only if you want bad-word, Discord invite, and repeated-message automoderation (`ENABLE_MESSAGE_CONTENT_INTENT=true` in `zenyth-bot/.env`). Message XP never reads or stores message content.
   - Click **Save Changes**.

## 3. Bot Invite Permissions (Least Privilege)
Do **not** grant `Administrator` unnecessarily. Generate an invite URL under **OAuth2 → URL Generator** with scopes `bot` and `applications.commands`, and select:
- View Channels
- Send Messages
- Embed Links
- Attach Files
- Read Message History
- Manage Roles *(place bot role above configurable rank roles and below admin roles)*
- Manage Channels *(for `/lock`, `/unlock`, `/slowmode`, and private ticket channels)*
- Manage Messages *(for `/clear`, `/purge`, and automod deletion)*
- Manage Nicknames *(for `/nick`)*
- Moderate Members *(for `/timeout`, `/untimeout`, and automod timeout)*
- Kick Members *(for `/kick`)*
- Ban Members *(for `/ban`, `/unban`)*
