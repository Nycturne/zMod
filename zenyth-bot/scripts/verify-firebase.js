import 'dotenv/config';
import { ensureGuildBaseline, Field, getDb, getGuildStore } from '../src/database/firebase.js';
import { getAllGuildConfigs, listRankTiers } from '../src/database/repositories.js';

async function main() {
  const db = getDb();
  const globalProbeRef = db.collection('_healthchecks').doc('zenyth_firebase_probe');

  await db.runTransaction(async (tx) => {
    tx.set(globalProbeRef, {
      status: 'ok',
      checkedAt: Field.serverTimestamp()
    });
  });

  const globalProbeSnap = await globalProbeRef.get();
  if (!globalProbeSnap.exists) {
    throw new Error('Global Firestore probe write/read failed.');
  }
  await globalProbeRef.delete();

  console.log('Live Firestore Admin connection and transaction test PASSED.');

  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  if (!guildId) {
    console.log('DISCORD_GUILD_ID is not set yet; skipped guild-scoped seeding/config verification.');
    return;
  }

  const store = getGuildStore(guildId, db);
  await ensureGuildBaseline(store);

  const [configs, tiers] = await Promise.all([
    getAllGuildConfigs(store),
    listRankTiers(store)
  ]);

  console.log(`Guild baseline verified for ${store.paths.root}:`);
  console.log(`- Config sections loaded: ${Object.keys(configs).join(', ')}`);
  console.log(`- Configured rankTiers count: ${tiers.length}`);
}

main().catch((err) => {
  console.error('Firebase verification failed:', err.message);
  process.exitCode = 1;
});
