import { Events } from 'discord.js';
import { loadBotEnv } from './config/env.js';
import { createGuildConfigManager } from './config/guildConfig.js';
import { getGuildStore } from './database/firebase.js';
import { buildCommandRegistry } from './commands/registry.js';
import { createDiscordClient } from './client.js';
import { registerAllEvents } from './events/registerEvents.js';
import { routeComponentInteraction } from './events/componentRouter.js';
import { createAutomodHandler } from './services/automodService.js';
import { startTaskScheduler } from './schedulers/taskScheduler.js';
import { attachEconomyHooks } from './services/rewardsCoordinator.js';

export async function startBot(overrides = {}) {
  const env = overrides.env ?? loadBotEnv();
  const store = overrides.store ?? getGuildStore(env.guildId);
  const configManager = overrides.configManager ?? createGuildConfigManager(store, env.bootstrapGeneral);
  const commands = overrides.commands ?? buildCommandRegistry();
  const client = overrides.client ?? createDiscordClient({
    enableMessageContentIntent: env.enableMessageContentIntent
  });

  const context = {
    env,
    store,
    configManager,
    commands,
    client,
    onReadyComplete: overrides.onReadyComplete ?? null,
    handleComponent: overrides.handleComponent ?? routeComponentInteraction,
    handleAutomod: overrides.handleAutomod ?? createAutomodHandler(),
    scheduler: null
  };

  attachEconomyHooks(context);

  if (!overrides.disableScheduler) {
    context.scheduler = startTaskScheduler(context);
  }

  registerAllEvents(client, context);

  client.on(Events.Error, (err) => {
    console.error('[discord] Client error:', err);
  });

  await client.login(env.token);
  return { client, context };
}

const isMainModule = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isMainModule) {
  let activeClient = null;
  let activeScheduler = null;

  process.on('unhandledRejection', (err) => {
    console.error('[process] Unhandled rejection:', err);
  });

  const shutdown = async (signal) => {
    console.log(`[process] Received ${signal}, shutting down Zenyth bot...`);
    if (activeScheduler) {
      activeScheduler.stop();
    }
    if (activeClient) {
      await activeClient.destroy();
    }
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  startBot()
    .then(({ client, context }) => {
      activeClient = client;
      activeScheduler = context.scheduler;
    })
    .catch((err) => {
      console.error('Failed to start Zenyth bot:', err);
      process.exit(1);
    });
}
