'use strict';

const FEATURE_PAGES = [
  {
    slug: 'moderation',
    navName: 'Moderation',
    title: 'Discord Moderation Bot: Ban, Warn, Cases & Appeals | LyrixBot',
    h1: 'Discord Moderation Bot',
    metaDescription: 'LyrixBot moderation for Discord: ban, kick, timeout, warn and purge with unified cases, private staff notes, a watchlist and ban appeal review.',
    intro: 'LyrixBot gives your Discord moderators the tools to act, record and review, from slash commands and a web dashboard with separate settings for every server.',
    groups: ['Moderation'],
    sections: [
      {
        heading: 'Act quickly',
        body: 'Handle problems directly from Discord.',
        items: [
          'Ban and unban accounts, or kick a member from the server.',
          'Put members in timeout and remove it when it is no longer needed.',
          'Give warnings and manage each member\'s warnings.',
          'Purge multiple messages from a channel at once.',
          'Manage temporary roles with /temprole.'
        ]
      },
      {
        heading: 'Keep a clear record',
        body: 'Staff can see what happened and why.',
        items: [
          'View and edit unified moderation cases with /case.',
          'Add private staff notes on a member that the member cannot see.',
          'Keep a watchlist of suspicious members.'
        ]
      },
      {
        heading: 'Review and recover',
        body: 'Tools for the situations that are harder to handle.',
        items: [
          'Review ban appeal requests with /appeal-review.',
          'Show the last deleted message in a channel with /snipe.',
          'Back up your server structure, roles and channels, for emergencies after vandalism (/server-backup).'
        ]
      }
    ]
  },
  {
    slug: 'tickets',
    navName: 'Tickets & Applications',
    title: 'Discord Ticket Bot & Application System | LyrixBot',
    h1: 'Discord Ticket Bot and Application System',
    metaDescription: 'Set up Discord support tickets with departments, staff access and canned replies, plus application forms with accept or reject results and a blacklist.',
    intro: 'Run support and recruitment from inside Discord: ticket panels with departments for your members, and application forms with clear results for your staff team.',
    groups: ['Tickets & Support', 'Applications'],
    sections: [
      {
        heading: 'Support tickets',
        body: 'Give members one clear place to ask for help.',
        items: [
          'Send a ticket panel so members can open tickets.',
          'Organise tickets into departments such as support, reports and partnerships.',
          'Manage each ticket with staff-only commands.',
          'Give individual members ticket staff access without needing a role.',
          'Speed up replies with canned responses using /tag.'
        ]
      },
      {
        heading: 'Applications',
        body: 'Collect and review staff applications without leaving Discord.',
        items: [
          'Send an application panel to the channel you choose.',
          'Open or close applications whenever you need.',
          'Accept or reject each application with /result.',
          'Publish a periodic announcement of newly accepted applicants who have not been announced yet.',
          'Keep a blacklist for the application system.'
        ]
      },
      {
        heading: 'Suggestions',
        body: 'Members can submit suggestions to improve the server with /suggest, and staff manage them with /suggestion.',
        items: []
      }
    ]
  },
  {
    slug: 'staff-management',
    navName: 'Staff Management',
    title: 'Discord Staff Management Bot: Points & Absence | LyrixBot',
    h1: 'Discord Staff Management Bot',
    metaDescription: 'Track staff absence, promotion requests and points in Discord with seasonal leaderboards and temporary multipliers using LyrixBot.',
    intro: 'LyrixBot includes tools built for the people who run your server: track absence, handle promotions and reward activity with staff points.',
    groups: ['Staff Management', 'Staff Points'],
    sections: [
      {
        heading: 'Absence and promotions',
        body: 'Keep your staff team organised.',
        items: [
          'Track staff absence with the absence system.',
          'Let eligible staff members request a promotion.',
          'Demote a staff member by one rank with /demote.'
        ]
      },
      {
        heading: 'Points and leaderboards',
        body: 'Measure staff activity with points.',
        items: [
          'Add, remove, set or fully reset a staff member\'s points.',
          'View your points or another staff member\'s points and profile.',
          'See a ranking of all staff members by points.',
          'Run seasons with seasonal leaderboards.'
        ]
      },
      {
        heading: 'Temporary multipliers',
        body: 'Boost points for a limited time.',
        items: [
          'Enable or schedule a temporary points multiplier.',
          'Check the status of the current multiplier.',
          'Stop it immediately when needed.'
        ]
      }
    ]
  },
  {
    slug: 'quran',
    navName: 'Quran & Islamic Tools',
    title: 'Quran Bot for Discord: Recitation & Prayer Times | LyrixBot',
    h1: 'Discord Quran Bot and Islamic Tools',
    metaDescription: 'LyrixBot Islamic tools for Discord: Quran recitation by famous reciters, verses with tafsir, prayer times for any city, azkar, adhan and a Quran radio.',
    intro: 'Bring Quran recitation, tafsir, prayer times and daily reminders to your Discord community with LyrixBot\'s Islamic tools.',
    groups: ['Islamic & Quran'],
    sections: [
      {
        heading: 'Quran recitation',
        body: 'Listen together in a voice channel.',
        items: [
          'Play a surah in the voice of a well-known reciter.',
          'Browse the list of available reciters with their details.',
          'Manage a recitation queue and skip to the next surah.',
          'Stop the recitation and leave the voice channel when you are done.',
          'Open a control panel for Quran radio.'
        ]
      },
      {
        heading: 'Read and understand',
        body: 'Show a Quran verse together with its tafsir using /quran.',
        items: []
      },
      {
        heading: 'Daily practice',
        body: 'Small reminders for your community.',
        items: [
          'Show a random dhikr or supplication.',
          'Show prayer times for any city.',
          'Set up radio, azkar and adhan for your server with /setup-islamic.'
        ]
      }
    ]
  },
  {
    slug: 'protection',
    navName: 'AutoMod & Protection',
    title: 'Discord AutoMod & Anti-Raid Protection Bot | LyrixBot',
    h1: 'Discord AutoMod and Anti-Raid Protection',
    metaDescription: 'Protect your Discord server with LyrixBot: native AutoMod panel, custom AutoMod rules, anti-raid join monitoring, a watchlist, ban appeals and an audit log.',
    intro: 'Keep your community safe with protection tools you manage from the LyrixBot web dashboard, with separate settings for every server.',
    groups: [],
    sections: [
      {
        heading: 'AutoMod',
        body: 'Work with Discord\'s official AutoMod and add your own rules on top.',
        items: [
          'Manage Discord\'s native AutoMod from a dedicated dashboard panel.',
          'Add custom AutoMod rules as an extra layer on top of Discord\'s AutoMod.',
          'Custom rules plug into the bot\'s warnings, timeouts and moderation log.',
          'Automate slowmode from the Slowmode Automation page.'
        ]
      },
      {
        heading: 'Anti-raid',
        body: 'Detect raids that come from outside your server.',
        items: [
          'Monitor how fast new members join to detect bot and fake-account raids.',
          'Keep a watchlist of suspicious members.'
        ]
      },
      {
        heading: 'Accountability and recovery',
        body: 'See what happened and recover when something goes wrong.',
        items: [
          'Review ban appeals from the dashboard.',
          'Track moderation cases and moderation actions.',
          'Browse an audit log of staff activity.',
          'Back up your server structure, roles and channels, for emergencies after vandalism.'
        ]
      }
    ]
  },
  {
    slug: 'automation',
    navName: 'Automation',
    title: 'Discord Welcome & Announcement Bot: Automation | LyrixBot',
    h1: 'Discord Automation: Welcome Messages, Announcements and More',
    metaDescription: 'Automate your Discord server with LyrixBot: welcome and leave messages, scheduled announcements, auto-responders, custom commands, RSS relay and analytics.',
    intro: 'Let LyrixBot handle the repetitive work: greet new members, post on a schedule and keep your community informed, all configured from the web dashboard.',
    groups: [],
    sections: [
      {
        heading: 'Greet members',
        body: 'Welcome people when they arrive and say goodbye when they leave.',
        items: [
          'Send a welcome message and a leave message.',
          'Personalise messages with variables for the member mention, username, server name and member count.'
        ]
      },
      {
        heading: 'Scheduled and automatic posts',
        body: 'Publish without doing it by hand.',
        items: [
          'Schedule an embed announcement for a set time, with optional daily, weekly or monthly repeats.',
          'Relay new items from any RSS or Atom feed, including a YouTube channel feed.',
          'Set up stream notifications.',
          'Keep sticky messages in your channels.'
        ]
      },
      {
        heading: 'Auto-replies and custom commands',
        body: 'Answer common questions automatically.',
        items: [
          'Create auto-responders that reply automatically with /autoresponder.',
          'Add custom commands for your own server.',
          'Build automations from the Automations page.'
        ]
      },
      {
        heading: 'Know your server',
        body: 'Understand how your community is doing.',
        items: [
          'See an analytics overview of server health over the last 30 days.',
          'Show live stat channels.'
        ]
      }
    ]
  },
  {
    slug: 'community',
    navName: 'Community Tools',
    title: 'Discord Giveaway, Poll & Community Bot | LyrixBot',
    h1: 'Discord Community Tools: Giveaways, Polls and More',
    metaDescription: 'LyrixBot community tools for Discord: giveaways, polls, reaction roles, birthdays, anonymous confessions, reminders, AFK status and a verification gate.',
    intro: 'Give your members more to do together with community commands built into LyrixBot.',
    groups: ['Community Tools'],
    sections: [
      {
        heading: 'Events and feedback',
        body: 'Run activities and hear from your members.',
        items: [
          'Manage giveaways with /giveaway.',
          'Create a poll with /poll.',
          'Let members submit suggestions to improve the server with /suggest.',
          'Let members send anonymous confessions to the server with /confess.'
        ]
      },
      {
        heading: 'Roles and onboarding',
        body: 'Help new members get started.',
        items: [
          'Manage reaction roles.',
          'Set up a verification gate for new members with /setup-verification.'
        ]
      },
      {
        heading: 'Everyday helpers',
        body: 'Small commands members use all the time.',
        items: [
          'Set your status to AFK; the bot replies automatically to anyone who mentions you.',
          'Have the bot remind you of something after a set time.',
          'View invite counts.',
          'Set up automatic replies with /autoresponder.'
        ]
      }
    ]
  },
  {
    slug: 'rewards',
    navName: 'Rewards & Progress',
    title: 'Discord Rewards Bot: Quests, Shop & Redeem Codes | LyrixBot',
    h1: 'Discord Rewards: Daily Rewards, Quests and a Server Shop',
    metaDescription: 'Reward activity in Discord with LyrixBot: daily rewards with streaks, daily quests, achievements, rank cards, level roles, a server shop and redeem codes.',
    intro: 'Give members goals to work towards with rewards and progress tracking built into LyrixBot.',
    groups: ['Rewards & Progress'],
    sections: [
      {
        heading: 'Daily progress',
        body: 'Reasons to come back every day.',
        items: [
          'Claim a daily reward and keep your streak.',
          'Track your progress on daily quests.',
          'View your achievements or another member\'s.'
        ]
      },
      {
        heading: 'Recognition',
        body: 'Show progress and hand out roles automatically.',
        items: [
          'Show a visual rank card.',
          'Grant automatic reward roles when members reach set points with /levelroles.'
        ]
      },
      {
        heading: 'Spend and redeem',
        body: 'Turn progress into something members can use.',
        items: [
          'Browse the server shop.',
          'Redeem a points code with /redeem.',
          'Staff manage redeem codes with /redeem-admin.'
        ]
      }
    ]
  }
];

module.exports = { FEATURE_PAGES };
