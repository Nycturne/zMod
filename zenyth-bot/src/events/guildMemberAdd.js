import { Events } from 'discord.js';
import {
  assignAutoMemberRole,
  sendWelcomeMessage,
  syncMember,
  syncMemberRankRole
} from '../services/memberSyncService.js';

export function registerGuildMemberAddEvent(client, context) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (member.guild.id !== context.env.guildId || member.user?.bot) return;
    try {
      await assignAutoMemberRole(context, member);
      const refreshed = await member.guild.members.fetch(member.id).catch(() => member);
      const synced = await syncMember(context, refreshed);
      if (synced?.competitiveRank?.source !== 'discord_role') {
        await syncMemberRankRole(context, member.guild, member.id, {
          discordMember: refreshed,
          memberData: synced
        });
      }
      await sendWelcomeMessage(context, refreshed);
    } catch (err) {
      console.error(`[guildMemberAdd] Failed syncing ${member.id}:`, err);
    }
  });
}
