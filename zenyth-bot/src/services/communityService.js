import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { Timestamp } from 'firebase-admin/firestore';
import { Field } from '../database/firebase.js';

export function buildPollEmbed(poll) {
  const votes = poll.votes ?? {};
  const counts = poll.options.map((_, idx) => Object.values(votes).filter((v) => v === idx).length);
  const total = counts.reduce((acc, n) => acc + n, 0);

  const lines = poll.options.map((opt, idx) => {
    const count = counts[idx];
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    return `**${idx + 1}.** ${opt.label} — **${count}** vote(s) (${pct}%)`;
  });

  const embed = new EmbedBuilder()
    .setColor(poll.status === 'active' ? 0xd4d4d4 : 0x525252)
    .setTitle(`Poll · ${poll.question}`)
    .setDescription(lines.join('\n'))
    .addFields(
      { name: 'Total Votes', value: String(total), inline: true },
      { name: 'Status', value: poll.status.toUpperCase(), inline: true }
    )
    .setFooter({ text: `Poll ID: ${poll.id}` })
    .setTimestamp();

  if (poll.endsAt) {
    const endsMs = poll.endsAt?.toMillis?.() ?? new Date(poll.endsAt).getTime();
    embed.addFields({ name: 'Ends', value: `<t:${Math.floor(endsMs / 1000)}:R>`, inline: true });
  }

  return embed;
}

export function buildPollButtons(pollId, options, disabled = false) {
  return new ActionRowBuilder().addComponents(
    options.map((opt, idx) =>
      new ButtonBuilder()
        .setCustomId(`poll:vote:${pollId}:${idx}`)
        .setLabel(`${idx + 1}. ${opt.label.slice(0, 45)}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled)
    )
  );
}

export async function createPoll(context, { question, optionLabels, durationMinutes = null, creatorId, channel }) {
  const cleanOptions = optionLabels.map((label, idx) => ({ index: idx, label: label.trim() })).filter((o) => o.label);
  if (cleanOptions.length < 2 || cleanOptions.length > 5) {
    throw new Error('Polls require between 2 and 5 non-empty options.');
  }

  const ref = context.store.polls.doc();
  const endsAt = durationMinutes ? Timestamp.fromMillis(Date.now() + durationMinutes * 60_000) : null;

  const pollDoc = {
    id: ref.id,
    creatorId,
    channelId: channel.id,
    messageId: null,
    question,
    options: cleanOptions,
    votes: {},
    status: 'active',
    endsAt,
    createdAt: Field.serverTimestamp()
  };

  await ref.set(pollDoc);
  const msg = await channel.send({
    embeds: [buildPollEmbed(pollDoc)],
    components: [buildPollButtons(ref.id, cleanOptions, false)]
  });
  await ref.update({ messageId: msg.id });

  return { ...pollDoc, messageId: msg.id };
}

export async function votePoll(context, pollId, optionIndex, userId) {
  const { store, client } = context;
  const ref = store.polls.doc(pollId);

  const updated = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Poll not found.');
    const poll = snap.data();
    const endsMs = poll.endsAt?.toMillis?.() ?? null;
    if (poll.status !== 'active' || (endsMs && endsMs <= Date.now())) {
      throw new Error('This poll is closed.');
    }
    if (optionIndex < 0 || optionIndex >= (poll.options?.length ?? 0)) {
      throw new Error('Invalid poll option.');
    }

    const votes = { ...(poll.votes ?? {}), [userId]: optionIndex };
    tx.update(ref, { votes });
    return { ...poll, votes };
  });

  if (client && updated.channelId && updated.messageId) {
    const ch = await client.channels.fetch(updated.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      const msg = await ch.messages.fetch(updated.messageId).catch(() => null);
      if (msg) {
        await msg.edit({ embeds: [buildPollEmbed(updated)] }).catch(() => {});
      }
    }
  }

  return updated;
}

export function buildSuggestionEmbed(suggestion, authorName = 'Member') {
  return new EmbedBuilder()
    .setColor(0xd4d4d4)
    .setTitle(`Suggestion · ${authorName}`)
    .setDescription(suggestion.content)
    .addFields(
      { name: 'Upvotes', value: String((suggestion.upvotes ?? []).length), inline: true },
      { name: 'Downvotes', value: String((suggestion.downvotes ?? []).length), inline: true },
      { name: 'Status', value: String(suggestion.status || 'open').toUpperCase(), inline: true }
    )
    .setFooter({ text: `Suggestion ID: ${suggestion.id}` })
    .setTimestamp();
}

export function buildSuggestionButtons(suggestionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`suggest:vote:${suggestionId}:up`)
      .setLabel('Upvote')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`suggest:vote:${suggestionId}:down`)
      .setLabel('Downvote')
      .setStyle(ButtonStyle.Secondary)
  );
}

export async function createSuggestion(context, { content, author, fallbackChannel }) {
  const { general } = await context.configManager.getState();
  let targetChannel = fallbackChannel;
  if (general.suggestionChannelId) {
    const configured = await context.client.channels.fetch(general.suggestionChannelId).catch(() => null);
    if (configured?.isTextBased()) targetChannel = configured;
  }

  const ref = context.store.suggestions.doc();
  const docData = {
    id: ref.id,
    authorId: author.id,
    authorName: author.username,
    channelId: targetChannel.id,
    messageId: null,
    content,
    status: 'open',
    upvotes: [],
    downvotes: [],
    createdAt: Field.serverTimestamp()
  };

  await ref.set(docData);
  const msg = await targetChannel.send({
    embeds: [buildSuggestionEmbed(docData, author.username)],
    components: [buildSuggestionButtons(ref.id)]
  });
  await ref.update({ messageId: msg.id });

  return { ...docData, messageId: msg.id, targetChannel };
}

export async function voteSuggestion(context, suggestionId, direction, userId) {
  const { store, client } = context;
  const ref = store.suggestions.doc(suggestionId);

  const updated = await store.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Suggestion not found.');
    const data = snap.data();

    let upvotes = [...new Set(data.upvotes ?? [])];
    let downvotes = [...new Set(data.downvotes ?? [])];

    if (direction === 'up') {
      downvotes = downvotes.filter((id) => id !== userId);
      upvotes = upvotes.includes(userId) ? upvotes.filter((id) => id !== userId) : [...upvotes, userId];
    } else {
      upvotes = upvotes.filter((id) => id !== userId);
      downvotes = downvotes.includes(userId) ? downvotes.filter((id) => id !== userId) : [...downvotes, userId];
    }

    tx.update(ref, { upvotes, downvotes });
    return { ...data, upvotes, downvotes };
  });

  if (client && updated.channelId && updated.messageId) {
    const ch = await client.channels.fetch(updated.channelId).catch(() => null);
    if (ch?.isTextBased()) {
      const msg = await ch.messages.fetch(updated.messageId).catch(() => null);
      if (msg) {
        await msg.edit({ embeds: [buildSuggestionEmbed(updated, updated.authorName || 'Member')] }).catch(() => {});
      }
    }
  }

  return updated;
}
