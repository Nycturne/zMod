import { Timestamp } from 'firebase-admin/firestore';
import { Field, getGuildRefs } from './firebase-admin';
import {
  fetchAllGuildMembersRest,
  fetchGuildChannels,
  fetchGuildRolesMap,
  sendDiscordChannelEmbed,
  setTicketParticipantSendPerm,
  updateGuildMemberDiscordFields
} from './discord';
import { matchMemberRoles, resolveRoleMappingsWithMap } from './role-mappings';
import { sanitizeMemberRecord } from './clan-data';
import { serializeTimestamp } from './formatters';

if (typeof window !== 'undefined') {
  throw new Error('owner-records.js must only be imported on the server.');
}

export const DEFAULT_CONFIG_SECTIONS = Object.freeze({
  general: {
    adminRoleIds: [],
    leaderRoleIds: [],
    staffRoleIds: [],
    autoMemberRoleId: null,
    welcomeChannelId: null,
    goodbyeChannelId: null,
    welcomeMessageTemplate: null,
    goodbyeMessageTemplate: null,
    logChannelId: null,
    ticketCategoryId: null,
    eventChannelId: null,
    suggestionChannelId: null
  },
  xp: {
    messageXpAmount: 5,
    messageCooldownSeconds: 60,
    matchWinXp: 50,
    matchLossXp: 20,
    matchDrawXp: 30,
    eventParticipationXp: 100,
    defaultWinPoints: 10,
    defaultDrawPoints: 5,
    eloKFactor: 32,
    startingElo: 1000,
    minElo: 100,
    levelXpBase: 100
  },
  automod: {
    enabled: true,
    rateWindowMs: 10000,
    rateMaxMessages: 7,
    repeatThreshold: 3,
    maxMentions: 6,
    blockedWords: [],
    blockInvites: false,
    deleteViolations: true,
    timeoutMs: 120000,
    exemptRoleIds: [],
    exemptChannelIds: []
  },
  features: {
    disabledCommands: [],
    xpEnabled: true,
    giveawaysEnabled: true,
    eventsEnabled: true,
    ticketsEnabled: true,
    pollsEnabled: true,
    suggestionsEnabled: true
  },
  website: {
    brandTitle: 'ZENYTH',
    tagline: 'Clan Competitive Platform',
    heroDescription: 'Verified clan identity, dual-threshold competitive rankings, live match records, and Discord-authenticated member access.',
    loginDescription: 'Sign in with Discord. Membership in the official Zenyth server is verified server-side before any session is issued.',
    announcementBanner: '',
    defaultLeaderboardSort: 'elo',
    showLeaderboard: true,
    showRoster: true,
    showMatches: true
  }
});

function assertOwner(actorDiscordId, env) {
  if (!env?.ownerDiscordId || actorDiscordId !== env.ownerDiscordId) {
    throw new Error('Forbidden: only ZENYTH_OWNER_DISCORD_ID may perform owner operations.');
  }
}

function serializeDoc(doc) {
  const data = doc.data();
  const out = { id: doc.id, ...data };
  for (const field of [
    'createdAt',
    'updatedAt',
    'endedAt',
    'endAt',
    'startsAt',
    'startedAt',
    'completedAt',
    'closedAt',
    'reopenedAt',
    'endsAt',
    'voidedAt',
    'joinedAt',
    'roleSyncedAt'
  ]) {
    if (out[field]) {
      out[field] = serializeTimestamp(out[field]);
    }
  }
  return out;
}

function pickHighestQualifiedTier(tiers, elo, xp) {
  const sorted = [...tiers].sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  return sorted.find((t) => elo >= t.minElo && xp >= t.minXp) ?? sorted[sorted.length - 1] ?? null;
}

