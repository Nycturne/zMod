import { pingCommand } from './utility/ping.js';
import { helpCommand } from './utility/help.js';
import { botinfoCommand } from './utility/botinfo.js';
import { serverinfoCommand } from './utility/serverinfo.js';
import { userinfoCommand } from './utility/userinfo.js';
import { avatarCommand } from './utility/avatar.js';
import { roleinfoCommand } from './utility/roleinfo.js';
import { channelinfoCommand } from './utility/channelinfo.js';
import { pollCommand } from './utility/poll.js';
import { suggestCommand } from './utility/suggest.js';
import { announceCommand } from './utility/announce.js';

import { rankCommand } from './clan/rank.js';
import { profileCommand } from './clan/profile.js';
import { leaderboardCommand } from './clan/leaderboard.js';
import { statsCommand } from './clan/stats.js';
import { eloCommand } from './clan/elo.js';
import { xpCommand } from './clan/xp.js';
import { matchResultCommand } from './clan/matchResult.js';
import { matchHistoryCommand } from './clan/matchHistory.js';
import { compareCommand } from './clan/compare.js';
import { rankListCommand } from './clan/rankList.js';
import { clanInfoCommand } from './clan/clanInfo.js';
import { rosterCommand } from './clan/roster.js';
import { topWinsCommand } from './clan/topWins.js';

import { banCommand } from './moderation/ban.js';
import { unbanCommand } from './moderation/unban.js';
import { kickCommand } from './moderation/kick.js';
import { timeoutCommand } from './moderation/timeout.js';
import { untimeoutCommand } from './moderation/untimeout.js';
import { warnCommand } from './moderation/warn.js';
import { warningsCommand } from './moderation/warnings.js';
import { clearCommand } from './moderation/clear.js';
import { purgeCommand } from './moderation/purge.js';
import { slowmodeCommand } from './moderation/slowmode.js';
import { lockCommand } from './moderation/lock.js';
import { unlockCommand } from './moderation/unlock.js';
import { nickCommand } from './moderation/nick.js';
import { roleCommand } from './moderation/role.js';
import { modstatsCommand } from './moderation/modstats.js';

import { giveawayCommand } from './giveaways/giveaway.js';
import { eventCommand } from './events/event.js';
import { ticketCommand } from './tickets/ticket.js';

import { dailyCommand } from './rewards/daily.js';
import { walletCommand } from './rewards/wallet.js';
import { streakCommand } from './rewards/streak.js';
import { rewardsCommand } from './rewards/rewards.js';
import { missionsCommand } from './rewards/missions.js';
import { claimCommand } from './rewards/claim.js';
import { shopCommand } from './rewards/shop.js';
import { buyCommand } from './rewards/buy.js';
import { inventoryCommand } from './rewards/inventory.js';
import { achievementsCommand } from './rewards/achievements.js';
import { battlepassCommand } from './rewards/battlepass.js';
import { tokenLeaderboardCommand } from './rewards/tokenLeaderboard.js';

export const DEFAULT_COMMANDS = [
  pingCommand,
  helpCommand,
  botinfoCommand,
  serverinfoCommand,
  userinfoCommand,
  avatarCommand,
  roleinfoCommand,
  channelinfoCommand,
  pollCommand,
  suggestCommand,
  announceCommand,
  rankCommand,
  profileCommand,
  leaderboardCommand,
  statsCommand,
  eloCommand,
  xpCommand,
  matchResultCommand,
  matchHistoryCommand,
  compareCommand,
  rankListCommand,
  clanInfoCommand,
  rosterCommand,
  topWinsCommand,
  banCommand,
  unbanCommand,
  kickCommand,
  timeoutCommand,
  untimeoutCommand,
  warnCommand,
  warningsCommand,
  clearCommand,
  purgeCommand,
  slowmodeCommand,
  lockCommand,
  unlockCommand,
  nickCommand,
  roleCommand,
  modstatsCommand,
  giveawayCommand,
  eventCommand,
  ticketCommand,
  dailyCommand,
  walletCommand,
  streakCommand,
  rewardsCommand,
  missionsCommand,
  claimCommand,
  shopCommand,
  buyCommand,
  inventoryCommand,
  achievementsCommand,
  battlepassCommand,
  tokenLeaderboardCommand
];

/**
 * Assemble all registered slash command modules and validate unique names.
 */
export function buildCommandRegistry(commandList = DEFAULT_COMMANDS) {
  const byName = new Map();
  for (const cmd of commandList) {
    const json = cmd.data?.toJSON ? cmd.data.toJSON() : cmd.data;
    if (!json?.name || typeof cmd.execute !== 'function') {
      throw new Error('Invalid command module: expected { data, execute }.');
    }
    if (byName.has(json.name)) {
      throw new Error(`Duplicate slash command name detected: ${json.name}`);
    }
    byName.set(json.name, cmd);
  }
  return byName;
}

export function getCommandPayloads(registry = buildCommandRegistry()) {
  return [...registry.values()].map((cmd) => (cmd.data.toJSON ? cmd.data.toJSON() : cmd.data));
}
