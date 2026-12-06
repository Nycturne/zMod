import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { isLeaderMember, replyEphemeral } from '../../middleware/permissions.js';
import {
  cancelClanEvent,
  createClanEvent,
  endClanEvent,
  startClanEvent,
  updateEventRegistration
} from '../../services/eventService.js';

export const eventCommand = {
  data: new SlashCommandBuilder()
    .setName('event')
    .setDescription('Create and manage Zenyth clan events')
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create and announce a clan event')
        .addStringOption((opt) => opt.setName('title').setDescription('Event title').setRequired(true).setMaxLength(100))
        .addStringOption((opt) =>
          opt.setName('starts').setDescription('Start ISO date/time (e.g. 2026-12-20T18:00:00Z)').setRequired(true)
        )
        .addStringOption((opt) => opt.setName('description').setDescription('Event details').setMaxLength(1000))
        .addIntegerOption((opt) =>
          opt.setName('max_participants').setDescription('Optional participant cap').setMinValue(1).setMaxValue(500)
        )
        .addIntegerOption((opt) =>
          opt.setName('xp_reward').setDescription('Participation XP override').setMinValue(0).setMaxValue(5000)
        )
        .addChannelOption((opt) =>
          opt.setName('channel').setDescription('Announcement channel (defaults to current)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List upcoming scheduled events'))
    .addSubcommand((sub) =>
      sub
        .setName('register')
        .setDescription('Register for an event')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('unregister')
        .setDescription('Unregister from an event')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('participants')
        .setDescription('View registered participants for an event')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('start')
        .setDescription('Mark a scheduled event as live and notify participants')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('end')
        .setDescription('End an event, record attendance, and award participation XP')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('cancel')
        .setDescription('Cancel a scheduled or live event')
        .addStringOption((opt) => opt.setName('id').setDescription('Event ID').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Cancellation reason').setMaxLength(300))
    ),

  async execute(interaction, context) {
    const sub = interaction.options.getSubcommand(true);

    if (sub === 'list') {
      const snap = await context.store.events
        .where('status', '==', 'scheduled')
        .orderBy('startsAt', 'asc')
        .limit(15)
        .get();
      if (snap.empty) {
        return replyEphemeral(interaction, 'No upcoming scheduled events.');
      }
      const lines = snap.docs.map((doc) => {
        const d = doc.data();
        const ts = Math.floor((d.startsAt?.toMillis?.() ?? Date.now()) / 1000);
        const cap = d.maxParticipants ? `${(d.registrations ?? []).length}/${d.maxParticipants}` : (d.registrations ?? []).length;
        return `• \`${doc.id}\` — **${d.title}** · <t:${ts}:R> · ${cap} registered`;
      });
      return interaction.reply({ content: lines.join('\n') });
    }

    if (sub === 'register' || sub === 'unregister') {
      const id = interaction.options.getString('id', true).trim();
      const result = await updateEventRegistration(context, id, interaction.user.id, sub);
      return replyEphemeral(interaction, result.message);
    }

    if (sub === 'participants') {
      const id = interaction.options.getString('id', true).trim();
      const snap = await context.store.events.doc(id).get();
      if (!snap.exists) {
        return replyEphemeral(interaction, 'Event not found.');
      }
      const regs = snap.get('registrations') ?? [];
      return replyEphemeral(
        interaction,
        regs.length > 0
          ? `**${snap.get('title')}** (${regs.length} registered):\n${regs.map((uid) => `• <@${uid}>`).join('\n')}`
          : 'No participants registered yet.'
      );
    }

    const { general } = await context.configManager.getState();
    if (!isLeaderMember(interaction.member, general)) {
      return replyEphemeral(interaction, 'Only clan leaders or administrators can manage events.');
    }

    if (sub === 'create') {
      const title = interaction.options.getString('title', true);
      const startsAtDate = new Date(interaction.options.getString('starts', true));
      const description = interaction.options.getString('description') ?? '';
      const maxParticipants = interaction.options.getInteger('max_participants');
      const xpReward = interaction.options.getInteger('xp_reward');
      const targetChannel = interaction.options.getChannel('channel') ?? interaction.channel;

      const created = await createClanEvent(context, {
        title,
        description,
        startsAtDate,
        maxParticipants,
        xpReward,
        hostId: interaction.user.id,
        channel: targetChannel
      });

      return interaction.reply({
        content: `Event **${created.title}** created in ${targetChannel}. ID: \`${created.id}\``,
        flags: MessageFlags.Ephemeral
      });
    }

    const id = interaction.options.getString('id', true).trim();

    if (sub === 'start') {
      await startClanEvent(context, id, interaction.user.id);
      return replyEphemeral(interaction, `Event \`${id}\` is now live.`);
    }

    if (sub === 'end') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await endClanEvent(context, id, interaction.user.id, interaction.guild);
      return interaction.editReply(
        `Event ended. Awarded **${res.xpReward} XP** to **${res.awardedCount}** participant(s).`
      );
    }

    if (sub === 'cancel') {
      const reason = interaction.options.getString('reason') ?? 'Cancelled by organizer';
      await cancelClanEvent(context, id, interaction.user.id, reason);
      return replyEphemeral(interaction, `Event \`${id}\` has been cancelled.`);
    }
  }
};
