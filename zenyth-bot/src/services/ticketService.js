import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits
} from 'discord.js';
import { Field } from '../database/firebase.js';
import { checkBotPermissions, isStaffMember } from '../middleware/permissions.js';
import { recordAuditEvent } from './auditLogService.js';

/**
 * Fetch up to maxMessages (paginated in batches of 100) and format a plain-text transcript.
 */
export async function generateChannelTranscript(channel, maxMessages = 500) {
  const collected = [];
  let beforeId = undefined;

  while (collected.length < maxMessages) {
    const batch = await channel.messages.fetch({
      limit: Math.min(100, maxMessages - collected.length),
      ...(beforeId ? { before: beforeId } : {})
    });
    if (batch.size === 0) break;
    collected.push(...batch.values());
    beforeId = batch.last().id;
    if (batch.size < 100) break;
  }

  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = collected.map((m) => {
    const ts = new Date(m.createdTimestamp).toISOString();
    const author = m.author?.tag || m.author?.username || 'Unknown';
    const attachments = m.attachments?.size
      ? ` [attachments: ${[...m.attachments.values()].map((a) => a.url).join(', ')}]`
      : '';
    return `[${ts}] ${author}: ${m.content || ''}${attachments}`;
  });

  return {
    text: lines.join('\n') || 'No messages recorded in this ticket.',
    messageCount: collected.length
  };
}

export async function createSupportTicket(context, guild, user) {
  const { store, configManager } = context;

  const permCheck = checkBotPermissions(guild, [
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages
  ]);
  if (!permCheck.ok) {
    throw new Error('Bot lacks ManageChannels / ViewChannel / SendMessages permissions to open a ticket.');
  }

  const existing = await store.tickets
    .where('ownerId', '==', user.id)
    .where('status', '==', 'open')
    .limit(1)
    .get();

  if (!existing.empty) {
    return {
      alreadyOpen: true,
      channelId: existing.docs[0].get('channelId'),
      ticketId: existing.docs[0].id
    };
  }

  const { general } = await configManager.getState();
  const botId = guild.client.user.id;
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.AttachFiles
      ]
    },
    {
      id: user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles
      ]
    }
  ];

  // Filter valid cached staff roles so deleted role IDs never crash channel creation
  const validStaffRoles = (general.staffRoleIds ?? []).filter((roleId) => guild.roles.cache.has(roleId));
  for (const roleId of validStaffRoles) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles
      ]
    });
  }

  const parentCategory =
    general.ticketCategoryId && guild.channels.cache.has(general.ticketCategoryId)
      ? general.ticketCategoryId
      : undefined;

  const slug = (user.username || 'member').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'member';
  const channel = await guild.channels.create({
    name: `ticket-${slug}-${user.id.slice(-4)}`,
    type: ChannelType.GuildText,
    parent: parentCategory,
    permissionOverwrites: overwrites
  });

  const ref = store.tickets.doc();
  await ref.set({
    id: ref.id,
    ownerId: user.id,
    channelId: channel.id,
    participants: [user.id],
    status: 'open',
    transcript: null,
    messageCount: 0,
    createdAt: Field.serverTimestamp(),
    closedAt: null,
    closedBy: null,
    reopenedAt: null,
    updatedAt: Field.serverTimestamp()
  });

  const embed = new EmbedBuilder()
    .setColor(0xd4d4d4)
    .setTitle('Zenyth Support Ticket')
    .setDescription(`Welcome ${user}. Describe your request clearly and Zenyth staff will assist you.`)
    .addFields({ name: 'Ticket ID', value: `\`${ref.id}\``, inline: true })
    .setTimestamp();

  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close')
      .setLabel('Close Ticket')
      .setStyle(ButtonStyle.Danger)
  );

  await channel.send({ content: `${user}`, embeds: [embed], components: [controls] });

  await recordAuditEvent(context, {
    category: 'ticket',
    action: 'ticket_created',
    actorId: user.id,
    summary: `Support ticket \`${ref.id}\` opened by <@${user.id}> in <#${channel.id}>.`
  });

  return { alreadyOpen: false, channel, ticketId: ref.id };
}

export async function getTicketByChannel(context, channelId) {
  const snap = await context.store.tickets.where('channelId', '==', channelId).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { ref: doc.ref, id: doc.id, data: doc.data() };
}

export async function canManageTicket(context, member, ticketData) {
  if (ticketData.ownerId === member.id) return true;
  const { general } = await context.configManager.getState();
  return isStaffMember(member, general);
}

