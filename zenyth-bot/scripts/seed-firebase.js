import 'dotenv/config';
import { ensureGuildBaseline, getGuildStore } from '../src/database/firebase.js';

function parseCsvIds(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

async function main() {
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  if (!guildId) {
    throw new Error('DISCORD_GUILD_ID must be set in zenyth-bot/.env before seeding Firestore.');
  }

  const store = getGuildStore(guildId);
  await ensureGuildBaseline(store, {
    envGeneral: {
      adminRoleIds: parseCsvIds(process.env.ADMIN_ROLE_IDS),
      leaderRoleIds: parseCsvIds(process.env.LEADER_ROLE_IDS),
      staffRoleIds: parseCsvIds(process.env.TICKET_STAFF_ROLE_IDS),
      autoMemberRoleId: process.env.AUTO_MEMBER_ROLE_ID?.trim() || null,
      welcomeChannelId: process.env.WELCOME_CHANNEL_ID?.trim() || null,
      goodbyeChannelId: process.env.GOODBYE_CHANNEL_ID?.trim() || null,
      logChannelId: process.env.LOG_CHANNEL_ID?.trim() || null,
      ticketCategoryId: process.env.TICKET_CATEGORY_ID?.trim() || null,
      eventChannelId: process.env.EVENT_CHANNEL_ID?.trim() || null,
      suggestionChannelId: process.env.SUGGESTION_CHANNEL_ID?.trim() || null
    }
  });

  console.log(`Firestore baseline ensured for guilds/${guildId}`);
}

main().catch((err) => {
  console.error('Failed to seed Firestore baseline:', err);
  process.exitCode = 1;
});