export async function getOwnerFullOverview(env) {
  const refs = getGuildRefs(env.guildId);
  const db = refs.db;
  const root = refs.root;

  const [
    guildSnap,
    guildChannels,
    tiersSnap,
    generalSnap,
    xpSnap,
    automodSnap,
    featuresSnap,
    websiteSnap,
    matchesSnap,
    giveawaysSnap,
    eventsSnap,
    ticketsSnap,
    modSnap,
    suggestionsSnap,
    pollsSnap,
    logsSnap
  ] = await Promise.all([
    refs.guildRef.get(),
    fetchGuildChannels(env),
    refs.rankTiers.orderBy('order', 'asc').get(),
    refs.config.doc('general').get(),
    refs.config.doc('xp').get(),
    refs.config.doc('automod').get(),
    refs.config.doc('features').get(),
    refs.config.doc('website').get(),
    refs.matches.orderBy('createdAt', 'desc').limit(50).get(),
    db.collection(`${root}/giveaways`).orderBy('createdAt', 'desc').limit(30).get(),
    db.collection(`${root}/events`).orderBy('startsAt', 'desc').limit(30).get(),
    db.collection(`${root}/tickets`).orderBy('createdAt', 'desc').limit(40).get(),
    db.collection(`${root}/moderation`).orderBy('createdAt', 'desc').limit(50).get(),
    db.collection(`${root}/suggestions`).orderBy('createdAt', 'desc').limit(30).get(),
    db.collection(`${root}/polls`).orderBy('createdAt', 'desc').limit(30).get(),
    refs.logs.orderBy('createdAt', 'desc').limit(60).get()
  ]);

  return {
    guild: guildSnap.exists ? { id: guildSnap.id, ...guildSnap.data() } : { id: env.guildId, name: 'Zenyth' },
    guildChannels,
    rankTiers: tiersSnap.docs.map(serializeDoc),
    configs: {
      general: { ...DEFAULT_CONFIG_SECTIONS.general, ...(generalSnap.exists ? generalSnap.data() : {}) },
      xp: { ...DEFAULT_CONFIG_SECTIONS.xp, ...(xpSnap.exists ? xpSnap.data() : {}) },
      automod: { ...DEFAULT_CONFIG_SECTIONS.automod, ...(automodSnap.exists ? automodSnap.data() : {}) },
      features: { ...DEFAULT_CONFIG_SECTIONS.features, ...(featuresSnap.exists ? featuresSnap.data() : {}) },
      website: { ...DEFAULT_CONFIG_SECTIONS.website, ...(websiteSnap.exists ? websiteSnap.data() : {}) }
    },
    matches: matchesSnap.docs.map(serializeDoc),
    giveaways: giveawaysSnap.docs.map(serializeDoc),
    events: eventsSnap.docs.map(serializeDoc),
    tickets: ticketsSnap.docs.map(serializeDoc),
    moderation: modSnap.docs.map(serializeDoc),
    suggestions: suggestionsSnap.docs.map(serializeDoc),
    polls: pollsSnap.docs.map(serializeDoc),
    logs: logsSnap.docs.map(serializeDoc)
  };
}