export async function closeTicket(context, { channel, actor }) {
  const ticket = await getTicketByChannel(context, channel.id);
  if (!ticket) throw new Error('This channel is not a tracked support ticket.');
  if (ticket.data.status === 'closed') throw new Error('This ticket is already closed.');

  const allowed = await canManageTicket(context, actor, ticket.data);
  if (!allowed) throw new Error('Only the ticket owner or staff can close this ticket.');

  const { text, messageCount } = await generateChannelTranscript(channel);
  await ticket.ref.update({
    status: 'closed',
    closedAt: Field.serverTimestamp(),
    closedBy: actor.id,
    transcript: text.slice(0, 90_000),
    messageCount,
    updatedAt: Field.serverTimestamp()
  });

  const participants = [...new Set([ticket.data.ownerId, ...(ticket.data.participants ?? [])])];
  for (const userId of participants) {
    await channel.permissionOverwrites.edit(userId, { ViewChannel: true, SendMessages: false }).catch(() => {});
  }

  await recordAuditEvent(context, {
    category: 'ticket',
    action: 'ticket_closed',
    actorId: actor.id,
    targetId: ticket.data.ownerId,
    summary: `Ticket \`${ticket.id}\` (<#${channel.id}>) closed by <@${actor.id}> (${messageCount} messages archived).`
  });

  return { ticketId: ticket.id, messageCount, transcriptText: text };
}

export async function reopenTicket(context, { channel, actor }) {
  const ticket = await getTicketByChannel(context, channel.id);
  if (!ticket) throw new Error('This channel is not a tracked support ticket.');
  if (ticket.data.status === 'open') throw new Error('This ticket is already open.');

  const { general } = await context.configManager.getState();
  if (!isStaffMember(actor, general)) {
    throw new Error('Only Zenyth staff can reopen a closed ticket.');
  }

  await ticket.ref.update({
    status: 'open',
    reopenedAt: Field.serverTimestamp(),
    updatedAt: Field.serverTimestamp()
  });

  const participants = [...new Set([ticket.data.ownerId, ...(ticket.data.participants ?? [])])];
  for (const userId of participants) {
    await channel.permissionOverwrites.edit(userId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    }).catch(() => {});
  }

  await recordAuditEvent(context, {
    category: 'ticket',
    action: 'ticket_reopened',
    actorId: actor.id,
    targetId: ticket.data.ownerId,
    summary: `Ticket \`${ticket.id}\` (<#${channel.id}>) reopened by <@${actor.id}>.`
  });

  return ticket;
}

export async function addTicketMember(context, { channel, actor, targetUser }) {
  const ticket = await getTicketByChannel(context, channel.id);
  if (!ticket) throw new Error('This channel is not a tracked support ticket.');

  const { general } = await context.configManager.getState();
  if (!isStaffMember(actor, general)) {
    throw new Error('Only Zenyth staff can add members to tickets.');
  }

  await channel.permissionOverwrites.edit(targetUser.id, {
    ViewChannel: true,
    SendMessages: ticket.data.status === 'open',
    ReadMessageHistory: true,
    AttachFiles: true
  });

  const nextParticipants = [...new Set([...(ticket.data.participants ?? [ticket.data.ownerId]), targetUser.id])];
  await ticket.ref.update({ participants: nextParticipants, updatedAt: Field.serverTimestamp() });

  await recordAuditEvent(context, {
    category: 'ticket',
    action: 'ticket_member_added',
    actorId: actor.id,
    targetId: targetUser.id,
    summary: `<@${targetUser.id}> added to ticket \`${ticket.id}\` (<#${channel.id}>) by <@${actor.id}>.`
  });
}

export async function removeTicketMember(context, { channel, actor, targetUser }) {
  const ticket = await getTicketByChannel(context, channel.id);
  if (!ticket) throw new Error('This channel is not a tracked support ticket.');
  if (targetUser.id === ticket.data.ownerId) {
    throw new Error('Cannot remove the ticket owner.');
  }

  const { general } = await context.configManager.getState();
  if (!isStaffMember(actor, general)) {
    throw new Error('Only Zenyth staff can remove members from tickets.');
  }

  await channel.permissionOverwrites.delete(targetUser.id).catch(() => {});
  const nextParticipants = (ticket.data.participants ?? []).filter((id) => id !== targetUser.id);
  await ticket.ref.update({ participants: nextParticipants, updatedAt: Field.serverTimestamp() });

  await recordAuditEvent(context, {
    category: 'ticket',
    action: 'ticket_member_removed',
    actorId: actor.id,
    targetId: targetUser.id,
    summary: `<@${targetUser.id}> removed from ticket \`${ticket.id}\` (<#${channel.id}>) by <@${actor.id}>.`
  });
}

export async function exportTicketTranscript(context, { channel, actor }) {
  const ticket = await getTicketByChannel(context, channel.id);
  if (!ticket) throw new Error('This channel is not a tracked support ticket.');

  const allowed = await canManageTicket(context, actor, ticket.data);
  if (!allowed) throw new Error('Only the ticket owner or staff can export this transcript.');

  const { text, messageCount } = await generateChannelTranscript(channel);
  await ticket.ref.update({
    transcript: text.slice(0, 90_000),
    messageCount,
    updatedAt: Field.serverTimestamp()
  });

  const attachment = new AttachmentBuilder(Buffer.from(text, 'utf8'), {
    name: `transcript-${ticket.id}.txt`
  });

  return { ticketId: ticket.id, messageCount, attachment };
}
