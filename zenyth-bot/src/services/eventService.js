import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import { awardMemberXp } from './xpService.js';
import { recordAuditEvent } from './auditLogService.js';
import { handleConfirmedEventRewards } from './rewardsCoordinator.js';

export function buildEventEmbed(eventData) {
  const startsMs = eventData.startsAt?.toMillis?.() ?? new Date(eventData.startsAt).getTime();
  const regCount = (eventData.registrations ?? []).length;
  const limitLabel = eventData.maxParticipants ? `${regCount}/${eventData.maxParticipants}` : String(regCount);

  const embed = new EmbedBuilder()
    .setColor(eventData.status === 'cancelled' ? 0x525252 : 0xd4d4d4)
    .setTitle(`Event · ${eventData.title}`)
    .setDescription(eventData.description || 'No description provided.')
    .addFields(
      { name: 'Host', value: `<@${eventData.hostId}>`, inline: true },
      { name: 'Status', value: String(eventData.status).toUpperCase(), inline: true },
      { name: 'Starts', value: `<t:${Math.floor(startsMs / 1000)}:F> (<t:${Math.floor(startsMs / 1000)}:R>)`, inline: false },
      { name: 'Participants', value: limitLabel, inline: true },
      { name: 'Participation XP', value: `${eventData.xpReward ?? 100} XP`, inline: true }
    )
    .setFooter({ text: `Event ID: ${eventData.id}` })
    .setTimestamp();

  return embed;
}

export function buildEventButtons(eventId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`event:register:${eventId}`)
      .setLabel('Register')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`event:unregister:${eventId}`)
      .setLabel('Unregister')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled)
  );
}

export async function createClanEvent(context, {
  title,
  description = '',
  startsAtDate,
  maxParticipants = null,
  xpReward = null,
  hostId,
  channel
}) {
  if (!(startsAtDate instanceof Date) || Number.isNaN(startsAtDate.getTime()) || startsAtDate.getTime() <= Date.now()) {
    throw new Error('Provide a valid future ISO date/time (e.g. 2026-12-20T18:00:00Z).');
  }

  const { xp: xpConfig } = await context.configManager.getState();
  const resolvedXp = xpReward ?? xpConfig.eventParticipationXp;
  const ref = context.store.events.doc();

  const eventDoc = {
    id: ref.id,
    title,
    description,
    hostId,
    channelId: channel.id,
    messageId: null,
    startsAt: Timestamp.fromDate(startsAtDate),
    maxParticipants: maxParticipants ?? null,
    xpReward: resolvedXp,
    registrations: [],
    attendees: [],
    status: 'scheduled',
    reminderSent: false,
    startedAt: null,
    completedAt: null,
    createdAt: Field.serverTimestamp(),
    updatedAt: Field.serverTimestamp()
  };

  await ref.set(eventDoc);

  const msg = await channel.send({
    embeds: [buildEventEmbed({ ...eventDoc, startsAt: startsAtDate })],
    components: [buildEventButtons(ref.id, false)]
  });
  await ref.update({ messageId: msg.id, updatedAt: Field.serverTimestamp() });

  await recordAuditEvent(context, {
    category: 'event',
    action: 'event_created',
    actorId: hostId,
    summary: `Event **${title}** (\`${ref.id}\`) scheduled for <t:${Math.floor(startsAtDate.getTime() / 1000)}:F>.`
  });

  return { ...eventDoc, messageId: msg.id };
}

export async function updateEventRegistration(context, eventId, userId, action) {
  const { store, client } = context;
  const ref = store.events.doc(eventId);

  const result = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new Error('Event not found.');
    }
    const data = snap.data();
    if (data.status !== 'scheduled' && data.status !== 'live') {
      throw new Error(`Event is ${data.status} and no longer accepts registration changes.`);
    }

    const current = Array.isArray(data.registrations) ? data.registrations : [];
    if (action === 'register') {
      if (current.includes(userId)) {
        return { message: 'You are already registered for this event.', data, count: current.length };
      }
      if (data.maxParticipants && current.length >= data.maxParticipants) {
        throw new Error(`This event has reached its limit of **${data.maxParticipants}** participants.`);
      }
      const next = [...current, userId];
      tx.update(ref, { registrations: next, updatedAt: Field.serverTimestamp() });
      return { message: `Registered for **${data.title}** (${next.length}${data.maxParticipants ? `/${data.maxParticipants}` : ''}).`, data: { ...data, registrations: next }, count: next.length };
    }

    if (!current.includes(userId)) {
      return { message: 'You are not registered for this event.', data, count: current.length };
    }
    const next = current.filter((id) => id !== userId);
    tx.update(ref, { registrations: next, updatedAt: Field.serverTimestamp() });
    return { message: `Unregistered from **${data.title}**.`, data: { ...data, registrations: next }, count: next.length };
  });

  if (client && result.data.channelId && result.data.messageId) {
    const ch = await client.channels.fetch(result.data.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      const msg = await ch.messages.fetch(result.data.messageId).catch(() => null);
      if (msg) {
        await msg.edit({ embeds: [buildEventEmbed(result.data)] }).catch(() => {});
      }
    }
  }

  return result;
}