export async function updateMemberProfileAndStatsAsOwner(env, {
  actorDiscordId,
  targetDiscordId,
  patch
}) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);
  const memberRef = refs.members.doc(targetDiscordId);
  const activityRef = refs.activity.doc(targetDiscordId);

  let discordSyncWarning = null;
  if (Object.hasOwn(patch, 'discordNick')) {
    const nickVal = patch.discordNick === null || patch.discordNick === '' ? null : String(patch.discordNick).slice(0, 32);
    const nickRes = await updateGuildMemberDiscordFields(
      env,
      targetDiscordId,
      { nick: nickVal },
      `Owner nickname update by ${actorDiscordId}`
    );
    if (!nickRes.ok) {
      throw new Error(`Discord nickname sync failed: ${nickRes.error}`);
    }
  }

  const [tiersSnap, xpSnap, rolesMap] = await Promise.all([
    refs.rankTiers.orderBy('order', 'asc').get(),
    refs.config.doc('xp').get(),
    fetchGuildRolesMap(env)
  ]);

  const tiers = tiersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const levelBase = Number(xpSnap.exists ? xpSnap.data().levelXpBase : 100) || 100;

  const { previousSnapshot } = await refs.db.runTransaction(async (tx) => {
    const [mSnap, aSnap] = await Promise.all([tx.get(memberRef), tx.get(activityRef)]);
    if (!mSnap.exists) {
      throw new Error('Target member record does not exist.');
    }
    const prev = mSnap.data();

    const intField = (val, fallback, min = 0) => {
      if (val === undefined) return fallback;
      const n = Number(val);
      if (!Number.isFinite(n) || n < min) {
        throw new Error(`Invalid numeric statistic value: ${val}`);
      }
      return Math.round(n);
    };

    const nextElo = intField(patch.elo, Number(prev.elo) || 1000, 0);
    const nextXp = intField(patch.xp, Number(prev.xp) || 0, 0);
    const nextPoints = intField(patch.points, Number(prev.points) || 0, 0);
    const nextWins = intField(patch.wins, Number(prev.wins) || 0, 0);
    const nextLosses = intField(patch.losses, Number(prev.losses) || 0, 0);
    const nextDraws = intField(patch.draws, Number(prev.draws) || 0, 0);
    const nextMatchesPlayed = nextWins + nextLosses + nextDraws;

    const nextGlobalName = patch.globalName !== undefined
      ? (patch.globalName ? String(patch.globalName).slice(0, 64) : null)
      : (prev.globalName ?? null);

    const nextIsMember = patch.isMember !== undefined ? Boolean(patch.isMember) : (prev.isMember !== false);
    const nextAdminPerms = Array.isArray(patch.adminPermissions)
      ? patch.adminPermissions.map((p) => String(p).trim()).filter(Boolean).slice(0, 30)
      : (Array.isArray(prev.adminPermissions) ? prev.adminPermissions : []);

    let nextRankUpdate = {};
    if (tiers.length > 0) {
      const qualified = pickHighestQualifiedTier(tiers, nextElo, nextXp);
      if (qualified) {
        const manualAssigned =
          prev.competitiveRank?.source === 'discord_role' ||
          prev.competitiveRank?.source === 'owner_dashboard';
        if (manualAssigned && prev.competitiveRank?.id) {
          nextRankUpdate = {
            calculatedRank: { id: qualified.id, name: qualified.name, order: qualified.order ?? 0 },
            roleDiscrepancy: prev.competitiveRank.id !== qualified.id
          };
        } else {
          nextRankUpdate = {
            calculatedRank: { id: qualified.id, name: qualified.name, order: qualified.order ?? 0 },
            roleDiscrepancy: false,
            clanRankId: qualified.id,
            clanRankName: qualified.name,
            clanRankOrder: qualified.order ?? 0,
            competitiveRank: {
              id: qualified.id,
              name: qualified.name,
              order: qualified.order ?? 0,
              roleId: qualified.roleId ?? null,
              source: 'elo_xp'
            }
          };
        }
      }
    }

    const snapshot = {
      globalName: prev.globalName ?? null,
      isMember: prev.isMember !== false,
      adminPermissions: Array.isArray(prev.adminPermissions) ? prev.adminPermissions : [],
      elo: Number(prev.elo) || 1000,
      xp: Number(prev.xp) || 0,
      points: Number(prev.points) || 0,
      wins: Number(prev.wins) || 0,
      losses: Number(prev.losses) || 0,
      draws: Number(prev.draws) || 0,
      matchesPlayed: Number(prev.matchesPlayed) || 0,
      clanRankId: prev.clanRankId ?? 'unranked',
      clanRankName: prev.clanRankName ?? 'Unranked',
      clanRankOrder: prev.clanRankOrder ?? 0
    };

    tx.update(memberRef, {
      globalName: nextGlobalName,
      isMember: nextIsMember,
      adminPermissions: nextAdminPerms,
      elo: nextElo,
      xp: nextXp,
      points: nextPoints,
      wins: nextWins,
      losses: nextLosses,
      draws: nextDraws,
      matchesPlayed: nextMatchesPlayed,
      ...nextRankUpdate,
      updatedAt: Field.serverTimestamp()
    });

    const nextLevel = Math.floor(Math.sqrt(Math.max(0, nextXp) / levelBase));
    if (aSnap.exists) {
      tx.update(activityRef, {
        isMember: nextIsMember,
        totalXp: nextXp,
        level: nextLevel,
        updatedAt: Field.serverTimestamp()
      });
    }

    return { previousSnapshot: snapshot };
  });

  const logRef = refs.logs.doc();
  await logRef.set({
    id: logRef.id,
    category: 'owner',
    action: 'owner_member_updated',
    actorId: actorDiscordId,
    targetId: targetDiscordId,
    details: { patch, previousSnapshot },
    createdAt: Field.serverTimestamp()
  });

  const updated = await memberRef.get();
  return {
    ok: true,
    logId: logRef.id,
    warning: discordSyncWarning,
    member: {
      ...sanitizeMemberRecord(targetDiscordId, updated.data(), rolesMap),
      isOwner: targetDiscordId === env.ownerDiscordId,
      adminPermissions: updated.get('adminPermissions') ?? []
    }
  };
}

