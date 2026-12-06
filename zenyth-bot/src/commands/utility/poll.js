import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createPoll } from '../../services/communityService.js';

export const pollCommand = {
  data: new SlashCommandBuilder()
    .setName('poll')
    .setDescription('Create an interactive persistent server poll')
    .addStringOption((opt) => opt.setName('question').setDescription('Poll question').setRequired(true).setMaxLength(200))
    .addStringOption((opt) => opt.setName('option1').setDescription('Option 1').setRequired(true).setMaxLength(80))
    .addStringOption((opt) => opt.setName('option2').setDescription('Option 2').setRequired(true).setMaxLength(80))
    .addStringOption((opt) => opt.setName('option3').setDescription('Option 3').setMaxLength(80))
    .addStringOption((opt) => opt.setName('option4').setDescription('Option 4').setMaxLength(80))
    .addStringOption((opt) => opt.setName('option5').setDescription('Option 5').setMaxLength(80))
    .addIntegerOption((opt) =>
      opt.setName('minutes').setDescription('Optional duration in minutes (1-10080)').setMinValue(1).setMaxValue(10080)
    ),

  async execute(interaction, context) {
    const question = interaction.options.getString('question', true);
    const options = [
      interaction.options.getString('option1', true),
      interaction.options.getString('option2', true),
      interaction.options.getString('option3'),
      interaction.options.getString('option4'),
      interaction.options.getString('option5')
    ].filter(Boolean);
    const minutes = interaction.options.getInteger('minutes');

    const poll = await createPoll(context, {
      question,
      optionLabels: options,
      durationMinutes: minutes,
      creatorId: interaction.user.id,
      channel: interaction.channel
    });

    return interaction.reply({
      content: `Poll created (ID: \`${poll.id}\`).`,
      flags: MessageFlags.Ephemeral
    });
  }
};
