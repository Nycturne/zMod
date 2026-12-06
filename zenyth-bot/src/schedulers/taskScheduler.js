import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import { finalizeGiveaway } from '../services/giveawayService.js';
import { buildPollButtons, buildPollEmbed } from '../services/communityService.js';
import { retryPendingRoleSyncs } from '../services/memberSyncService.js';

/**
 * Execute one recovery & maintenance sweep for giveaways, event reminders,
 * expired polls, and expired dashboard sessions.
 */
export async function runScheduledSweep(context) {
  const { store, client, configManager } = context;
  const nowMs = Date.now();
  const nowTs = Timestamp.fromMillis(nowMs);

  // 1. Finalize any active giveaways whose endAt timestamp has elapsed
  const dueGiveaways = await store.giveaways
    .where('status', '==', 'active')
    .where('endAt', '<=', nowTs)
    .get();

  for (const doc of dueGiveaways.docs) {
    await finalizeGiveaway(context, doc.id, client?.user?.id ?? 'scheduler').catch((err) => {
      console.error(`[scheduler] Giveaway ${doc.id} finalization failed:`, err.message);
    });
  }

  // 2. Send 1-hour reminders for scheduled events atomically
  const oneHourAheadTs = Timestamp.fromMillis(nowMs + 60 * 60 * 1000);
  const upcomingEvents = await store.events
    .where('status', '==', 'scheduled')
    .where('startsAt', '<=', oneHourAheadTs)
    .get();

  for (const doc of upcomingEvents.docs) {
    const startsMs = doc.get('startsAt')?.toMillis?.() ?? 0;
    if (startsMs <= nowMs || doc.get('reminderSent') === true) continue;

    const claimed = await store.db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      if (!fresh.exists || fresh.get('status') !== 'scheduled' || fresh.get('reminderSent') === true) {
        return null;
      }
      tx.update(doc.ref, { reminderSent: true, updatedAt: Field.serverTimestamp() });
      return fresh.data();
    });

    if (claimed && client) {
      const { general } = await configManager.getState();
      const targetChannelId = claimed.channelId || general.eventChannelId || general.logChannelId;
      if (targetChannelId) {
        const ch = await client.channels.fetch(targetChannelId).catch(() => null);
        if (ch?.isTextBased()) {
          const regs = (claimed.registrations ?? []).map((id) => `<@${id}>`).join(' ');
          await ch.send(
            `Reminder: **${claimed.title}** starts <t:${Math.floor(startsMs / 1000)}:R>! ${regs}`.trim()
          ).catch(() => {});
        }
      }
    }
  }

  // 3. Close expired timed polls
  const duePolls = await store.polls
    .where('status', '==', 'active')
    .where('endsAt', '<=', nowTs)
    .get();

  for (const doc of duePolls.docs) {
    const closed = await store.db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      if (!fresh.exists || fresh.get('status') !== 'active') return null;
      tx.update(doc.ref, { status: 'closed' });
      return { ...fresh.data(), id: doc.id, status: 'closed' };
    });
    if (closed && client && closed.channelId && closed.messageId) {
      const ch = await client.channels.fetch(closed.channelId).catch(() => null);
      if (ch?.isTextBased()) {
        const msg = await ch.messages.fetch(closed.messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            embeds: [buildPollEmbed(closed)],
            components: [buildPollButtons(closed.id, closed.options ?? [], true)]
          }).catch(() => {});
        }
      }
    }
  }

  // 4. Prune expired dashboard sessions (up to 50 per sweep)
  const expiredSessions = await store.sessions
    .where('expiresAt', '<', nowTs)
    .limit(50)
    .get();

  if (!expiredSessions.empty) {
    const batch = store.db.batch();
    for (const doc of expiredSessions.docs) {
      batch.delete(doc.ref);
    }
    await batch.commit().catch(() => {});
  }

  // 5. Retry any failed Discord role synchronizations
  if (client?.guilds?.cache) {
    const guild = client.guilds.cache.get(context.env?.guildId);
    if (guild) {
      await retryPendingRoleSyncs(context, guild).catch(() => {});
    }
  }
}

/**
 * Start the recurring background task scheduler (with safe overlap guard).
 */
export function startTaskScheduler(context, intervalMs = 20_000) {
  let running = false;

  const runNow = async () => {
    if (running) return;
    running = true;
    try {
      await runScheduledSweep(context);
    } catch (err) {
      console.error('[scheduler] Sweep error:', err.message);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(runNow, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    runNow,
    stop() {
      clearInterval(timer);
    }
  };
}
