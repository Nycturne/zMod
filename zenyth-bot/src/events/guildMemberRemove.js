import { Events } from 'discord.js';
import { markMemberLeft, sendGoodbyeMessage } from '../services/memberSyncService.js';

export function registerGuildMemberRemoveEvent(client, context) {
  client.on(Events.GuildMemberRemove, async (member) => {
    if (member.guild.id !== context.env.guildId || member.user?.bot) return;
    try {
      await markMemberLeft(context, member);
      await sendGoodbyeMessage(context, member);
    } catch (err) {
      console.error(`[guildMemberRemove] Failed processing departure for ${member.id}:`, err);
    }
  });
}
