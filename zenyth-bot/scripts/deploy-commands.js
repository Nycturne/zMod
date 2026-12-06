import { REST, Routes } from 'discord.js';
import { loadBotEnv } from '../src/config/env.js';
import { buildCommandRegistry, getCommandPayloads } from '../src/commands/registry.js';

async function main() {
  const env = loadBotEnv();
  const registry = buildCommandRegistry();
  const payloads = getCommandPayloads(registry);

  const rest = new REST({ version: '10' }).setToken(env.token);
  await rest.put(Routes.applicationGuildCommands(env.clientId, env.guildId), { body: payloads });

  console.log(`Registered ${payloads.length} guild slash command(s) for guild ${env.guildId}.`);
}

main().catch((err) => {
  console.error('Failed to deploy Discord slash commands:', err);
  process.exitCode = 1;
});
