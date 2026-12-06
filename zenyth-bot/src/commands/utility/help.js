import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { buildZenythEmbed } from '../clan/helpers.js';

export const helpCommand = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('List all available Zenyth slash commands'),

  async execute(interaction, context) {
    const names = [...context.commands.keys()].sort();
    const groups = {
      Clan: names.filter((n) =>
        ['rank', 'profile', 'leaderboard', 'stats', 'elo', 'xp', 'match-result', 'match-history', 'compare', 'rank-list', 'clan-info', 'roster', 'top-wins'].includes(n)
      ),
      Moderation: names.filter((n) =>
        ['ban', 'unban', 'kick', 'timeout', 'untimeout', 'warn', 'warnings', 'clear', 'purge', 'slowmode', 'lock', 'unlock', 'nick', 'role', 'modstats'].includes(n)
      ),
      Community: names.filter((n) => ['giveaway', 'event', 'ticket'].includes(n)),
      Utility: names.filter((n) =>
        ['help', 'ping', 'botinfo', 'serverinfo', 'userinfo', 'avatar', 'roleinfo', 'channelinfo', 'poll', 'suggest', 'announce'].includes(n)
      )
    };

    const embed = buildZenythEmbed('ZENYTH · Command Directory')
      .setDescription(`Total registered commands: **${names.length}**`);

    for (const [label, cmds] of Object.entries(groups)) {
      if (cmds.length > 0) {
        embed.addFields({ name: label, value: cmds.map((c) => `\`/${c}\``).join(' · ') });
      }
    }

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
