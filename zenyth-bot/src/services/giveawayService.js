import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';
import { recordAuditEvent } from './auditLogService.js';

/**
 * Unbiased Fisher-Yates shuffle to pick up to winnerCount unique winners.
 */
export function pickRandomWinners(entries = [], winnerCount = 1) {
  const pool = [...new Set(entries)];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(1, Number(winnerCount) || 1));
}

/**
 * Verify giveaway eligibility requirements against member Discord roles and Firestore stats.
 */
export function checkGiveawayEligibility(requirements = {}, member, memberData = null) {
  if (!requirements || typeof requirements !== 'object') return { ok: true };

  if (requirements.requiredRoleId && !member?.roles?.cache?.has(requirements.requiredRoleId)) {
    return { ok: false, reason: `You need the <@&${requirements.requiredRoleId}> role to enter this giveaway.` };
  }
  if (Number(requirements.minElo) > 0) {
    const elo = Number(memberData?.elo ?? 0);
    if (!memberData || elo < Number(requirements.minElo)) {
      return { ok: false, reason: `Requires at least **${requirements.minElo} ELO** to enter.` };
    }
  }
  if (Number(requirements.minXp) > 0) {
    const xp = Number(memberData?.xp ?? 0);
    if (!memberData || xp < Number(requirements.minXp)) {
      return { ok: false, reason: `Requires at least **${requirements.minXp} XP** to enter.` };
    }
  }
  return { ok: true };
}

export function buildGiveawayEmbed({ id, prize, winnerCount, hostId, endAtMs, requirements = {}, entriesCount = 0, status = 'active', winners = [] }) {
  const embed = new EmbedBuilder()
    .setColor(status === 'active' ? 0xd4d4d4 : 0x525252)
    .setTitle(`Giveaway · ${prize}`)
    .addFields(
      { name: 'Hosted By', value: `<@${hostId}>`, inline: true },
      { name: 'Winners', value: String(winnerCount), inline: true },
      { name: 'Entries', value: String(entriesCount), inline: true },
      { name: status === 'active' ? 'Ends' : 'Status', value: status === 'active' ? `<t:${Math.floor(endAtMs / 1000)}:R>` : status.toUpperCase(), inline: true }
    )
    .setFooter({ text: `Giveaway ID: ${id}` })
    .setTimestamp();

  const reqParts = [];
  if (requirements.minElo > 0) reqParts.push(`Min ELO: ${requirements.minElo}`);
  if (requirements.minXp > 0) reqParts.push(`Min XP: ${requirements.minXp}`);
  if (requirements.requiredRoleId) reqParts.push(`Role: <@&${requirements.requiredRoleId}>`);
  if (reqParts.length > 0) {
    embed.addFields({ name: 'Eligibility', value: reqParts.join(' · ') });
  }
  if (winners.length > 0) {
    embed.addFields({ name: 'Selected Winner(s)', value: winners.map((w) => `<@${w}>`).join(', ') });
  }
  return embed;
}

export async function createGiveaway(context, {
  prize,
  minutes,
  winnerCount = 1,
  hostId,
  channel,
  requirements = {}
}) {
  const ref = context.store.giveaways.doc();
  const endAtMs = Date.now() + minutes * 60_000;

  await ref.set({
    id: ref.id,
    prize,
    winnerCount,
    hostId,
    channelId: channel.id,
    messageId: null,
    entries: [],
    winners: [],
    requirements: {
      minElo: Number(requirements.minElo) || 0,
      minXp: Number(requirements.minXp) || 0,
      requiredRoleId: requirements.requiredRoleId || null
    },
    status: 'active',
    endAt: Timestamp.fromMillis(endAtMs),
    endedAt: null,
    createdAt: Field.serverTimestamp(),
    updatedAt: Field.serverTimestamp()
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`giveaway:enter:${ref.id}`)
      .setLabel('Enter Giveaway')
      .setStyle(ButtonStyle.Secondary)
  );

  const embed = buildGiveawayEmbed({
    id: ref.id,
    prize,
    winnerCount,
    hostId,
    endAtMs,
    requirements,
    entriesCount: 0
  });

  const msg = await channel.send({ embeds: [embed], components: [row] });
  await ref.update({ messageId: msg.id, updatedAt: Field.serverTimestamp() });

  await recordAuditEvent(context, {
    category: 'giveaway',
    action: 'giveaway_started',
    actorId: hostId,
    summary: `Giveaway **${prize}** (\`${ref.id}\`) started in <#${channel.id}> for ${minutes}m.`,
    details: { giveawayId: ref.id, winnerCount, endAtMs }
  });

  return { id: ref.id, endAtMs, messageId: msg.id };
}

