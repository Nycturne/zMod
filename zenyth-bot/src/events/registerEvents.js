import { registerReadyEvent } from './ready.js';
import { registerGuildMemberAddEvent } from './guildMemberAdd.js';
import { registerGuildMemberUpdateEvent } from './guildMemberUpdate.js';
import { registerGuildMemberRemoveEvent } from './guildMemberRemove.js';
import { registerMessageCreateEvent } from './messageCreate.js';
import { registerInteractionCreateEvent } from './interactionCreate.js';

/**
 * Attach all modular Discord event handlers to the client.
 */
export function registerAllEvents(client, context) {
  registerReadyEvent(client, context);
  registerGuildMemberAddEvent(client, context);
  registerGuildMemberUpdateEvent(client, context);
  registerGuildMemberRemoveEvent(client, context);
  registerMessageCreateEvent(client, context);
  registerInteractionCreateEvent(client, context);
}
