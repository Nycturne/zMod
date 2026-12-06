import 'dotenv/config';
import { isValidSnowflake } from '../database/schema.js';

function parseCsvSnowflakes(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => isValidSnowflake(item));
}

function optionalSnowflake(value) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (!isValidSnowflake(trimmed)) {
    throw new Error(`Invalid Discord snowflake ID in environment: ${trimmed}`);
  }
  return trimmed;
}

/**
 * Load and validate bot environment configuration.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function loadBotEnv(env = process.env) {
  const token = env.DISCORD_TOKEN?.trim();
  const clientId = env.DISCORD_CLIENT_ID?.trim();
  const guildId = env.DISCORD_GUILD_ID?.trim();
  const firebaseProjectId = env.FIREBASE_PROJECT_ID?.trim();
  const firebaseClientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const firebasePrivateKey = env.FIREBASE_PRIVATE_KEY;

  const missing = [];
  if (!token) missing.push('DISCORD_TOKEN');
  if (!clientId) missing.push('DISCORD_CLIENT_ID');
  if (!guildId) missing.push('DISCORD_GUILD_ID');
  if (!firebaseProjectId) missing.push('FIREBASE_PROJECT_ID');
  if (!firebaseClientEmail) missing.push('FIREBASE_CLIENT_EMAIL');
  if (!firebasePrivateKey) missing.push('FIREBASE_PRIVATE_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }

  if (!isValidSnowflake(clientId)) {
    throw new Error('DISCORD_CLIENT_ID must be a valid 17-20 digit Discord snowflake.');
  }
  if (!isValidSnowflake(guildId)) {
    throw new Error('DISCORD_GUILD_ID must be a valid 17-20 digit Discord snowflake.');
  }

  return Object.freeze({
    token,
    clientId,
    guildId,
    nodeEnv: env.NODE_ENV?.trim() || 'development',
    logLevel: env.LOG_LEVEL?.trim() || 'info',
    enableMessageContentIntent: env.ENABLE_MESSAGE_CONTENT_INTENT === 'true',
    bootstrapGeneral: Object.freeze({
      adminRoleIds: parseCsvSnowflakes(env.ADMIN_ROLE_IDS),
      leaderRoleIds: parseCsvSnowflakes(env.LEADER_ROLE_IDS),
      staffRoleIds: parseCsvSnowflakes(env.TICKET_STAFF_ROLE_IDS),
      autoMemberRoleId: optionalSnowflake(env.AUTO_MEMBER_ROLE_ID),
      welcomeChannelId: optionalSnowflake(env.WELCOME_CHANNEL_ID),
      goodbyeChannelId: optionalSnowflake(env.GOODBYE_CHANNEL_ID),
      logChannelId: optionalSnowflake(env.LOG_CHANNEL_ID),
      ticketCategoryId: optionalSnowflake(env.TICKET_CATEGORY_ID),
      eventChannelId: optionalSnowflake(env.EVENT_CHANNEL_ID),
      suggestionChannelId: optionalSnowflake(env.SUGGESTION_CHANNEL_ID)
    })
  });
}
