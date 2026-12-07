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
      const oldRoleIds = oldMember.roles?.cache
        ? [...oldMember.roles.cache.keys()].filter((id) => id !== newMember.guild.id).sort()
        : [];
      const newRoleIds = newMember.roles?.cache
        ? [...newMember.roles.cache.keys()].filter((id) => id !== newMember.guild.id).sort()
        : [];
      const rolesChanged = oldRoleIds.join(',') !== newRoleIds.join(',');

      // Strict read-only Discord -> Firestore recording; never reverses or alters Discord roles
      const synced = await syncMember(context, newMember);

      if (rolesChanged && synced) {
        await recordAuditEvent(context, {
          category: 'sync',
          action: 'manual_discord_roles_recorded',
          targetId: newMember.id,
          summary: `Recorded manual Discord role update for <@${newMember.id}> -> Rank: **${synced.competitiveRank?.name || 'Unranked'}**, Clan roles: ${synced.clanRoles?.map((r) => r.name).join(', ') || 'None'}.`,
          details: {
            oldRoles: oldRoleIds,
            newRoles: newRoleIds,
            discordRoles: synced.discordRoles,
            clanRoles: synced.clanRoles?.map((r) => r.key),
            competitiveRank: synced.competitiveRank?.id,
            calculatedRank: synced.calculatedRank?.id,
            roleDiscrepancy: Boolean(synced.roleDiscrepancy)
          },
          postToChannel: false
        });
      }
    } catch (err) {
      console.error(`[guildMemberUpdate] Failed syncing ${newMember.id}:`, err);
    }
  });
}
