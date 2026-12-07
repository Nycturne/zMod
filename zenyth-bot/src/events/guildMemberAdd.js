import { Events } from 'discord.js';
import {
  sendWelcomeMessage,
  syncMember
} from '../services/memberSyncService.js';

export function registerGuildMemberAddEvent(client, context) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (member.guild.id !== context.env.guildId || member.user?.bot) return;
    try {
      // Read-only member record sync (never mutates Discord roles on join)
      await syncMember(context, member);
      await sendWelcomeMessage(context, member);
    } catch (err) {
      console.error(`[guildMemberAdd] Failed syncing ${member.id}:`, err);
    }
  });
}
