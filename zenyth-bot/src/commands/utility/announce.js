import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { checkBotPermissions, isLeaderMember, replyEphemeral } from '../../middleware/permissions.js';
import { recordAuditEvent } from '../../services/auditLogService.js';
import { buildZenythEmbed } from '../clan/helpers.js';

export const announceCommand = {
  data: new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Publish an official Zenyth announcement embed (leaders/admins only)')
    .addStringOption((opt) => opt.setName('title').setDescription('Announcement title').setRequired(true).setMaxLength(120))
    .addStringOption((opt) => opt.setName('message').setDescription('Announcement body').setRequired(true).setMaxLength(2000))
    .addChannelOption((opt) =>
      opt.setName('channel').setDescription('Target channel (defaults to current)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    )
    .addRoleOption((opt) => opt.setName('mention_role').setDescription('Optional role to ping')),

  async execute(interaction, context) {
    const { general } = await context.configManager.getState();
    if (!isLeaderMember(interaction.member, general)) {
      return replyEphemeral(interaction, 'Only clan leaders or administrators can send announcements.');
    }

    const title = interaction.options.getString('title', true);
    const message = interaction.options.getString('message', true);
    const targetChannel = interaction.options.getChannel('channel') ?? interaction.channel;
    const mentionRole = interaction.options.getRole('mention_role');

    const permCheck = checkBotPermissions(
      interaction.guild,
      [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks],
      targetChannel
    );
    if (!permCheck.ok) {
      return replyEphemeral(interaction, `I lack permissions to post announcements in ${targetChannel}.`);
    }

    const embed = buildZenythEmbed(title)
      .setDescription(message)
      .setFooter({ text: `Announced by ${interaction.user.username}` });

    const payload = { embeds: [embed] };
    if (mentionRole) {
      payload.content = mentionRole.id === interaction.guild.id ? '@everyone' : `<@&${mentionRole.id}>`;
      payload.allowedMentions = mentionRole.id === interaction.guild.id
        ? { parse: ['everyone'] }
        : { roles: [mentionRole.id] };
    }

    await targetChannel.send(payload);

    await recordAuditEvent(context, {
      category: 'system',
      action: 'announcement_sent',
      actorId: interaction.user.id,
      summary: `Announcement **${title}** published in <#${targetChannel.id}> by <@${interaction.user.id}>.`
    });

    return interaction.reply({
      content: `Announcement sent to ${targetChannel}.`,
      flags: MessageFlags.Ephemeral
    });
  }
};
