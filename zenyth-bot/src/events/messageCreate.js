import { Events } from 'discord.js';
import { awardMessageXp } from '../services/xpService.js';

export function registerMessageCreateEvent(client, context) {
  client.on(Events.MessageCreate, async (message) => {
    if (!message.guild || message.guildId !== context.env.guildId || message.author?.bot) {
      return;
    }

    try {
      if (typeof context.handleAutomod === 'function') {
        const blocked = await context.handleAutomod(context, message);
        if (blocked) return;
      }

      await awardMessageXp(context, message);
    } catch (err) {
      console.error('[messageCreate] Handler error:', err.message);
    }
  });
}
