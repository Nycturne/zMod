import { cookies } from 'next/headers';
import { Field, getGuildRefs } from './firebase-admin';
import { getDashboardServerEnv } from './env';
import { fetchGuildRolesMap } from './discord';
import { matchMemberRoles, resolveRoleMappingsWithMap } from './role-mappings';
import {
  generateOpaqueToken,
  getOAuthStateCookieOptions,
  getSessionCookieOptions,
  hashSessionToken
} from './session-crypto';

export {
  generateOpaqueToken,
  getOAuthStateCookieOptions,
  getSessionCookieOptions,
  hashSessionToken
};

if (typeof window !== 'undefined') {
  throw new Error('auth.js must only be imported on the server.');
}

/**
 * Derive exclusive owner authorization ONLY from ZENYTH_OWNER_DISCORD_ID.
 * Discord roles (Manager, Server Staff, etc.) NEVER grant website admin/owner privileges.
 */
export function isOwnerDiscordId(discordId, env = getDashboardServerEnv()) {
  if (!discordId || !env?.ownerDiscordId) return false;
  return discordId === env.ownerDiscordId;
}

/**
 * Ensure a verified Discord guild member has an up-to-date Firestore member record
 * so newly joined members never encounter a post-OAuth 401 login loop.
 */
export async function ensureSyncedGuildMember(guildId, discordUser, guildMemberPayload, env = null) {
  const refs = getGuildRefs(guildId);
  const [rolesMap, mappingsSnap] = await Promise.all([
    env ? fetchGuildRolesMap(env) : Promise.resolve(new Map()),
    refs.config.doc('roleMappings').get()
  ]);
  const roleMappings = resolveRoleMappingsWithMap(
    mappingsSnap.exists ? mappingsSnap.data() : null,
    rolesMap
  );

  const memberRef = refs.members.doc(discordUser.id);
  const activityRef = refs.activity.doc(discordUser.id);

  await refs.db.runTransaction(async (tx) => {
    const [memberSnap, activitySnap] = await Promise.all([
      tx.get(memberRef),
      tx.get(activityRef)
    ]);

    const existing = memberSnap.exists ? memberSnap.data() : {};
    const discordRoles = Array.isArray(guildMemberPayload?.roles)
      ? guildMemberPayload.roles
      : existing.discordRoles ?? existing.roles ?? [];

    const matched = matchMemberRoles({
      discordRoleIds: discordRoles,
      rolesMap,
      roleMappings,
      fallbackRank: {
        id: existing.clanRankId ?? 'unranked',
        name: existing.clanRankName ?? 'Unranked',
        order: existing.clanRankOrder ?? 0
      }
    });

    const avatarHash = discordUser.avatar ?? null;
    const avatarUrl = avatarHash
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${avatarHash}.png?size=128`
      : 'https://cdn.discordapp.com/embed/avatars/0.png';

    const joinedAt =
      existing.joinedAt ??
      (guildMemberPayload?.joined_at ? new Date(guildMemberPayload.joined_at) : Field.serverTimestamp());

    tx.set(
      memberRef,
      {
        discordId: discordUser.id,
        username: discordUser.username,
        globalName: discordUser.global_name ?? null,
        avatar: avatarHash,
        avatarUrl,
        discordRoles: matched.discordRoles,
        roles: matched.discordRoles,
        clanRoles: matched.clanRoles,
        competitiveRank: matched.competitiveRank,
        adminPermissions: Array.isArray(existing.adminPermissions) ? existing.adminPermissions : [],
        isMember: true,
        elo: existing.elo ?? 1000,
        xp: existing.xp ?? 0,
        points: existing.points ?? 0,
        wins: existing.wins ?? 0,
        losses: existing.losses ?? 0,
        draws: existing.draws ?? 0,
        matchesPlayed: existing.matchesPlayed ?? 0,
        clanRankId: matched.competitiveRank.id,
        clanRankName: matched.competitiveRank.name,
        clanRankOrder: matched.competitiveRank.order ?? 0,
        joinedAt,
        leftAt: null,
        roleSyncedAt: Field.serverTimestamp(),
        roleSyncStatus: {
          status: 'synced',
          error: null,
          retryCount: 0,
          lastAttemptAt: Field.serverTimestamp()
        },
        lastSyncedAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      },
      { merge: true }
    );

    if (!activitySnap.exists) {
      tx.set(activityRef, {
        discordId: discordUser.id,
        isMember: true,
        totalXp: existing.xp ?? 0,
        level: 0,
        messageCount: 0,
        messageXp: 0,
        eventXp: 0,
        matchXp: 0,
        lastMessageAt: null,
        lastActivityAt: null,
        updatedAt: Field.serverTimestamp()
      });
    } else {
      tx.set(
        activityRef,
        { discordId: discordUser.id, isMember: true, updatedAt: Field.serverTimestamp() },
        { merge: true }
      );
    }
  });
}

export async function createServerSession(guildId, discordId, ttlMs) {
  const refs = getGuildRefs(guildId);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMs);

  await refs.sessions.doc(tokenHash).set({
    sessionHash: tokenHash,
    discordId,
    guildId,
    createdAt: Field.serverTimestamp(),
    lastAccessedAt: Field.serverTimestamp(),
    expiresAt
  });

  return { rawToken, tokenHash, expiresAt };
}

export async function revokeServerSession(guildId, rawToken) {
  if (!rawToken) return;
  const refs = getGuildRefs(guildId);
  const tokenHash = hashSessionToken(rawToken);
  await refs.sessions.doc(tokenHash).delete().catch(() => {});
}

export async function writeDashboardAuditLog(guildId, { action, actorId = null, details = {} }) {
  const refs = getGuildRefs(guildId);
  const ref = refs.logs.doc();
  await ref.set({
    id: ref.id,
    category: 'auth',
    action,
    actorId,
    targetId: actorId,
    details,
    createdAt: Field.serverTimestamp()
  });
}

/**
 * Resolve the authenticated active Zenyth member from the HTTP-only session cookie.
 * Never trusts any client-supplied user ID.
 */
export async function currentUser() {
  let env;
  try {
    env = getDashboardServerEnv();
  } catch {
    return null;
  }

  const jar = await cookies();
  const rawToken = jar.get(env.sessionCookieName)?.value;
  if (!rawToken) return null;

  const refs = getGuildRefs(env.guildId);
  const sessionRef = refs.sessions.doc(hashSessionToken(rawToken));
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) return null;

  const session = sessionSnap.data();
  const expiresMs = session.expiresAt?.toMillis?.() ?? 0;
  if (expiresMs <= Date.now()) {
    await sessionRef.delete().catch(() => {});
    return null;
  }

  const memberSnap = await refs.members.doc(session.discordId).get();
  if (!memberSnap.exists || memberSnap.get('isMember') !== true) {
    return null;
  }

  const data = memberSnap.data();
  return {
    ...data,
    discordId: memberSnap.id,
    // Always computed exclusively from ZENYTH_OWNER_DISCORD_ID on the backend
    isOwner: isOwnerDiscordId(memberSnap.id, env),
    adminPermissions: Array.isArray(data.adminPermissions) ? data.adminPermissions : []
  };
}

/**
 * Require the authenticated user to match ZENYTH_OWNER_DISCORD_ID exclusively.
 */
export async function requireOwnerUser() {
  const user = await currentUser();
  if (!user) return { status: 401, user: null };
  if (!user.isOwner) return { status: 403, user };
  return { status: 200, user };
}
