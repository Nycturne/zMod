import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { replyEphemeral } from '../../middleware/permissions.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const roleCommand = {
  data: new SlashCommandBuilder()
    .setName('role')
    .setDescription('Add or remove a Discord role on a member')
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Assign a role to a member')
        .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
        .addRoleOption((opt) => opt.setName('role').setDescription('Role to assign').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300))
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a role from a member')
        .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
        .addRoleOption((opt) => opt.setName('role').setDescription('Role to remove').setRequired(true))
        .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300))
    ),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageRoles))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageRoles]))) return;

    const sub = interaction.options.getSubcommand(true);
    const user = interaction.options.getUser('member', true);
    const role = interaction.options.getRole('role', true);
    const reason = interaction.options.getString('reason') ?? `Role ${sub} by moderator`;

    if (role.managed || role.id === interaction.guild.id) {
      return replyEphemeral(interaction, 'Managed roles and @everyone cannot be modified.');
    }

    const botHighestPos = interaction.guild.members.me?.roles?.highest?.position ?? 0;
    if (role.position >= botHighestPos) {
      return replyEphemeral(interaction, 'I cannot manage a role that is equal to or higher than my highest role.');
    }

    const actorIsOwner = interaction.user.id === interaction.guild.ownerId;
    const actorHighestPos = interaction.member.roles?.highest?.position ?? 0;
    if (!actorIsOwner && role.position >= actorHighestPos) {
      return replyEphemeral(interaction, 'You cannot manage a role that is equal to or higher than your highest role.');
    }

    const target = await resolveAndValidateTarget(interaction, user, 'role');
    if (!target) return;

    if (sub === 'add') {
      await target.roles.add(role.id, `${reason} (Moderator: ${interaction.user.username})`);
    } else {
      await target.roles.remove(role.id, `${reason} (Moderator: ${interaction.user.username})`);
    }

    await recordModerationCase(context, {
      type: 'role',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      metadata: { subcommand: sub, roleId: role.id, roleName: role.name },
      summary: `<@${interaction.user.id}> ${sub === 'add' ? 'added' : 'removed'} role **${role.name}** on <@${user.id}>.`
    });

    return interaction.reply(
      `${sub === 'add' ? 'Added' : 'Removed'} role **${role.name}** ${sub === 'add' ? 'to' : 'from'} **${user.username}**.`
    );
  }
};