export async function rollbackMemberFromLogAsOwner(env, { actorDiscordId, targetDiscordId, logId }) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);
  const logSnap = await refs.logs.doc(logId).get();
  if (!logSnap.exists) {
    throw new Error('Audit log snapshot not found.');
  }
  const snapData = logSnap.data();
  const prev = snapData.details?.previousSnapshot;
  if (!prev || snapData.targetId !== targetDiscordId) {
    throw new Error('Selected audit log does not contain a rollback snapshot for this member.');
  }
  return updateMemberProfileAndStatsAsOwner(env, {
    actorDiscordId,
    targetDiscordId,
    patch: prev
  });
}

export async function upsertRankTierAsOwner(env, { actorDiscordId, tier }) {
  assertOwner(actorDiscordId, env);
  if (!tier || typeof tier !== 'object') throw new Error('Invalid rank tier payload.');
  const id = String(tier.id ?? '').trim();
  if (!/^[a-z0-9_-]{1,40}$/.test(id)) throw new Error('Tier ID must match /^[a-z0-9_-]{1,40}$/.');
  const name = String(tier.name ?? '').trim();
  if (!name || name.length > 64) throw new Error('Tier name is required (max 64 chars).');
  const order = Number(tier.order);
  const minElo = Number(tier.minElo);
  const minXp = Number(tier.minXp);
  if (!Number.isInteger(order) || order < 0 || !Number.isFinite(minElo) || minElo < 0 || !Number.isFinite(minXp) || minXp < 0) {
    throw new Error('Order, minElo, and minXp must be valid non-negative numbers.');
  }
  const roleId = tier.roleId ? String(tier.roleId).trim() : null;
  if (roleId && !/^\d{17,20}$/.test(roleId)) {
    throw new Error('Role ID must be empty or a valid Discord snowflake.');
  }

  const refs = getGuildRefs(env.guildId);
  const clean = {
    id,
    name,
    order,
    minElo,
    minXp,
    roleId,
    isDefault: Boolean(tier.isDefault),
    updatedAt: Field.serverTimestamp()
  };
  await refs.rankTiers.doc(id).set(clean, { merge: true });
  await refs.logs.doc().set({
    category: 'config',
    action: 'owner_rank_tier_saved',
    actorId: actorDiscordId,
    targetId: id,
    details: { name, order, minElo, minXp, roleId },
    createdAt: Field.serverTimestamp()
  });
  const saved = await refs.rankTiers.doc(id).get();
  return serializeDoc(saved);
}

export async function deleteRankTierAsOwner(env, { actorDiscordId, tierId }) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);
  const all = await refs.rankTiers.get();
  if (all.size <= 1) {
    throw new Error('Cannot delete the last remaining rank tier.');
  }
  await refs.rankTiers.doc(tierId).delete();
  await refs.logs.doc().set({
    category: 'config',
    action: 'owner_rank_tier_deleted',
    actorId: actorDiscordId,
    targetId: tierId,
    details: {},
    createdAt: Field.serverTimestamp()
  });
  return { deleted: tierId };
}

