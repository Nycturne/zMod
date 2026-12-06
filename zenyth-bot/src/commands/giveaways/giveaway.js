import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { isLeaderMember, replyEphemeral } from '../../middleware/permissions.js';
import {
  cancelGiveaway,
  createGiveaway,
  finalizeGiveaway,
  rerollGiveaway
} from '../../services/giveawayService.js';

export const giveawayCommand = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Create and manage Zenyth giveaways')
    .addSubcommand((sub) =>
      sub
        .setName('start')
        .setDescription('Start a new giveaway')
        .addStringOption((opt) => opt.setName('prize').setDescription('Prize description').setRequired(true).setMaxLength(150))
        .addIntegerOption((opt) =>
          opt.setName('minutes').setDescription('Duration in minutes (1-43200)').setRequired(true).setMinValue(1).setMaxValue(43200)
        )
        .addIntegerOption((opt) =>
          opt.setName('winners').setDescription('Number of winners (1-20)').setMinValue(1).setMaxValue(20)
        )
        .addIntegerOption((opt) =>
          opt.setName('min_elo').setDescription('Optional minimum ELO requirement').setMinValue(0).setMaxValue(10000)
        )
        .addIntegerOption((opt) =>
          opt.setName('min_xp').setDescription('Optional minimum XP requirement').setMinValue(0).setMaxValue(1000000)
        )
        .addRoleOption((opt) => opt.setName('required_role').setDescription('Optional required Discord role'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('end')
        .setDescription('End an active giveaway immediately')
        .addStringOption((opt) => opt.setName('id').setDescription('Giveaway ID').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('reroll')
        .setDescription('Reroll winners for an ended giveaway')
        .addStringOption((opt) => opt.setName('id').setDescription('Giveaway ID').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List active giveaways'))
    .addSubcommand((sub) =>
      sub
        .setName('cancel')
        .setDescription('Cancel an active giveaway')
        .addStringOption((opt) => opt.setName('id').setDescription('Giveaway ID').setRequired(true))
    ),

  async execute(interaction, context) {
    const sub = interaction.options.getSubcommand(true);

    if (sub === 'list') {
      const snap = await context.store.giveaways
        .where('status', '==', 'active')
        .orderBy('endAt', 'asc')
        .limit(15)
        .get();

      if (snap.empty) {
        return replyEphemeral(interaction, 'There are no active giveaways.');
      }

      const lines = snap.docs.map((doc) => {
        const d = doc.data();
        const endSec = Math.floor((d.endAt?.toMillis?.() ?? Date.now()) / 1000);
        return `• \`${doc.id}\` — **${d.prize}** (${(d.entries ?? []).length} entries · ends <t:${endSec}:R>)`;
      });
      return replyEphemeral(interaction, lines.join('\n'));
    }

    const { general } = await context.configManager.getState();
    if (!isLeaderMember(interaction.member, general)) {
      return replyEphemeral(interaction, 'Only clan leaders or administrators can manage giveaways.');
    }

    if (sub === 'start') {
      const prize = interaction.options.getString('prize', true);
      const minutes = interaction.options.getInteger('minutes', true);
      const winnerCount = interaction.options.getInteger('winners') ?? 1;
      const minElo = interaction.options.getInteger('min_elo') ?? 0;
      const minXp = interaction.options.getInteger('min_xp') ?? 0;
      const requiredRole = interaction.options.getRole('required_role');

      const created = await createGiveaway(context, {
        prize,
        minutes,
        winnerCount,
        hostId: interaction.user.id,
        channel: interaction.channel,
        requirements: {
          minElo,
          minXp,
          requiredRoleId: requiredRole?.id ?? null
        }
      });

      return interaction.reply({
        content: `Giveaway **${prize}** started! ID: \`${created.id}\``,
        flags: MessageFlags.Ephemeral
      });
    }

    const id = interaction.options.getString('id', true).trim();

    if (sub === 'end') {
      const result = await finalizeGiveaway(context, id, interaction.user.id);
      if (!result.finalized) {
        return replyEphemeral(interaction, `Giveaway \`${id}\` is already ${result.data.status}.`);
      }
      return replyEphemeral(
        interaction,
        result.winners.length > 0
          ? `Giveaway ended. Winner(s): ${result.winners.map((w) => `<@${w}>`).join(', ')}`
          : 'Giveaway ended with no entries.'
      );
    }

    if (sub === 'reroll') {
      const result = await rerollGiveaway(context, id, interaction.user.id);
      return replyEphemeral(
        interaction,
        result.winners.length > 0
          ? `New winner(s): ${result.winners.map((w) => `<@${w}>`).join(', ')}`
          : 'No entries available to reroll.'
      );
    }

    if (sub === 'cancel') {
      await cancelGiveaway(context, id, interaction.user.id);
      return replyEphemeral(interaction, `Giveaway \`${id}\` has been cancelled.`);
    }
  }
};
