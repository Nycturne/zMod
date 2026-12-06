if (typeof window !== 'undefined') {
  throw new Error('discord.js helper must only be imported on the server.');
}

const DISCORD_API_BASE = 'https://discord.com/api/v10';

export function buildDiscordAuthorizeUrl(env, state) {
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', env.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', env.redirectUri);
  url.searchParams.set('scope', 'identify');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeOAuthCode(env, code) {
  const response = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: env.redirectUri
    }),
    cache: 'no-store'
  });

  if (!response.ok) {
    return null;
  }
  return response.json();
}

export async function fetchDiscordUser(accessToken) {
  const response = await fetch(`${DISCORD_API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store'
  });

  if (!response.ok) {
    return null;
  }
  return response.json();
}

/**
 * Verify Zenyth guild membership using the bot's authenticated Discord API access.
 * Returns the live Discord GuildMember payload if present, or null if not a member.
 */
export async function verifyGuildMemberWithBot(env, userId) {
  const response = await fetch(
    `${DISCORD_API_BASE}/guilds/${env.guildId}/members/${userId}`,
    {
      headers: { Authorization: `Bot ${env.botToken}` },
      cache: 'no-store'
    }
  );

  if (!response.ok) {
    return null;
  }
  return response.json();
}

let cachedGuildRoles = { expiresAt: 0, map: new Map() };

/**
 * Fetch and briefly cache Discord guild roles for human-readable role names on the roster.
 */
export async function fetchGuildRolesMap(env) {
  const now = Date.now();
  if (cachedGuildRoles.expiresAt > now && cachedGuildRoles.map.size > 0) {
    return cachedGuildRoles.map;
  }

  try {
    const response = await fetch(`${DISCORD_API_BASE}/guilds/${env.guildId}/roles`, {
      headers: { Authorization: `Bot ${env.botToken}` },
      cache: 'no-store'
    });
    if (!response.ok) {
      return cachedGuildRoles.map;
    }
    const roles = await response.json();
    const map = new Map();
    for (const role of Array.isArray(roles) ? roles : []) {
      map.set(role.id, {
        id: role.id,
        name: role.name,
        color: role.color ? `#${role.color.toString(16).padStart(6, '0')}` : null,
        position: role.position ?? 0
      });
    }
    cachedGuildRoles = { expiresAt: now + 60_000, map };
    return map;
  } catch {
    return cachedGuildRoles.map;
  }
}

/**
 * Update a Discord member's roles via Bot REST API.
 * Caller must preserve unrelated roles before passing nextRoleIds.
 */
export async function updateGuildMemberRoles(env, userId, nextRoleIds, reason = 'Zenyth owner dashboard role sync') {
  const response = await fetch(
    `${DISCORD_API_BASE}/guilds/${env.guildId}/members/${userId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${env.botToken}`,
        'Content-Type': 'application/json',
        'X-Audit-Log-Reason': encodeURIComponent(reason)
      },
      body: JSON.stringify({ roles: nextRoleIds }),
      cache: 'no-store'
    }
  );

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return { ok: false, status: response.status, error: text.slice(0, 300) || `HTTP ${response.status}` };
  }

  const member = await response.json().catch(() => null);
  return { ok: true, status: response.status, member };
}

let cachedGuildChannels = { expiresAt: 0, list: [] };

export async function fetchGuildChannels(env) {
  const now = Date.now();
  if (cachedGuildChannels.expiresAt > now && cachedGuildChannels.list.length > 0) {
    return cachedGuildChannels.list;
  }
  try {
    const response = await fetch(`${DISCORD_API_BASE}/guilds/${env.guildId}/channels`, {
      headers: { Authorization: `Bot ${env.botToken}` },
      cache: 'no-store'
    });
    if (!response.ok) return cachedGuildChannels.list;
    const raw = await response.json();
    const list = (Array.isArray(raw) ? raw : [])
      .filter((c) => c && (c.type === 0 || c.type === 4 || c.type === 5))
      .map((c) => ({ id: c.id, name: c.name, type: c.type, parentId: c.parent_id ?? null }))
      .sort((a, b) => a.type - b.type || a.name.localeCompare(b.name));
    cachedGuildChannels = { expiresAt: now + 60_000, list };
    return list;
  } catch {
    return cachedGuildChannels.list;
  }
}

export async function updateGuildMemberDiscordFields(env, userId, payload, reason = 'Zenyth owner dashboard edit') {
  const response = await fetch(
    `${DISCORD_API_BASE}/guilds/${env.guildId}/members/${userId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${env.botToken}`,
        'Content-Type': 'application/json',
        'X-Audit-Log-Reason': encodeURIComponent(reason)
      },
      body: JSON.stringify(payload),
      cache: 'no-store'
    }
  );
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return { ok: false, status: response.status, error: text.slice(0, 300) || `HTTP ${response.status}` };
  }
  return { ok: true, status: response.status, member: await response.json().catch(() => null) };
}

export async function setTicketParticipantSendPerm(env, channelId, userId, allowSend) {
  const allow = allowSend ? String((1n << 10n) | (1n << 11n) | (1n << 16n)) : String(1n << 10n);
  const deny = allowSend ? '0' : String(1n << 11n);
  const response = await fetch(
    `${DISCORD_API_BASE}/channels/${channelId}/permissions/${userId}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bot ${env.botToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ type: 1, allow, deny }),
      cache: 'no-store'
    }
  );
  return response.ok;
}

export async function sendDiscordChannelEmbed(env, channelId, { title, message, authorName = 'Owner' }) {
  const response = await fetch(`${DISCORD_API_BASE}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${env.botToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      embeds: [
        {
          title: String(title).slice(0, 256),
          description: String(message).slice(0, 4000),
          color: 0xd4d4d4,
          footer: { text: `Announced by ${authorName}` },
          timestamp: new Date().toISOString()
        }
      ]
    }),
    cache: 'no-store'
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return { ok: false, error: text.slice(0, 250) || `HTTP ${response.status}` };
  }
  return { ok: true, message: await response.json().catch(() => null) };
}

export async function fetchAllGuildMembersRest(env) {
  const response = await fetch(
    `${DISCORD_API_BASE}/guilds/${env.guildId}/members?limit=1000`,
    {
      headers: { Authorization: `Bot ${env.botToken}` },
      cache: 'no-store'
    }
  );
  if (!response.ok) {
    throw new Error(`Discord member list fetch failed (HTTP ${response.status}).`);
  }
  return response.json();
}
