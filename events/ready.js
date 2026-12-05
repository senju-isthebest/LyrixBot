const { EmbedBuilder }      = require('discord.js');
const { startVoiceTracker } = require('../utils/voiceTracker');
const { voiceUsers }        = require('../utils/voiceTracker');
const { getUser }           = require('../utils/database');
const { runJob, checkStalledJobs } = require('../utils/jobHealth');
const { checkDueTempBans }    = require('../utils/tempBanHandler');
const { checkInactiveTickets } = require('../utils/ticketInactivity');
const { checkSlaBreaches } = require('../utils/ticketSla');
const { processModActionQueue } = require('../utils/modActionQueue');
const { processTicketActionQueue } = require('../utils/ticketActionQueue');
const { runWeeklyDigest } = require('../utils/weeklyDigest');
const { archiveOldNotifications } = require('../utils/database');
const { OWNER_IDS }         = require('../utils/config');
const { hasAllowedRole }    = require('../utils/checkAdminUser');
const { restoreActiveBonus } = require('../utils/bonusManager');
const { attachClient, reportError, getLastError } = require('../utils/errorReporter');
const { validateTierOrder } = require('../utils/promotionChecker');
const { startDashboardBridge } = require('../utils/dashboardBridge');
const { checkDueGiveaways } = require('../utils/giveawayHandler');
const { checkDuePolls } = require('../utils/pollHandler');
const { checkBirthdaysToday } = require('../utils/birthdayHandler');
const { checkDueTempRoles } = require('../utils/tempRoleHandler');
const { checkDueReminders } = require('../utils/reminderHandler');
const { checkDueAnnouncements } = require('../utils/scheduledAnnouncementHandler');
const { createSnapshot } = require('../utils/serverBackup');
const { checkDueRssFeeds } = require('../utils/rssRelay');
const { checkTwitchStreams } = require('../utils/streamWatcher');
const { rotateBotStatus } = require('../utils/statusRotation');
const { cacheAllGuildInvites } = require('../utils/inviteTracker');

const tDB                   = require('../utils/tracking/trackingDB');
const { runRecovery }       = require('../utils/tracking/recoveryHandler');
const dmLogger              = require('../utils/tracking/dmLogger');
const { resolveMonitorChannelId } = require('../utils/monitorChannel');

const joinAndPlay           = require('../utils/islamic/joinAndPlay');
const { buildRadioEmbed }   = require('../utils/islamic/radioEmbed');
const { scheduleAzkar }     = require('../utils/islamic/azkarManager');
const { schedulePrayer }    = require('../utils/islamic/prayerManager');

const fs   = require('fs');
const path = require('path');

const SAVE_FILE          = path.join(__dirname, '../statusMessage.json');

