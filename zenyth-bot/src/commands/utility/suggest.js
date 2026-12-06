import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createSuggestion } from '../../services/communityService.js';

export const suggestCommand = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Submit a suggestion for Zenyth')
    .addStringOption((opt) =>
      opt.setName('suggestion').setDescription('Your suggestion').setRequired(true).setMaxLength(1000)
    ),

  async execute(interaction, context) {
    const content = interaction.options.getString('suggestion', true);
    const created = await createSuggestion(context, {
      content,
      author: interaction.user,
      fallbackChannel: interaction.channel
    });

    return interaction.reply({
      content: `Suggestion submitted in ${created.targetChannel} (ID: \`${created.id}\`).`,
      flags: MessageFlags.Ephemeral
    });
  }
};
