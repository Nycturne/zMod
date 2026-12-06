import { startBot } from '../src/index.js';

const TIMEOUT_MS = 45_000;

async function main() {
  let clientRef = null;
  let contextRef = null;
  let timer = null;

  const done = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timed out after ${TIMEOUT_MS}ms waiting for Discord ClientReady/member sync.`));
    }, TIMEOUT_MS);

    startBot({
      onReadyComplete: async (readyClient, guild, summary) => {
        console.log(`Live startup smoke check PASSED for ${readyClient.user.tag} on "${guild.name}".`);
        console.log(`Synced ${summary.syncedCount}/${summary.totalFetched} non-bot member(s) into Firestore.`);
        resolve();
      }
    })
      .then(({ client, context }) => {
        clientRef = client;
        contextRef = context;
      })
      .catch(reject);
  });

  try {
    await done;
  } finally {
    if (timer) clearTimeout(timer);
    if (contextRef?.scheduler) {
      contextRef.scheduler.stop();
    }
    if (clientRef) {
      await clientRef.destroy();
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Bot startup smoke check FAILED:', err.message);
    process.exit(1);
  });
