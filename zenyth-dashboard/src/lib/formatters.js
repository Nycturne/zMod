/**
 * Pure formatting and calculation helpers safe for both server and client components.
 */

export function computeWinRate(wins = 0, losses = 0, draws = 0) {
  const total = (Number(wins) || 0) + (Number(losses) || 0) + (Number(draws) || 0);
  if (total === 0) return 0;
  return Math.round(((Number(wins) || 0) / total) * 1000) / 10;
}

export function serializeTimestamp(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (typeof value.toMillis === 'function') return new Date(value.toMillis()).toISOString();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  if (typeof value._seconds === 'number') return new Date(value._seconds * 1000).toISOString();
  return null;
}

export function memberAvatarUrl(member) {
  if (!member) return 'https://cdn.discordapp.com/embed/avatars/0.png';
  if (member.avatarUrl) return member.avatarUrl;
  if (member.discordId && member.avatar) {
    return `https://cdn.discordapp.com/avatars/${member.discordId}/${member.avatar}.png?size=128`;
  }
  return 'https://cdn.discordapp.com/embed/avatars/0.png';
}

export function formatShortDate(isoOrTimestamp) {
  const iso = serializeTimestamp(isoOrTimestamp);
  if (!iso) return 'Unavailable';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export function formatDateTime(isoOrTimestamp) {
  const iso = serializeTimestamp(isoOrTimestamp);
  if (!iso) return 'Unavailable';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}
