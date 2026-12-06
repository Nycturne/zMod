import { SlashCommandBuilder } from 'discord.js';
import { getMemberLeaderboardPosition } from '../../services/matchService.js';
import { buildZenythEmbed, loadSyncedMember } from './helpers.js';

export const xpCommand = {
  data: new SlashCommandBuilder()
    .setName('xp')
    .setDescription('Check a member XP, level, and activity breakdown')
    .addUserOption((opt) => opt.setName('member').setDescription('Member to inspect')),

  async execute(interaction, context) {
    const loaded = await loadSyncedMember(interaction, context);
    if (!loaded) return;

    const { user, memberData, activityData, level } = loaded;
    const xpPosition = await getMemberLeaderboardPosition(context.store, memberData, 'xp');

    const embed = buildZenythEmbed(`${user.username} · XP & Level`)
      .setThumbnail(user.displayAvatarURL({ size: 128 }))
      .addFields(
        { name: 'Total XP', value: String(memberData.xp ?? 0), inline: true },
        { name: 'Level', value: String(level), inline: true },
        { name: 'XP Rank', value: xpPosition ? `#${xpPosition}` : 'Inactive', inline: true },
        { name: 'Messages', value: String(activityData.messageCount ?? 0), inline: true },
        { name: 'Message XP', value: String(activityData.messageXp ?? 0), inline: true },
        { name: 'Match / Event XP', value: `${activityData.matchXp ?? 0} / ${activityData.eventXp ?? 0}`, inline: true }
      );

    return interaction.reply({ embeds: [embed] });
  }
};
