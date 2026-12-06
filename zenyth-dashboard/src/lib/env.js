if (typeof window !== 'undefined') {
  throw new Error('env.js must only be imported on the server.');
}

function isValidSnowflake(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

/**
 * Validate and return server-side configuration for Discord OAuth2 and sessions.
 */
export function getDashboardServerEnv(env = process.env) {
  const clientId = env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = env.DISCORD_CLIENT_SECRET?.trim();
  const redirectUri = env.DISCORD_REDIRECT_URI?.trim();
  const botToken = env.DISCORD_BOT_TOKEN?.trim();
  const guildId = env.DISCORD_GUILD_ID?.trim();
  const firebaseProjectId = env.FIREBASE_PROJECT_ID?.trim();
  const firebaseClientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const firebasePrivateKey = env.FIREBASE_PRIVATE_KEY;

  const missing = [];
  if (!clientId) missing.push('DISCORD_CLIENT_ID');
  if (!clientSecret) missing.push('DISCORD_CLIENT_SECRET');
  if (!redirectUri) missing.push('DISCORD_REDIRECT_URI');
  if (!botToken) missing.push('DISCORD_BOT_TOKEN');
  if (!guildId) missing.push('DISCORD_GUILD_ID');
  if (!firebaseProjectId) missing.push('FIREBASE_PROJECT_ID');
  if (!firebaseClientEmail) missing.push('FIREBASE_CLIENT_EMAIL');
  if (!firebasePrivateKey) missing.push('FIREBASE_PRIVATE_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required dashboard environment variable(s): ${missing.join(', ')}`);
  }

  if (!isValidSnowflake(clientId)) {
    throw new Error('DISCORD_CLIENT_ID must be a valid 17-20 digit Discord snowflake.');
  }
  if (!isValidSnowflake(guildId)) {
    throw new Error('DISCORD_GUILD_ID must be a valid 17-20 digit Discord snowflake.');
  }

  let parsedRedirect;
  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    throw new Error('DISCORD_REDIRECT_URI must be a valid URL.');
  }
  if (parsedRedirect.protocol !== 'http:' && parsedRedirect.protocol !== 'https:') {
    throw new Error('DISCORD_REDIRECT_URI must use http or https.');
  }

  const ttlDays = Math.min(30, Math.max(1, Number(env.SESSION_TTL_DAYS) || 7));
  const rawOwnerId = env.ZENYTH_OWNER_DISCORD_ID?.trim() || null;
  if (rawOwnerId && !isValidSnowflake(rawOwnerId)) {
    throw new Error('ZENYTH_OWNER_DISCORD_ID must be empty or a valid 17-20 digit Discord snowflake.');
  }

  return Object.freeze({
    clientId,
    clientSecret,
    redirectUri: parsedRedirect.toString(),
    redirectOrigin: parsedRedirect.origin,
    botToken,
    guildId,
    ownerDiscordId: rawOwnerId,
    sessionCookieName: env.SESSION_COOKIE_NAME?.trim() || 'zenyth_session',
    oauthStateCookieName: 'zenyth_oauth_state',
    sessionTtlMs: ttlDays * 24 * 60 * 60 * 1000,
    sessionMaxAgeSec: ttlDays * 24 * 60 * 60,
    isProduction: env.NODE_ENV === 'production'
  });
}