export async function enterGiveaway(context, giveawayId, member) {
  const { store } = context;
  const gRef = store.giveaways.doc(giveawayId);
  const mRef = store.members.doc(member.id);

  return store.db.runTransaction(async (tx) => {
    const [gSnap, mSnap] = await Promise.all([tx.get(gRef), tx.get(mRef)]);
    if (!gSnap.exists) {
      throw new Error('Giveaway not found.');
    }
    const data = gSnap.data();
    const endAtMs = data.endAt?.toMillis?.() ?? Number(data.endAt) ?? 0;
    if (data.status !== 'active' || endAtMs <= Date.now()) {
      throw new Error('This giveaway has already ended.');
    }

    const eligibility = checkGiveawayEligibility(
      data.requirements,
      member,
      mSnap.exists ? mSnap.data() : null
    );
    if (!eligibility.ok) {
      throw new Error(eligibility.reason);
    }

    const entries = Array.isArray(data.entries) ? data.entries : [];
    if (entries.includes(member.id)) {
      return { entered: false, message: 'You are already entered in this giveaway.', count: entries.length };
    }

    const updatedEntries = [...entries, member.id];
    tx.update(gRef, {
      entries: updatedEntries,
      updatedAt: Field.serverTimestamp()
    });

    return { entered: true, message: `You entered the giveaway! Total entries: **${updatedEntries.length}**.`, count: updatedEntries.length };
  });
}

/**
 * Atomically finalize an active giveaway once inside a Firestore transaction and announce winners.
 */
export async function finalizeGiveaway(context, giveawayId, actorId = null) {
  const { store, client } = context;
  const ref = store.giveaways.doc(giveawayId);

  const outcome = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new Error('Giveaway not found.');
    }
    const data = snap.data();
    if (data.status !== 'active') {
      return { finalized: false, data };
    }

    const winners = pickRandomWinners(data.entries ?? [], data.winnerCount ?? 1);
    tx.update(ref, {
      status: 'ended',
      winners,
      endedAt: Field.serverTimestamp(),
      updatedAt: Field.serverTimestamp()
    });
    return { finalized: true, data, winners };
  });

  if (!outcome.finalized) {
    return outcome;
  }

  const { data, winners } = outcome;
  if (client && data.channelId) {
    const channel = await client.channels.fetch(data.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      if (data.messageId) {
        const msg = await channel.messages.fetch(data.messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            embeds: [
              buildGiveawayEmbed({
                id: giveawayId,
                prize: data.prize,
                winnerCount: data.winnerCount,
                hostId: data.hostId,
                endAtMs: Date.now(),
                requirements: data.requirements,
                entriesCount: (data.entries ?? []).length,
                status: 'ended',
                winners
              })
            ],
            components: []
          }).catch(() => {});
        }
      }

      const announcement = winners.length > 0
        ? `Giveaway **${data.prize}** ended! Winner(s): ${winners.map((w) => `<@${w}>`).join(', ')}`
        : `Giveaway **${data.prize}** ended with no entries.`;
      await channel.send(announcement).catch(() => {});
    }
  }

  await recordAuditEvent(context, {
    category: 'giveaway',
    action: 'giveaway_ended',
    actorId,
    summary: `Giveaway **${data.prize}** (\`${giveawayId}\`) ended with ${winners.length} winner(s).`,
    details: { giveawayId, winners }
  });

  return outcome;
}

export async function rerollGiveaway(context, giveawayId, actorId) {
  const { store, client } = context;
  const ref = store.giveaways.doc(giveawayId);

  const result = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Giveaway not found.');
    const data = snap.data();
    if (data.status !== 'ended') {
      throw new Error('Only an ended giveaway can be rerolled.');
    }
    const winners = pickRandomWinners(data.entries ?? [], data.winnerCount ?? 1);
    tx.update(ref, { winners, updatedAt: Field.serverTimestamp() });
    return { data, winners };
  });

  if (client && result.data.channelId) {
    const channel = await client.channels.fetch(result.data.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send(
        result.winners.length > 0
          ? `Giveaway **${result.data.prize}** rerolled! New winner(s): ${result.winners.map((w) => `<@${w}>`).join(', ')}`
          : `No entries available to reroll for **${result.data.prize}**.`
      ).catch(() => {});
    }
  }

  await recordAuditEvent(context, {
    category: 'giveaway',
    action: 'giveaway_rerolled',
    actorId,
    summary: `Giveaway **${result.data.prize}** (\`${giveawayId}\`) rerolled.`,
    details: { giveawayId, winners: result.winners }
  });

  return result;
}

export async function cancelGiveaway(context, giveawayId, actorId) {
  const { store, client } = context;
  const ref = store.giveaways.doc(giveawayId);

  const data = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Giveaway not found.');
    const g = snap.data();
    if (g.status !== 'active') {
      throw new Error(`Giveaway is already ${g.status}.`);
    }
    tx.update(ref, { status: 'cancelled', updatedAt: Field.serverTimestamp() });
    return g;
  });

  if (client && data.channelId && data.messageId) {
    const channel = await client.channels.fetch(data.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      const msg = await channel.messages.fetch(data.messageId).catch(() => null);
      if (msg) {
        await msg.edit({
          embeds: [
            buildGiveawayEmbed({
              id: giveawayId,
              prize: data.prize,
              winnerCount: data.winnerCount,
              hostId: data.hostId,
              endAtMs: Date.now(),
              requirements: data.requirements,
              entriesCount: (data.entries ?? []).length,
              status: 'cancelled'
            })
          ],
          components: []
        }).catch(() => {});
      }
    }
  }

  await recordAuditEvent(context, {
    category: 'giveaway',
    action: 'giveaway_cancelled',
    actorId,
    summary: `Giveaway **${data.prize}** (\`${giveawayId}\`) cancelled by <@${actorId}>.`
  });

  return data;
}
