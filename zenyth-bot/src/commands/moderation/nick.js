import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import {
  authorizeModerator,
  recordModerationCase,
  requireBotPerms,
  resolveAndValidateTarget
} from '../../services/moderationService.js';

export const nickCommand = {
  data: new SlashCommandBuilder()
    .setName('nick')
    .setDescription('Change or reset a member server nickname')
    .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
    .addStringOption((opt) =>
      opt.setName('nickname').setDescription('New nickname (leave blank to reset)').setMaxLength(32)
    )
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason').setMaxLength(300)),

  async execute(interaction, context) {
    if (!(await authorizeModerator(interaction, context, PermissionFlagsBits.ManageNicknames))) return;
    if (!(await requireBotPerms(interaction, [PermissionFlagsBits.ManageNicknames]))) return;

    const user = interaction.options.getUser('member', true);
    const nickname = interaction.options.getString('nickname')?.trim() || null;
    const reason = interaction.options.getString('reason') ?? 'Nickname updated by moderator';

    const target = await resolveAndValidateTarget(interaction, user, 'nick');
    if (!target) return;

    await target.setNickname(nickname, `${reason} (Moderator: ${interaction.user.username})`);

    await recordModerationCase(context, {
      type: 'nick',
      targetId: user.id,
      moderatorId: interaction.user.id,
      reason,
      metadata: { nickname },
      summary: `<@${user.id}> nickname ${nickname ? `changed to **${nickname}**` : 'reset'} by <@${interaction.user.id}>.`
    });

    return interaction.reply(
      nickname
        ? `Updated nickname for **${user.username}** to **${nickname}**.`
        : `Reset nickname for **${user.username}**.`
    );
  }
};
