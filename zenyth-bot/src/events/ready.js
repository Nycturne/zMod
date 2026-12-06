import { Events } from 'discord.js';
import { ensureGuildBaseline } from '../database/firebase.js';
import { syncAllGuildMembers } from '../services/memberSyncService.js';

export function registerReadyEvent(client, context) {
  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Zenyth bot online as ${readyClient.user.tag}`);

    try {
      const guild = await readyClient.guilds.fetch(context.env.guildId);
      await ensureGuildBaseline(context.store, {
        guildName: guild.name,
        guildIcon: guild.icon ?? null,
        memberCount: guild.memberCount,
        envGeneral: context.env.bootstrapGeneral
      });
      context.configManager.invalidate();

      const summary = await syncAllGuildMembers(context, guild);
      console.log(
        `[ready] Initial member sync complete for "${guild.name}" (${summary.syncedCount}/${summary.totalFetched} synced).`
      );

      if (context.scheduler?.runNow) {
        await context.scheduler.runNow();
      }

      if (typeof context.onReadyComplete === 'function') {
        await context.onReadyComplete(readyClient, guild, summary);
      }
    } catch (err) {
      console.error('[ready] Startup synchronization failed:', err);
    }
  });
}