export async function startClanEvent(context, eventId, actorId) {
  const { store, client } = context;
  const ref = store.events.doc(eventId);

  const updated = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Event not found.');
    const data = snap.data();
    if (data.status !== 'scheduled') {
      throw new Error(`Cannot start event in status "${data.status}".`);
    }
    const attendees = [...new Set(data.registrations ?? [])];
    tx.update(ref, {
      status: 'live',
      attendees,
      startedAt: Field.serverTimestamp(),
      updatedAt: Field.serverTimestamp()
    });
    return { ...data, status: 'live', attendees };
  });

  if (client && updated.channelId) {
    const ch = await client.channels.fetch(updated.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      const mentions = updated.attendees.length ? updated.attendees.map((id) => `<@${id}>`).join(' ') : 'No registrations yet.';
      await ch.send(`Event **${updated.title}** is now **LIVE**! ${mentions}`).catch(() => {});
    }
  }

  await recordAuditEvent(context, {
    category: 'event',
    action: 'event_started',
    actorId,
    summary: `Event **${updated.title}** (\`${eventId}\`) started by <@${actorId}>.`
  });

  return updated;
}

export async function endClanEvent(context, eventId, actorId, guild) {
  const { store, client } = context;
  const ref = store.events.doc(eventId);

  const completed = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Event not found.');
    const data = snap.data();
    if (data.status !== 'scheduled' && data.status !== 'live') {
      throw new Error(`Event is already ${data.status}.`);
    }

    const hadLiveCheckin = data.status === 'live' || (Array.isArray(data.attendees) && data.attendees.length > 0);
    const attendees = [...new Set([...(data.attendees ?? []), ...(data.registrations ?? [])])];
    tx.update(ref, {
      status: 'completed',
      attendees,
      completedAt: Field.serverTimestamp(),
      updatedAt: Field.serverTimestamp()
    });
    return { ...data, status: 'completed', attendees, wasLive: hadLiveCheckin };
  });

  // Award XP per participant outside the single status transaction so >500 participants work reliably
  const xpReward = Number(completed.xpReward) || 100;
  let awardedCount = 0;
  for (let i = 0; i < completed.attendees.length; i += 10) {
    const chunk = completed.attendees.slice(i, i + 10);
    const results = await Promise.allSettled(
      chunk.map((userId) =>
        awardMemberXp(context, { guild, userId, amount: xpReward, source: 'event' })
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value?.awarded) awardedCount += 1;
    }
  }

  if (client && completed.channelId) {
    const ch = await client.channels.fetch(completed.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      if (completed.messageId) {
        const msg = await ch.messages.fetch(completed.messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            embeds: [buildEventEmbed(completed)],
            components: [buildEventButtons(eventId, true)]
          }).catch(() => {});
        }
      }
      await ch.send(
        `Event **${completed.title}** has ended. **${awardedCount}** participant(s) received **${xpReward} XP**.`
      ).catch(() => {});
    }
  }

  await recordAuditEvent(context, {
    category: 'event',
    action: 'event_completed',
    actorId,
    summary: `Event **${completed.title}** (\`${eventId}\`) ended; ${awardedCount} member(s) awarded ${xpReward} XP.`
  });

  if (completed.wasLive) {
    await handleConfirmedEventRewards(context, {
      eventId,
      attendees: completed.attendees,
      wasLive: completed.wasLive
    }).catch(() => {});
  }

  return { completed, awardedCount, xpReward };
}

export async function cancelClanEvent(context, eventId, actorId, reason = 'Cancelled by organizer') {
  const { store, client } = context;
  const ref = store.events.doc(eventId);

  const cancelled = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Event not found.');
    const data = snap.data();
    if (data.status === 'completed' || data.status === 'cancelled') {
      throw new Error(`Event is already ${data.status}.`);
    }
    tx.update(ref, { status: 'cancelled', updatedAt: Field.serverTimestamp() });
    return { ...data, status: 'cancelled' };
  });

  if (client && cancelled.channelId) {
    const ch = await client.channels.fetch(cancelled.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      if (cancelled.messageId) {
        const msg = await ch.messages.fetch(cancelled.messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            embeds: [buildEventEmbed(cancelled)],
            components: [buildEventButtons(eventId, true)]
          }).catch(() => {});
        }
      }
      await ch.send(`Event **${cancelled.title}** has been cancelled. Reason: ${reason}`).catch(() => {});
    }
  }

  await recordAuditEvent(context, {
    category: 'event',
    action: 'event_cancelled',
    actorId,
    summary: `Event **${cancelled.title}** (\`${eventId}\`) cancelled by <@${actorId}>: ${reason}`
  });

  return cancelled;
}
