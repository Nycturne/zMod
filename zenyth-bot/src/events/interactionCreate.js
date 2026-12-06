import { Events } from 'discord.js';
import { replyEphemeral } from '../middleware/permissions.js';

export function registerInteractionCreateEvent(client, context) {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.guildId && interaction.guildId !== context.env.guildId) {
      return replyEphemeral(interaction, 'This bot is configured for a different Discord server.');
    }

    try {
      if (interaction.isChatInputCommand()) {
        const state = await context.configManager.getState();
        const features = state.features ?? {};
        const disabled = Array.isArray(features.disabledCommands) ? features.disabledCommands : [];
        if (disabled.includes(interaction.commandName)) {
          return replyEphemeral(interaction, `Command \`/${interaction.commandName}\` is currently disabled by the owner.`);
        }
        if (interaction.commandName === 'giveaway' && features.giveawaysEnabled === false) {
          return replyEphemeral(interaction, 'Giveaways are currently disabled by the owner.');
        }
        if (interaction.commandName === 'event' && features.eventsEnabled === false) {
          return replyEphemeral(interaction, 'Events are currently disabled by the owner.');
        }
        if (interaction.commandName === 'ticket' && features.ticketsEnabled === false) {
          return replyEphemeral(interaction, 'Tickets are currently disabled by the owner.');
        }
        if (interaction.commandName === 'poll' && features.pollsEnabled === false) {
          return replyEphemeral(interaction, 'Polls are currently disabled by the owner.');
        }
        if (interaction.commandName === 'suggest' && features.suggestionsEnabled === false) {
          return replyEphemeral(interaction, 'Suggestions are currently disabled by the owner.');
        }

        const command = context.commands.get(interaction.commandName);
        if (!command) {
          return replyEphemeral(interaction, `Unknown command: /${interaction.commandName}`);
        }
        await command.execute(interaction, context);
        return;
      }

      if (typeof context.handleComponent === 'function') {
        await context.handleComponent(interaction, context);
      }
    } catch (err) {
      console.error('[interactionCreate] Handler error:', err);
      const safeMessage = err?.message ? err.message.slice(0, 300) : 'Unexpected error.';
      await replyEphemeral(interaction, `Action failed: ${safeMessage}`).catch(() => {});
    }
  });
}