export async function updateOrVoidMatchAsOwner(env, { actorDiscordId, matchId, action, note }) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);
  const matchRef = refs.matches.doc(matchId);

  if (action === 'update_note') {
    await matchRef.update({ note: String(note ?? '').slice(0, 200), updatedAt: Field.serverTimestamp() });
    await refs.logs.doc().set({
      category: 'match',
      action: 'owner_match_note_updated',
      actorId: actorDiscordId,
      targetId: matchId,
      details: { note },
      createdAt: Field.serverTimestamp()
    });
    return serializeDoc(await matchRef.get());
  }

  if (action === 'void_rollback') {
    await refs.db.runTransaction(async (tx) => {
      const mSnap = await tx.get(matchRef);
      if (!mSnap.exists) throw new Error('Match not found.');
      const m = mSnap.data();
      if (m.status === 'voided') {
        throw new Error('Match has already been voided and rolled back.');
      }

      const p1Ref = refs.members.doc(m.player1Id);
      const p2Ref = refs.members.doc(m.player2Id);
      const a1Ref = refs.activity.doc(m.player1Id);
      const a2Ref = refs.activity.doc(m.player2Id);

      const [p1Snap, p2Snap, a1Snap, a2Snap] = await Promise.all([
        tx.get(p1Ref),
        tx.get(p2Ref),
        tx.get(a1Ref),
        tx.get(a2Ref)
      ]);

      const revertPlayer = (snap, ref, actSnap, actRef, playerId) => {
        if (!snap.exists) return;
        const d = snap.data();
        const eloDelta = Number(m.eloChanges?.[playerId] ?? 0);
        const pts = Number(m.pointsAwarded?.[playerId] ?? 0);
        const xpGain = Number(m.xpAwarded?.[playerId] ?? 0);
        const isDraw = m.outcome === 'draw';
        const isWinner = !isDraw && m.winnerId === playerId;
        const isLoser = !isDraw && m.winnerId !== playerId;

        const nextElo = Math.max(100, (Number(d.elo) || 1000) - eloDelta);
        const nextXp = Math.max(0, (Number(d.xp) || 0) - xpGain);
        const nextPoints = Math.max(0, (Number(d.points) || 0) - pts);

        tx.update(ref, {
          elo: nextElo,
          xp: nextXp,
          points: nextPoints,
          wins: Math.max(0, (Number(d.wins) || 0) - (isWinner ? 1 : 0)),
          losses: Math.max(0, (Number(d.losses) || 0) - (isLoser ? 1 : 0)),
          draws: Math.max(0, (Number(d.draws) || 0) - (isDraw ? 1 : 0)),
          matchesPlayed: Math.max(0, (Number(d.matchesPlayed) || 0) - 1),
          updatedAt: Field.serverTimestamp()
        });

        if (actSnap.exists) {
          const ad = actSnap.data();
          tx.update(actRef, {
            totalXp: nextXp,
            matchXp: Math.max(0, (Number(ad.matchXp) || 0) - xpGain),
            updatedAt: Field.serverTimestamp()
          });
        }
      };

      revertPlayer(p1Snap, p1Ref, a1Snap, a1Ref, m.player1Id);
      revertPlayer(p2Snap, p2Ref, a2Snap, a2Ref, m.player2Id);

      tx.update(matchRef, {
        status: 'voided',
        voidedBy: actorDiscordId,
        voidedAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      });
    });

    await refs.logs.doc().set({
      category: 'match',
      action: 'owner_match_voided',
      actorId: actorDiscordId,
      targetId: matchId,
      details: {},
      createdAt: Field.serverTimestamp()
    });
    return serializeDoc(await matchRef.get());
  }

  throw new Error('Unsupported match action.');
}

