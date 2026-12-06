import { Events } from 'discord.js';
import { recordAuditEvent } from '../services/auditLogService.js';
import { syncMember } from '../services/memberSyncService.js';

/**
 * Detect Discord role, username, or avatar updates and synchronize Discord -> Firestore
 * without overwriting unrelated Discord roles or triggering two-way loops.
 */
export function registerGuildMemberUpdateEvent(client, context) {
  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    if (newMember.guild.id !== context.env.guildId || newMember.user?.bot) return;
    try {
      const oldRoles = oldMember.roles?.cache
        ? [...oldMember.roles.cache.keys()].sort().join(',')
        : '';
      const newRoles = newMember.roles?.cache
        ? [...newMember.roles.cache.keys()].sort().join(',')
        : '';
      const rolesChanged = oldRoles !== newRoles;

      const synced = await syncMember(context, newMember);

      if (rolesChanged && synced) {
        await recordAuditEvent(context, {
          category: 'sync',
          action: 'member_roles_synced',
          targetId: newMember.id,
          summary: `Synchronized Discord roles for <@${newMember.id}> -> Rank: **${synced.competitiveRank?.name || 'Unranked'}**, Clan roles: ${synced.clanRoles?.map((r) => r.name).join(', ') || 'None'}.`,
          details: {
            discordRoles: synced.discordRoles,
            clanRoles: synced.clanRoles?.map((r) => r.key),
            competitiveRank: synced.competitiveRank?.id
          },
          postToChannel: false
        });
      }
    } catch (err) {
      console.error(`[guildMemberUpdate] Failed syncing ${newMember.id}:`, err);
    }
  });
}
