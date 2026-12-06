# ZENYTH Backup & Recovery Guide

## 1. Automated Scheduled Firestore Backups (Recommended)
Cloud Firestore supports managed daily/weekly scheduled exports via Google Cloud:
1. Enable billing / Cloud Storage bucket in the Google Cloud project backing `zmod-7a894` (e.g. `gs://zmod-7a894-firestore-backups`).
2. Configure a scheduled export policy:
   ```bash
   gcloud firestore backups schedules create \
     --database="(default)" \
     --recurrence=daily \
     --retention=14d
   ```
   Or export on demand before major migrations:
   ```bash
   gcloud firestore export gs://zmod-7a894-firestore-backups/$(date +%Y-%m-%d)
   ```

## 2. Exporting Critical Clan Collections
All competitive, configuration, and community records reside under `guilds/{DISCORD_GUILD_ID}/`:
- `members`, `matches`, `rankTiers`, `activity`, `config`
- `giveaways`, `events`, `tickets`, `moderation`, `logs`, `suggestions`, `polls`
- `sessions` (ephemeral; safe to clear without data loss)

## 3. Bot Worker Restart & Task Recovery
- **Giveaways:** `taskScheduler.js` queries active giveaways with `endAt <= now` on `ClientReady` and every 20 seconds, finalizing overdue giveaways inside a Firestore transaction so restarts never lose entries or double-announce winners.
- **Events:** Reminders use an atomic `reminderSent` transaction flag; scheduled/live events persist in Firestore across restarts.
- **Tickets:** Open ticket channels and transcripts persist in `guilds/{guildId}/tickets`.
- **Sessions:** Expired sessions are deleted lazily on access and periodically in batches of 50 by `taskScheduler.js`.

## 4. Incident & Secret Rotation Procedure
If any credential (`DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET`, or service account private key) is suspected exposed:
1. Immediately reset the token/secret in Discord Developer Portal and/or revoke the service account key in Google Cloud IAM.
2. Update environment variables in Railway/Vercel and restart/redeploy both services.
3. Clear `guilds/{guildId}/sessions` to force fresh OAuth2 re-verification for all dashboard users.
4. Review `guilds/{guildId}/logs` for suspicious activity.
