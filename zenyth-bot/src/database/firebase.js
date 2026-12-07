import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { DEFAULT_BASE_RANK_TIER, DEFAULT_CONFIG, guildPaths, isValidSnowflake } from './schema.js';

let cachedDb = null;

/**
 * Validate required Firebase Admin environment variables and return normalized credentials.
 */
export function getFirebaseCredentials(env = process.env) {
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

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  return { projectId, clientEmail, privateKey };
}

/**
 * Initialize (or reuse) the Firebase Admin Firestore instance.
 */
export function getDb(env = process.env) {
  if (cachedDb) return cachedDb;
  const creds = getFirebaseCredentials(env);
  const app = getApps()[0] ?? initializeApp({ credential: cert(creds) });
  cachedDb = getFirestore(app);
  return cachedDb;
}

export const Field = FieldValue;

/**
 * Return typed Firestore CollectionReference / DocumentReference handles for a guild.
 * @param {string} guildId
 * @param {import('firebase-admin/firestore').Firestore} [firestore]
 */
export function getGuildStore(guildId, firestore = getDb()) {
  if (!isValidSnowflake(guildId)) {
    throw new Error(`Invalid DISCORD_GUILD_ID: ${String(guildId)}`);
  }
  const paths = guildPaths(guildId);
  return {
    guildId,
    paths,
    db: firestore,
    guildRef: firestore.doc(paths.root),
    members: firestore.collection(paths.members),
    matches: firestore.collection(paths.matches),
    rankTiers: firestore.collection(paths.rankTiers),
    activity: firestore.collection(paths.activity),
    config: firestore.collection(paths.config),
    giveaways: firestore.collection(paths.giveaways),
    events: firestore.collection(paths.events),
    tickets: firestore.collection(paths.tickets),
    moderation: firestore.collection(paths.moderation),
    logs: firestore.collection(paths.logs),
    suggestions: firestore.collection(paths.suggestions),
    polls: firestore.collection(paths.polls),
    sessions: firestore.collection(paths.sessions),
    tokenLedger: firestore.collection(paths.tokenLedger),
    missions: firestore.collection(paths.missions),
    missionProgress: firestore.collection(paths.missionProgress),
    achievements: firestore.collection(paths.achievements),
    achievementUnlocks: firestore.collection(paths.achievementUnlocks),
    shopItems: firestore.collection(paths.shopItems),
    inventory: firestore.collection(paths.inventory),
    shopPurchases: firestore.collection(paths.shopPurchases),
    seasons: firestore.collection(paths.seasons),
    battlePassProgress: firestore.collection(paths.battlePassProgress),
    paymentOrders: firestore.collection(paths.paymentOrders),
    paymentWebhooks: firestore.collection(paths.paymentWebhooks),
    monetizationMetrics: firestore.collection(paths.monetizationMetrics)
  };
}

/**
 * Ensure the root guild document, default config documents, and a base rank tier exist
 * without overwriting any existing administrator-configured Firestore values.
 */
export async function ensureGuildBaseline(store, options = {}) {
  const { guildName = 'Zenyth', guildIcon = null, memberCount = 0, envGeneral = {} } = options;

  await store.guildRef.set(
    {
      guildId: store.guildId,
      name: guildName,
      icon: guildIcon,
      memberCount,
      updatedAt: Field.serverTimestamp()
    },
    { merge: true }
  );

  const generalRef = store.config.doc('general');
  const xpRef = store.config.doc('xp');
  const automodRef = store.config.doc('automod');

  await store.db.runTransaction(async (tx) => {
    const [generalSnap, xpSnap, automodSnap] = await Promise.all([
      tx.get(generalRef),
      tx.get(xpRef),
      tx.get(automodRef)
    ]);

    if (!generalSnap.exists) {
      tx.set(generalRef, {
        ...DEFAULT_CONFIG.general,
        ...envGeneral,
        createdAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      });
    }
    if (!xpSnap.exists) {
      tx.set(xpRef, {
        ...DEFAULT_CONFIG.xp,
        createdAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      });
    }
    if (!automodSnap.exists) {
      tx.set(automodRef, {
        ...DEFAULT_CONFIG.automod,
        createdAt: Field.serverTimestamp(),
        updatedAt: Field.serverTimestamp()
      });
    }
  });

  const existingTiers = await store.rankTiers.limit(1).get();
  if (existingTiers.empty) {
    await store.rankTiers.doc(DEFAULT_BASE_RANK_TIER.id).set({
      ...DEFAULT_BASE_RANK_TIER,
      createdAt: Field.serverTimestamp(),
      updatedAt: Field.serverTimestamp()
    });
  }
}
