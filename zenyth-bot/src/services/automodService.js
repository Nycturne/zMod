import { PermissionFlagsBits } from 'discord.js';
import { checkBotPermissions, isAdminMember, memberHasAnyRole } from '../middleware/permissions.js';
import { recordModerationCase } from './moderationService.js';

const INVITE_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-zA-Z0-9-]+/i;
const MAX_TRACKED_USERS = 2000;

/**
 * Pure violation detector for basic automoderation (rate, repeats, mentions, bad words, invites).
 * Note: This is basic chat automoderation, not a full anti-raid system.
 */
export function evaluateAutomodRules({
  content = '',
  mentionCount = 0,
  recentTimestamps = [],
  recentContents = [],
  nowMs = Date.now(),
  config
}) {
  if (!config?.enabled) return null;

  const windowMs = Math.max(1000, Number(config.rateWindowMs) || 10000);
  const maxMsgs = Math.max(2, Number(config.rateMaxMessages) || 7);
  const repeatThreshold = Math.max(2, Number(config.repeatThreshold) || 3);
  const maxMentions = Math.max(1, Number(config.maxMentions) || 6);

  const activeTimestamps = recentTimestamps.filter((ts) => nowMs - ts < windowMs);
  if (activeTimestamps.length >= maxMsgs) {
    return {
      rule: 'message_rate',
      reason: `Automatic automod: exceeded ${maxMsgs} messages within ${Math.round(windowMs / 1000)}s`
    };
  }

  if (mentionCount >= maxMentions) {
    return {
      rule: 'excessive_mentions',
      reason: `Automatic automod: excessive mentions (${mentionCount} >= ${maxMentions})`
    };
  }

  const normalized = String(content).trim().toLowerCase();
  if (normalized.length > 0) {
    const recentMatching = recentContents.filter(
      (entry) => nowMs - entry.ts < windowMs * 3 && entry.text === normalized
    );
    if (recentMatching.length >= repeatThreshold) {
      return {
        rule: 'repeated_message',
        reason: `Automatic automod: repeated message detected (${recentMatching.length} times)`
      };
    }

    if (config.blockInvites && INVITE_REGEX.test(normalized)) {
      return {
        rule: 'discord_invite',
        reason: 'Automatic automod: unauthorized Discord invite link'
      };
    }

    const blockedWords = Array.isArray(config.blockedWords) ? config.blockedWords : [];
    for (const rawWord of blockedWords) {
      const word = String(rawWord ?? '').trim().toLowerCase();
      if (word && normalized.includes(word)) {
        return {
          rule: 'blocked_word',
          reason: 'Automatic automod: message matched a filtered term'
        };
      }
    }
  }

  return null;
}

/**
 * Create a stateful basic automoderation handler with bounded memory tracking.
 */
export function createAutomodHandler() {
  const userStates = new Map();

  function pruneOldestIfNeeded() {
    if (userStates.size <= MAX_TRACKED_USERS) return;
    const oldestKey = userStates.keys().next().value;
    if (oldestKey) userStates.delete(oldestKey);
  }

  return async function handleAutomod(context, message) {
    if (!message?.guild || message.author?.bot) return false;
    if (message.guildId !== context.env.guildId) return false;

    const { general, automod } = await context.configManager.getState();
    if (!automod?.enabled) return false;

    if (Array.isArray(automod.exemptChannelIds) && automod.exemptChannelIds.includes(message.channelId)) {
      return false;
    }

    const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
    if (!member) return false;

    if (
      isAdminMember(member, general) ||
      memberHasAnyRole(member, general.staffRoleIds) ||
      memberHasAnyRole(member, automod.exemptRoleIds)
    ) {
      return false;
    }

    const nowMs = Date.now();
    const state = userStates.get(message.author.id) ?? { timestamps: [], contents: [] };
    const windowMs = Math.max(1000, Number(automod.rateWindowMs) || 10000);

    state.timestamps = state.timestamps.filter((ts) => nowMs - ts < windowMs);
    state.timestamps.push(nowMs);

    const normalized = String(message.content ?? '').trim().toLowerCase();
    state.contents = state.contents.filter((entry) => nowMs - entry.ts < windowMs * 3);
    if (normalized) {
      state.contents.push({ ts: nowMs, text: normalized });
    }

    userStates.set(message.author.id, state);
    pruneOldestIfNeeded();

    const mentionCount =
      (message.mentions?.users?.size ?? 0) +
      (message.mentions?.roles?.size ?? 0) +
      (message.mentions?.everyone ? 1 : 0);

    const violation = evaluateAutomodRules({
      content: message.content ?? '',
      mentionCount,
      recentTimestamps: state.timestamps,
      recentContents: state.contents,
      nowMs,
      config: automod
    });

    if (!violation) return false;

    let deleted = false;
    let timedOut = false;

    if (automod.deleteViolations) {
      const canDelete = checkBotPermissions(message.guild, [PermissionFlagsBits.ManageMessages], message.channel).ok;
      if (canDelete && message.deletable) {
        await message.delete().then(() => {
          deleted = true;
        }).catch(() => {});
      }
    }

    const timeoutMs = Math.max(0, Number(automod.timeoutMs) || 0);
    if (timeoutMs > 0 && member.moderatable) {
      const canTimeout = checkBotPermissions(message.guild, [PermissionFlagsBits.ModerateMembers]).ok;
      if (canTimeout) {
        await member.timeout(timeoutMs, violation.reason).then(() => {
          timedOut = true;
        }).catch(() => {});
      }
    }

    userStates.delete(message.author.id);

    await recordModerationCase(context, {
      type: 'automod',
      targetId: message.author.id,
      moderatorId: context.client?.user?.id ?? 'system',
      reason: violation.reason,
      durationMinutes: timedOut ? Math.round(timeoutMs / 60000) : null,
      metadata: {
        rule: violation.rule,
        channelId: message.channelId,
        deleted,
        timedOut
      },
      summary: `Automod (${violation.rule}) triggered on <@${message.author.id}> in <#${message.channelId}> (deleted: ${deleted}, timeout: ${timedOut}).`
    });

    return true;
  };
}