export async function updateCollectionDocAsOwner(env, { actorDiscordId, collection, docId, patch }) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);
  const colRef = refs.db.collection(`${refs.root}/${collection}`);
  const docRef = colRef.doc(docId);
  const snap = await docRef.get();
  if (!snap.exists) throw new Error(`${collection}/${docId} not found.`);
  const existing = snap.data();

  if (collection === 'giveaways') {
    const update = { updatedAt: Field.serverTimestamp() };
    if (patch.prize !== undefined) update.prize = String(patch.prize).trim().slice(0, 150);
    if (patch.winnerCount !== undefined) update.winnerCount = Math.max(1, Math.min(20, Number(patch.winnerCount) || 1));
    if (patch.endAt) update.endAt = Timestamp.fromDate(new Date(patch.endAt));
    if (patch.status && ['active', 'ended', 'cancelled'].includes(patch.status)) update.status = patch.status;
    if (patch.removeEntryId) {
      update.entries = (existing.entries ?? []).filter((id) => id !== patch.removeEntryId);
    }
    if (patch.reroll === true) {
      const pool = [...new Set(existing.entries ?? [])];
      for (let i = pool.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      update.winners = pool.slice(0, existing.winnerCount ?? 1);
      update.status = 'ended';
      update.endedAt = Field.serverTimestamp();
    }
    await docRef.update(update);
  } else if (collection === 'events') {
    const update = { updatedAt: Field.serverTimestamp() };
    if (patch.title !== undefined) update.title = String(patch.title).trim().slice(0, 100);
    if (patch.description !== undefined) update.description = String(patch.description).slice(0, 1000);
    if (patch.startsAt) update.startsAt = Timestamp.fromDate(new Date(patch.startsAt));
    if (patch.maxParticipants !== undefined) {
      update.maxParticipants = patch.maxParticipants === null || patch.maxParticipants === '' ? null : Math.max(1, Number(patch.maxParticipants));
    }
    if (patch.xpReward !== undefined) update.xpReward = Math.max(0, Number(patch.xpReward) || 0);
    if (patch.status && ['scheduled', 'live', 'completed', 'cancelled'].includes(patch.status)) {
      update.status = patch.status;
    }
    if (patch.removeRegistrationId) {
      update.registrations = (existing.registrations ?? []).filter((id) => id !== patch.removeRegistrationId);
      update.attendees = (existing.attendees ?? []).filter((id) => id !== patch.removeRegistrationId);
    }
    await docRef.update(update);
  } else if (collection === 'tickets') {
    if (patch.status === 'closed' || patch.status === 'open') {
      const allowSend = patch.status === 'open';
      const participants = [...new Set([existing.ownerId, ...(existing.participants ?? [])].filter(Boolean))];
      for (const uid of participants) {
        await setTicketParticipantSendPerm(env, existing.channelId, uid, allowSend).catch(() => {});
      }
      await docRef.update({
        status: patch.status,
        ...(patch.status === 'closed'
          ? { closedAt: Field.serverTimestamp(), closedBy: actorDiscordId }
          : { reopenedAt: Field.serverTimestamp() }),
        updatedAt: Field.serverTimestamp()
      });
    }
  } else if (collection === 'moderation') {
    if (patch.deleteCase === true) {
      if (patch.clearDiscordTimeout && existing.targetId) {
        await updateGuildMemberDiscordFields(
          env,
          existing.targetId,
          { communication_disabled_until: null },
          `Owner removed timeout for case ${docId}`
        ).catch(() => {});
      }
      await docRef.delete();
      await refs.logs.doc().set({
        category: 'moderation',
        action: 'owner_moderation_case_removed',
        actorId: actorDiscordId,
        targetId: existing.targetId ?? null,
        details: { caseId: docId, type: existing.type },
        createdAt: Field.serverTimestamp()
      });
      return { deleted: docId };
    }
    if (patch.reason !== undefined) {
      await docRef.update({ reason: String(patch.reason).slice(0, 500) });
    }
  } else if (collection === 'suggestions') {
    const update = {};
    if (patch.status && ['open', 'approved', 'rejected'].includes(patch.status)) update.status = patch.status;
    if (patch.content !== undefined) update.content = String(patch.content).slice(0, 1000);
    await docRef.update(update);
  } else if (collection === 'polls') {
    const update = {};
    if (patch.status && ['active', 'closed'].includes(patch.status)) update.status = patch.status;
    await docRef.update(update);
  } else {
    throw new Error(`Unsupported collection: ${collection}`);
  }

  await refs.logs.doc().set({
    category: 'owner',
    action: `owner_${collection}_updated`,
    actorId: actorDiscordId,
    targetId: docId,
    details: { patch },
    createdAt: Field.serverTimestamp()
  });

  return serializeDoc(await docRef.get());
}

