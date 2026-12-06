import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder
} from 'discord.js';
import { isAdminMember, replyEphemeral } from '../../middleware/permissions.js';
import {
  addTicketMember,
  closeTicket,
  exportTicketTranscript,
  removeTicketMember,
  reopenTicket
} from '../../services/ticketService.js';

export const ticketCommand = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Manage support tickets')
    .addSubcommand((sub) => sub.setName('setup').setDescription('Post the Zenyth ticket creation panel'))
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a member to the current ticket')
        .addUserOption((opt) => opt.setName('member').setDescription('Member to add').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a member from the current ticket')
        .addUserOption((opt) => opt.setName('member').setDescription('Member to remove').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('close').setDescription('Close the current ticket and archive transcript'))
    .addSubcommand((sub) => sub.setName('reopen').setDescription('Reopen the current closed ticket'))
    .addSubcommand((sub) => sub.setName('transcript').setDescription('Generate and download ticket transcript')),

  async execute(interaction, context) {
    const sub = interaction.options.getSubcommand(true);

    if (sub === 'setup') {
      const { general } = await context.configManager.getState();
      if (!isAdminMember(interaction.member, general)) {
        return replyEphemeral(interaction, 'Only administrators can post the ticket setup panel.');
      }

      const embed = new EmbedBuilder()
        .setColor(0xd4d4d4)
        .setTitle('ZENYTH · Support Tickets')
        .setDescription('Press **Create Ticket** below to open a private support channel with Zenyth staff.')
        .setTimestamp();

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket:create')
          .setLabel('Create Ticket')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.channel.send({ embeds: [embed], components: [row] });
      return interaction.reply({ content: 'Ticket panel posted.', flags: MessageFlags.Ephemeral });
    }

    if (sub === 'add') {
      const user = interaction.options.getUser('member', true);
      await addTicketMember(context, {
        channel: interaction.channel,
        actor: interaction.member,
        targetUser: user
      });
      return interaction.reply(`Added ${user} to this ticket.`);
    }

    if (sub === 'remove') {
      const user = interaction.options.getUser('member', true);
      await removeTicketMember(context, {
        channel: interaction.channel,
        actor: interaction.member,
        targetUser: user
      });
      return interaction.reply(`Removed ${user} from this ticket.`);
    }

    if (sub === 'close') {
      await interaction.deferReply();
      const res = await closeTicket(context, {
        channel: interaction.channel,
        actor: interaction.member
      });
      return interaction.editReply(
        `Ticket \`${res.ticketId}\` closed by ${interaction.user}. Archived **${res.messageCount}** message(s). Use \`/ticket transcript\` to export.`
      );
    }

    if (sub === 'reopen') {
      const ticket = await reopenTicket(context, {
        channel: interaction.channel,
        actor: interaction.member
      });
      return interaction.reply(`Ticket \`${ticket.id}\` reopened by ${interaction.user}.`);
    }

    if (sub === 'transcript') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await exportTicketTranscript(context, {
        channel: interaction.channel,
        actor: interaction.member
      });
      return interaction.editReply({
        content: `Transcript exported for ticket \`${res.ticketId}\` (${res.messageCount} message(s)).`,
        files: [res.attachment]
      });
    }
  }
};
