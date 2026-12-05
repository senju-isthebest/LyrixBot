'use strict';

const fs = require('fs');
const path = require('path');

const FALLBACK_DESCRIPTIONS = {
  // Moderation
  'appeal-review': 'Review ban appeal requests.',
  'ban': 'Ban a member from the server.',
  'case': 'View and edit unified moderation cases.',
  'kick': 'Kick a member from the server.',
  'note': 'Add private staff notes on a member, not visible to them.',
  'purge': 'Delete multiple messages from a channel at once.',
  'snipe': 'Show the last deleted message in this channel.',
  'temprole': 'Manage temporary roles.',
  'timeout': 'Put a member in timeout.',
  'unban': 'Unban an account.',
  'untimeout': 'Remove a timeout from a member.',
  'warn': 'Give a member a warning.',
  'warnings': 'Manage member warnings.',
  'watchlist': 'Watchlist for monitoring suspicious members.',

  // Tickets & Support
  'setup-ticket-departments': 'Manage ticket departments such as support, reports and partnerships.',
  'setup-tickets': 'Send the ticket panel for opening tickets.',
  'suggest': 'Submit a suggestion to improve the server.',
  'suggestion': 'Manage a suggestion.',
  'ticket': 'Manage the ticket, for ticket staff.',
  'ticketstaff': 'Manage ticket staff members with individual access, no role needed.',
  'tag': 'Canned responses to speed up replies in tickets.',

  // Applications
  'apply-blacklist': 'Manage the application system blacklist.',
  'apply-publish': 'Publish a periodic announcement of newly accepted applicants not yet announced.',
  'apply-toggle': 'Open or close applications.',
  'result': 'Accept or reject an application.',
  'setup-apply': 'Send the application panel to a specific channel.',

  // Staff Management
  'absence': 'Staff absence tracking system.',
  'demote': 'Demote a staff member by one rank.',
  'request-promotion': 'Request a promotion if you are eligible.',

  // Staff Points
  'addpoints': 'Add points to a staff member.',
  'removepoints': 'Remove points from a staff member.',
  'setpoints': 'Set a specific points value for a staff member.',
  'resetpoints': 'Fully reset a staff member\'s points.',
  'points': 'View your points or another staff member\'s points.',
  'points-bonus': 'Enable or schedule a temporary points multiplier.',
  'points-bonus-status': 'Show the status of the current points multiplier.',
  'points-bonus-stop': 'Stop the current points multiplier immediately.',
  'leaderboard': 'Ranking of all staff members by points.',
  'profile': 'View your profile or another staff member\'s profile.',
  'season': 'Manage seasons and seasonal leaderboards.',

  // Rewards & Progress
  'achievements': 'View your achievements or another member\'s.',
  'daily': 'Claim your daily reward and keep your streak.',
  'quests': 'Your progress on daily quests.',
  'rank': 'Your visual rank card.',
  'levelroles': 'Manage automatic reward roles granted when reaching set points.',
  'redeem': 'Redeem a points code.',
  'redeem-admin': 'Manage redeem codes.',
  'shop': 'Browse the server shop.',

  // Community Tools
  'afk': 'Set your status to AFK; the bot replies automatically to anyone who mentions you.',
  'autoresponder': 'Manage automatic replies.',
  'birthday': 'Your birthday.',
  'confess': 'Send an anonymous confession to the server.',
  'giveaway': 'Manage giveaways.',
  'invites': 'View invite counts.',
  'poll': 'Create a poll.',
  'reaction-roles': 'Manage reaction roles.',
  'remind': 'Have the bot remind you of something after a set time.',

  // Server Setup & Utilities
  'help': 'List of all bot commands.',
  'server-backup': 'Back up the server structure, roles and channels, for emergencies after vandalism.',
  'settings': 'Your personal settings with the bot.',
  'setup-verification': 'Set up a verification gate for new members.',
  'translate': 'Translate text.',

  // Islamic & Quran
  'azkar': 'Show a random dhikr or supplication.',
  'list-reciters': 'List all available reciters with their details.',
  'play-quran': 'Play a surah in the voice of a well-known reciter.',
  'prayer': 'Show prayer times for any city.',
  'quran': 'Show a Quran verse with its tafsir.',
  'quran-queue': 'Manage the recitation queue.',
  'quran-skip': 'Skip the current surah and move to the next one in the queue.',
  'quran-stop': 'Stop the recitation and leave the voice channel.',
  'radio': 'Open the Holy Quran radio control panel.',
  'setup-islamic': 'Set up Islamic features: radio, azkar and adhan.'
};

function loadLocaleDescriptions() {
  try {
    const file = path.join(__dirname, 'commandLocales', 'en.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = {};
    for (const [name, entry] of Object.entries(data)) {
      const text = entry && typeof entry.description === 'string' ? entry.description.trim() : '';
      if (text) out[name] = text;
    }
    return out;
  } catch {
    return {};
  }
}

const PUBLIC_COMMAND_DESCRIPTIONS = Object.assign({}, FALLBACK_DESCRIPTIONS, loadLocaleDescriptions());

module.exports = { PUBLIC_COMMAND_DESCRIPTIONS };