export async function updateConfigSectionAsOwner(env, { actorDiscordId, section, patch }) {
  assertOwner(actorDiscordId, env);
  if (!Object.hasOwn(DEFAULT_CONFIG_SECTIONS, section)) {
    throw new Error(`Unsupported config section: ${section}`);
  }
  const refs = getGuildRefs(env.guildId);
  const allowed = Object.keys(DEFAULT_CONFIG_SECTIONS[section]);
  const clean = {};
  for (const key of allowed) {
    if (Object.hasOwn(patch, key) && patch[key] !== undefined) {
      clean[key] = patch[key];
    }
  }
  if (Object.keys(clean).length === 0) {
    throw new Error('No valid configuration fields provided.');
  }

  await refs.config.doc(section).set(
    {
      ...clean,
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );

  await refs.logs.doc().set({
    category: 'config',
    action: `owner_config_${section}_updated`,
    actorId: actorDiscordId,
    targetId: section,
    details: { keys: Object.keys(clean) },
    createdAt: Field.serverTimestamp()
  });

  const snap = await refs.config.doc(section).get();
  return { ...DEFAULT_CONFIG_SECTIONS[section], ...(snap.exists ? snap.data() : {}) };
}

export async function runOwnerAction(env, { actorDiscordId, action, payload = {} }) {
  assertOwner(actorDiscordId, env);
  const refs = getGuildRefs(env.guildId);

  if (action === 'update_guild') {
    const name = String(payload.name ?? '').trim().slice(0, 100);
    if (!name) throw new Error('Clan/Guild display name cannot be empty.');
    await refs.guildRef.set({ name, updatedAt: Field.serverTimestamp() }, { merge: true });
    await refs.logs.doc().set({
      category: 'config',
      action: 'owner_guild_updated',
      actorId: actorDiscordId,
      details: { name },
      createdAt: Field.serverTimestamp()
    });
    return { ok: true, name };
  }

  if (action === 'announce') {
    const { channelId, title, message, authorName } = payload;
    if (!/^\d{17,20}$/.test(channelId || '')) throw new Error('Select a valid Discord channel.');
    if (!title?.trim() || !message?.trim()) throw new Error('Title and message are required.');
    const res = await sendDiscordChannelEmbed(env, channelId, { title, message, authorName });
    if (!res.ok) throw new Error(`Discord announcement failed: ${res.error}`);
    await refs.logs.doc().set({
      category: 'system',
      action: 'owner_announcement_sent',
      actorId: actorDiscordId,
      targetId: channelId,
      details: { title },
      createdAt: Field.serverTimestamp()
    });
    return { ok: true };
  }

  if (action === 'full_sync') {
    const [rawMembers, rolesMap, mappingsSnap, tiersSnap] = await Promise.all([
      fetchAllGuildMembersRest(env),
      fetchGuildRolesMap(env),
      refs.config.doc('roleMappings').get(),
      refs.rankTiers.orderBy('order', 'asc').get()
    ]);

    const roleMappings = resolveRoleMappingsWithMap(
      mappingsSnap.exists ? mappingsSnap.data() : null,
      rolesMap
    );
    const tiers = tiersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const humans = (Array.isArray(rawMembers) ? rawMembers : []).filter((m) => m.user && !m.user.bot);

    let synced = 0;
    for (let i = 0; i < humans.length; i += 25) {
      const chunk = humans.slice(i, i + 25);
      await Promise.all(
        chunk.map(async (gm) => {
          const ref = refs.members.doc(gm.user.id);
          const snap = await ref.get();
          const prev = snap.exists ? snap.data() : {};
          const fallbackTier = pickHighestQualifiedTier(tiers, Number(prev.elo) || 1000, Number(prev.xp) || 0) ?? {
            id: prev.clanRankId ?? 'unranked',
            name: prev.clanRankName ?? 'Unranked',
            order: prev.clanRankOrder ?? 0
          };
          const matched = matchMemberRoles({
            discordRoleIds: gm.roles ?? [],
            rolesMap,
            roleMappings,
            fallbackRank: fallbackTier
          });
          const avatarHash = gm.user.avatar ?? null;
          await ref.set(
            {
              discordId: gm.user.id,
              username: gm.user.username,
              globalName: gm.user.global_name ?? null,
              avatar: avatarHash,
              avatarUrl: avatarHash
                ? `https://cdn.discordapp.com/avatars/${gm.user.id}/${avatarHash}.png?size=128`
                : 'https://cdn.discordapp.com/embed/avatars/0.png',
              discordRoles: matched.discordRoles,
              roles: matched.discordRoles,
              clanRoles: matched.clanRoles,
              competitiveRank: matched.competitiveRank,
              clanRankId: matched.competitiveRank.id,
              clanRankName: matched.competitiveRank.name,
              clanRankOrder: matched.competitiveRank.order ?? 0,
              isMember: true,
              roleSyncedAt: Field.serverTimestamp(),
              lastSyncedAt: Field.serverTimestamp(),
              updatedAt: Field.serverTimestamp()
            },
            { merge: true }
          );
          synced += 1;
        })
      );
    }

    await refs.logs.doc().set({
      category: 'sync',
      action: 'owner_full_sync',
      actorId: actorDiscordId,
      details: { synced },
      createdAt: Field.serverTimestamp()
    });
    return { ok: true, synced };
  }

  throw new Error(`Unsupported owner action: ${action}`);
}
