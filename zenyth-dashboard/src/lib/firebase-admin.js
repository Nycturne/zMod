import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

if (typeof window !== 'undefined') {
  throw new Error('firebase-admin must only be imported in server-side modules.');
}

let cachedDb = null;

function isValidSnowflake(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

/**
 * Validate required Firebase Admin environment variables on the Next.js server.
 */
export function getFirebaseServerConfig(env = process.env) {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const rawPrivateKey = env.FIREBASE_PRIVATE_KEY;

  const missing = [];
  if (!projectId) missing.push('FIREBASE_PROJECT_ID');
  if (!clientEmail) missing.push('FIREBASE_CLIENT_EMAIL');
  if (!rawPrivateKey) missing.push('FIREBASE_PRIVATE_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required Firebase environment variable(s): ${missing.join(', ')}`);
  }

  return {
    projectId,
    clientEmail,
    privateKey: rawPrivateKey.replace(/\\n/g, '\n')
  };
}

/**
 * Initialize or return the shared server-side Firestore client.
 */
export function getDb(env = process.env) {
  if (cachedDb) return cachedDb;
  const creds = getFirebaseServerConfig(env);
  const app = getApps()[0] ?? initializeApp({ credential: cert(creds) });
  cachedDb = getFirestore(app);
  return cachedDb;
}

export const Field = FieldValue;

/**
 * Return guild-scoped Firestore collection handles for the configured guild.
 */
export function getGuildRefs(guildId = process.env.DISCORD_GUILD_ID?.trim(), env = process.env) {
  if (!isValidSnowflake(guildId)) {
    throw new Error(`Invalid or missing DISCORD_GUILD_ID: ${String(guildId)}`);
  }
  const db = getDb(env);
  const root = `guilds/${guildId}`;
  return {
    db,
    guildId,
    root,
    guildRef: db.doc(root),
    members: db.collection(`${root}/members`),
    matches: db.collection(`${root}/matches`),
    rankTiers: db.collection(`${root}/rankTiers`),
    activity: db.collection(`${root}/activity`),
    config: db.collection(`${root}/config`),
    events: db.collection(`${root}/events`),
    sessions: db.collection(`${root}/sessions`),
    logs: db.collection(`${root}/logs`),
    tokenLedger: db.collection(`${root}/tokenLedger`),
    missions: db.collection(`${root}/missions`),
    missionProgress: db.collection(`${root}/missionProgress`),
    achievements: db.collection(`${root}/achievements`),
    achievementUnlocks: db.collection(`${root}/achievementUnlocks`),
    shopItems: db.collection(`${root}/shopItems`),
    inventory: db.collection(`${root}/inventory`),
    shopPurchases: db.collection(`${root}/shopPurchases`),
    seasons: db.collection(`${root}/seasons`),
    battlePassProgress: db.collection(`${root}/battlePassProgress`),
    paymentOrders: db.collection(`${root}/paymentOrders`),
    paymentWebhooks: db.collection(`${root}/paymentWebhooks`),
    monetizationMetrics: db.collection(`${root}/monetizationMetrics`)
  };
}
