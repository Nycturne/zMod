import { SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed } from './helpers.js';

export const rosterCommand = {
  data: new SlashCommandBuilder()
    .setName('roster')
    .setDescription('Display the active synced Zenyth clan roster')
    .addIntegerOption((opt) =>
      opt.setName('page').setDescription('Page number').setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction, context) {
    const page = interaction.options.getInteger('page') ?? 1;
    const pageSize = 15;
    const offset = (page - 1) * pageSize;

    const [countSnap, snap] = await Promise.all([
      context.store.members.where('isMember', '==', true).count().get(),
      context.store.members
        .where('isMember', '==', true)
        .orderBy('username', 'asc')
        .offset(offset)
        .limit(pageSize)
        .get()
    ]);

    const total = countSnap.data().count;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const lines = snap.docs.map((doc) => {
      const d = doc.data();
      return `• <@${doc.id}> — **${d.clanRankName || 'Unranked'}** · ${d.elo ?? 1000} ELO · ${d.xp ?? 0} XP`;
    });

    const embed = buildZenythEmbed(`Zenyth Roster (Page ${page}/${totalPages})`)
      .setDescription(lines.join('\n') || 'No active synced members on this page.')
      .setFooter({ text: `Total active synced members: ${total}` });

    return interaction.reply({ embeds: [embed] });
  }
};
