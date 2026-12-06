import { Client, GatewayIntentBits, Partials } from 'discord.js';

/**
 * Construct the Zenyth Discord.js Client with least-privilege gateway intents.
 */
export function createDiscordClient(options = {}) {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages
  ];

  if (options.enableMessageContentIntent) {
    intents.push(GatewayIntentBits.MessageContent);
  }

  return new Client({
    intents,
    partials: [Partials.Channel, Partials.Message, Partials.GuildMember]
  });
}