module.exports = {
  name: 'ready',
  once: true,

  async execute(client) {
    console.log(`✅ البوت شغّال: ${client.user.tag}`);
    attachClient(client);
    validateTierOrder(client);
    startDashboardBridge(client, voiceUsers);
    restoreActiveBonus();

    setInterval(() => {
      runJob('GiveawayCheck', client, () => checkDueGiveaways(client));
    }, 30_000);

    setInterval(() => {
      runJob('PollCheck', client, () => checkDuePolls(client));
    }, 30_000);

    setInterval(() => {
      runJob('TempRoleCheck', client, () => checkDueTempRoles(client));
    }, 60_000);

    setInterval(() => {
      runJob('ModActionQueue', client, () => processModActionQueue(client));
    }, 5_000);

    setInterval(() => {
      runJob('TicketActionQueue', client, () => processTicketActionQueue(client));
    }, 5_000);

    setInterval(() => {
      runJob('TempBanCheck', client, () => checkDueTempBans(client));
    }, 60_000);

    setInterval(() => {
      runJob('TicketInactivityCheck', client, () => checkInactiveTickets(client));
    }, 600_000);

    setInterval(() => {
      runJob('TicketSlaCheck', client, () => checkSlaBreaches(client));
    }, 120_000);

    setInterval(() => {
      runJob('WeeklyDigest', client, () => runWeeklyDigest(client));
    }, 3_600_000);

    setInterval(() => {
      runJob('NotificationArchive', client, () => archiveOldNotifications());
    }, 86_400_000);

    setInterval(() => {
      runJob('ReminderCheck', client, () => checkDueReminders(client));
    }, 60_000);

    setInterval(() => {
      runJob('AnnouncementCheck', client, () => checkDueAnnouncements(client));
    }, 60_000);

    setInterval(() => {
      runJob('AutoBackup', client, async () => {
        for (const guild of client.guilds.cache.values()) {
          await createSnapshot(guild, 'تلقائي يومي', client.user.id).catch(err => {
            throw new Error(`[${guild.id}] ${err.message}`);
          });
        }
      });
    }, 24 * 60 * 60 * 1000);

    setInterval(() => {
      runJob('RSSRelay', client, () => checkDueRssFeeds(client));
    }, 5 * 60 * 1000);

    setInterval(() => {
      runJob('StatChannels', client, async () => {
        const { updateStatChannels } = require('../utils/statChannels');
        await updateStatChannels(client);
      });
    }, 10 * 60 * 1000);

    setInterval(() => {
      runJob('StreamWatcher', client, () => checkTwitchStreams(client));
    }, 3 * 60 * 1000);

    setInterval(() => {
      runJob('AutomationDelayed', client, () => require('../utils/automationEngine').processDueDelayed(client));
    }, 30_000);

    setInterval(() => {
      runJob('NotificationDigest', client, () => require('../utils/notificationDigest').runNotificationDigests(client));
    }, 60 * 60_000);

    setInterval(() => {
      try { checkStalledJobs(client); } catch (e) { console.error('[StallWatchdog]', e.message || e); }
    }, 2 * 60_000);

    rotateBotStatus(client);
    setInterval(() => {
      runJob('StatusRotation', client, () => rotateBotStatus(client));
    }, 20_000);

    runJob('BirthdayCheck', client, () => checkBirthdaysToday(client)); // فحص فوري عند الإقلاع
    setInterval(() => {
      runJob('BirthdayCheck', client, () => checkBirthdaysToday(client));
    }, 60 * 60_000);

    setInterval(() => {
      runJob('DataRetentionCleanup', client, async () => {
        const { getGuildsWithRetentionEnabled, purgeOldRecords } = require('../utils/database');
        for (const { guildId, days } of getGuildsWithRetentionEnabled()) {
          const result = purgeOldRecords(guildId, days);
          if (result.warnings || result.modCases || result.auditLog) {
            console.log(`[DataRetentionCleanup:${guildId}] حذف ${result.warnings} تحذير، ${result.modCases} حالة إشراف، ${result.auditLog} سجل تدقيق (أقدم من ${days} يوم)`);
          }
        }
      });
    }, 24 * 60 * 60 * 1000);

    cacheAllGuildInvites(client).then(() => {
      console.log(`[InviteTracker] Cached invites for ${client.inviteCache?.size || 0} guild(s).`);
    }).catch(err => console.error('[InviteTracker] Initial cache failed:', err.message));

    for (const guild of client.guilds.cache.values()) {
      for (const [, channel] of guild.channels.cache) {
        if (!channel.isVoiceBased()) continue;
        for (const [, member] of channel.members) {
          if (member.user.bot) continue;
          if (!hasAllowedRole(member)) continue;
          getUser(member.id, guild.id);
          voiceUsers.set(member.id, { guildId: guild.id });
        }
      }
    }
    startVoiceTracker(client);

    tDB.pruneOldMessages();
    console.log('[Tracking] Dedup table pruned.');

    const totalUsers = client.guilds.cache.reduce((a, b) => a + b.memberCount, 0);
    dmLogger.logBotStarted(client, {
      guilds:     client.guilds.cache.size,
      users:      totalUsers,
      radioCount: client.Radio.size,
    });

    runRecovery(client).then(() => {
      const lastOnline = tDB.getLastOnline();
      dmLogger.logLiveReady(client, { lastOnline });
    }).catch(err => {
      console.error('[Recovery] Unhandled error:', err);
    });

    const startTime = Date.now();

    function getUptime() {
      const ms = Date.now() - startTime;
      const h  = Math.floor(ms / 3600000);
      const m  = Math.floor((ms % 3600000) / 60000);
      return `${h}س ${m}د`;
    }

    function getPingStatus(ping) {
      if (ping < 100) return ['مستقر', '🟢', 'Green'];
      if (ping < 180) return ['جيد',   '🟡', 'Yellow'];
      return              ['ضغط',    '🔴', 'Red'];
    }

    function loadSavedMsg() {
      try { return JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')); } catch { return null; }
    }
    function saveMsgRef(data) { fs.writeFileSync(SAVE_FILE, JSON.stringify(data, null, 2)); }

    let statusMessage = null;
    try {
      const MONITOR_CHANNEL_ID = resolveMonitorChannelId(process.env, loadSavedMsg());
      const channel = MONITOR_CHANNEL_ID ? await client.channels.fetch(MONITOR_CHANNEL_ID).catch(() => null) : null;
      if (channel) {
        const saved = loadSavedMsg();
        if (saved?.messageId) {
          statusMessage = await channel.messages.fetch(saved.messageId).catch(() => null);
        }
        if (!statusMessage) {
          statusMessage = await channel.send('⏳ تشغيل البوت...');
          saveMsgRef({ channelId: MONITOR_CHANNEL_ID, messageId: statusMessage.id });
        }
      }
    } catch (e) { console.log('[Monitor]', e.message); }

    setInterval(async () => {
      if (!statusMessage) return;
      try {
        const ping = client.ws.ping;
        const [statusText, statusEmoji, color] = getPingStatus(ping);
        const radioCount = client.Radio.size;
        const azkarCount = client.Azkar.size;
        const lastOnline = tDB.getLastOnline();
        const recoveryTs = lastOnline
          ? `<t:${Math.floor(lastOnline / 1000)}:R>`
          : '`قيد التشغيل...`';

        const lastErr = getLastError();
        const lastErrorLine = lastErr
          ? `🐞 آخر خطأ: \`${lastErr.context}\` — ${lastErr.message.slice(0, 80)} (<t:${Math.floor(new Date(lastErr.at).getTime() / 1000)}:R>)`
          : '🐞 آخر خطأ: لا يوجد';

        const embed = new EmbedBuilder()
          .setTitle('مراقبة حالة البوت 🤖')
          .setDescription([
            `${statusEmoji} الحالة: **${statusText}**`,
            `📶 البنق: **${ping}ms**`,
            `⏱️ آخر تحديث: <t:${Math.floor(Date.now() / 1000)}:R>`,
            `⏳ مدة التشغيل: **${getUptime()}**`,
            lastErrorLine,
            ``,
           ].join('\n'))
          .setColor(color)
          .setTimestamp();

        await statusMessage.edit({ embeds: [embed], content: '' });
      } catch (err) { console.log('[Monitor]', err.message); }
    }, 60_000);

    try { require('../utils/topgg').startTopggStats(client); } catch (err) { console.error('[Top.gg] تعذّر البدء:', err.message); }

    process.on('unhandledRejection', err => reportError('[Unhandled Rejection]', err, { critical: false }));
    process.on('uncaughtException',  err => reportError('[Uncaught Exception]',  err, { critical: true  }));
    client.on('error',               err => reportError('[Discord Client Error]', err, { critical: true }));

    let disconnectCount = 0;
    client.on('shardDisconnect', (event, shardId) => {
      disconnectCount++;
      reportError(`[Shard ${shardId} Disconnect]`, new Error(`رمز: ${event.code} — انقطاع رقم ${disconnectCount}`), {
        critical: disconnectCount >= 3, // أول انقطاع أو اثنين طبيعي جداً، تكرره هو المؤشر الحقيقي
      });
    });
    client.on('shardReconnecting', shardId => {
      console.log(`[Shard ${shardId}] يحاول إعادة الاتصال...`);
    });
    client.on('shardResume', shardId => {
      console.log(`[Shard ${shardId}] رجع يشتغل طبيعي.`);
      disconnectCount = 0;
    });

    setTimeout(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      try {
        const radioEntries  = Object.values(client.islamicDB.endsWith('_radio')  || {});
        const azkarEntries  = Object.values(client.islamicDB.endsWith('_azkar')  || {});
        const prayerEntries = Object.values(client.islamicDB.endsWith('_prayer') || {});

        for (let i = 0; i < radioEntries.length; i++) {
          const data = radioEntries[i];
          if (!data?.enabled || !data?.channelId || !data?.url) continue;
          await sleep(3000 * i);
          try {
            const guild = await client.guilds.fetch(data.guildId).catch(() => null);
            if (!guild) { client.islamicDB.delete(`${data.guildId}_radio`); continue; }
            const conn = await joinAndPlay(client, data.channelId, guild, data.url);
            if (!conn || conn === 'cantConnect') continue;
            client.Radio.set(guild.id, conn);
            if (data.panelChannelId && data.panelMessageId) {
              const ch  = guild.channels.cache.get(data.panelChannelId);
              const msg = await ch?.messages.fetch(data.panelMessageId).catch(() => null);
              if (msg) await msg.edit(buildRadioEmbed(client, data)).catch(() => {});
            }
          } catch (e) { console.log('[Ready] Radio restore:', e.message); }
        }

        for (const data of azkarEntries) {
          if (!data?.enabled) continue;
          const guild = await client.guilds.fetch(data.guildId).catch(() => null);
          if (!guild) { client.islamicDB.delete(`${data.guildId}_azkar`); continue; }
          await scheduleAzkar(client, guild, data);
        }

        for (const data of prayerEntries) {
          if (!data?.enabled) continue;
          const guild = await client.guilds.fetch(data.guildId).catch(() => null);
          if (!guild) { client.islamicDB.delete(`${data.guildId}_prayer`); continue; }
          schedulePrayer(client, guild, data);
        }

        console.log(`[Islamic] Restored: ${client.Radio.size} radio, ${client.Azkar.size} azkar, ${client.PrayerJobs.size} prayer`);
      } catch (e) { console.log('[Ready] Islamic restore error:', e.message); }
    }, 5000);
  },
};
