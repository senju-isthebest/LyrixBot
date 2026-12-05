const { Collection }              = require('discord.js');
const tDB                         = require('./trackingDB');
const { processMessage, memberHasTrackedRole, resolveTrackingGuild } = require('./pointsEngine');
const dmLogger                    = require('./dmLogger');
const { getConfig }                = require('../configResolver');

const CHECKPOINT_EVERY = 200;   // save a checkpoint every N processed messages
const BATCH_DELAY_MS   = 300;   // ms pause between pagination requests (rate-limit safe)
const FETCH_LIMIT      = 100;   // Discord max per fetch

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runRecovery(client) {
  const guild = resolveTrackingGuild(client);
  if (!guild) return;

  const trackingChannelIds = getConfig(guild.id, 'TRACKING_CHANNEL_IDS');

  const { db } = require('../database'); // استيراد الداتابيز الأساسية
  const recoveryStatusRow = db.prepare("SELECT value FROM islamic_settings WHERE key = 'auto_recovery_status'").get();
  const isRecoveryDisabled = recoveryStatusRow && JSON.parse(recoveryStatusRow.value) === 'disabled';

  if (isRecoveryDisabled) {
    console.log('[Recovery] ⚠️ التلقائي معطل حالياً من الإعدادات، تم إلغاء الفحص عند الإقلاع.');
    return; // إيقاف الريكوفري التلقائي فوراً وعدم إرسال أي DM للمالك
  }

  global.recoveryInProgress = true;
  global.shouldStopRecovery = false;

  const lastOnline = tDB.getLastOnline(); // null on first boot

  dmLogger.logRecoveryStarted(client, {
    channelIds: trackingChannelIds,
    lastOnline,
  });

  const summaryChannels = [];
  let totalProcessed    = 0;
  let totalPoints       = 0;
  const startTime       = Date.now();

  for (const channelId of trackingChannelIds) {
    // check kill‑switch before starting a new channel
    if (global.shouldStopRecovery) {
      console.log('[Recovery] ⛔ إشارة إيقاف تم استلامها، إلغاء باقي القنوات.');
      break;
    }

    let chProcessed = 0;
    let chPoints    = 0;

    try {
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        console.log(`[Recovery] Skipping unknown channel: ${channelId}`);
        continue;
      }

      console.log(`[Recovery] Scanning #${channel.name} …`);

      const checkpoint  = tDB.getCheckpoint(channelId); // messageId or null
      let   sinceId     = checkpoint || null;            // Discord `after` param
      let   sinceTs     = (!checkpoint && lastOnline) ? lastOnline : null;

      let keepFetching = true;
      let localSince   = sinceId; // cursor moves forward each batch

      fetchLoop:
      while (keepFetching) {
        // check kill‑switch before each fetch batch
        if (global.shouldStopRecovery) {
          console.log('[Recovery] ⛔ إشارة إيقاف أثناء التصفح، حفظ checkpoint...');
          break;
        }

        // Fetch up to 100 messages after the cursor
        const options = { limit: FETCH_LIMIT };
        if (localSince) options.after = localSince;

        /** @type {Collection<string, import('discord.js').Message>} */
        let batch;
        try {
          batch = await channel.messages.fetch(options);
        } catch (fetchErr) {
          console.error(`[Recovery] Fetch error in #${channel.name}:`, fetchErr.message);
          dmLogger.logRecoveryError(client, { channelId, error: fetchErr.message });
          break;
        }

        if (!batch.size) { keepFetching = false; break; }

        // Sort oldest-first so we process chronologically
        const sorted = [...batch.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);

        for (const msg of sorted) {
          if (global.shouldStopRecovery) {
            console.log('[Recovery] ⛔ إشارة إيقاف أثناء المعالجة، حفظ checkpoint...');
            break fetchLoop;
          }

          if (sinceTs && msg.createdTimestamp <= sinceTs) continue;

          if (msg.author.bot) continue;

          if (tDB.isCounted(msg.id)) continue;

          let member = guild.members.cache.get(msg.author.id);
          if (!member) {
            member = await guild.members.fetch(msg.author.id).catch(() => null);
          }
          if (!member || !memberHasTrackedRole(member)) continue;

          const earned = processMessage(msg.author.id, guild.id, 'recovery');
          tDB.markCounted(msg.id);

          chProcessed++;
          totalProcessed++;
          if (earned) { chPoints++; totalPoints++; }

          if (chProcessed % CHECKPOINT_EVERY === 0) {
            tDB.setCheckpoint(channelId, msg.id);
            dmLogger.logCheckpoint(client, {
              channelId,
              messageId:    msg.id,
              processed:    chProcessed,
              pointsAwarded: chPoints,
            });
            console.log(`[Recovery] Checkpoint saved @ ${msg.id} (${chProcessed} msgs, ${chPoints} pts)`);
          }
        }

        // Advance cursor to newest message in this batch
        const newestInBatch = sorted[sorted.length - 1];
        localSince          = newestInBatch.id;

        // If we got fewer than FETCH_LIMIT, we've reached the end
        if (batch.size < FETCH_LIMIT) keepFetching = false;

        // Small delay to stay comfortably within rate limits
        if (keepFetching) await sleep(BATCH_DELAY_MS);
      }

      if (localSince && localSince !== sinceId) {
        tDB.setCheckpoint(channelId, localSince);
      }

      summaryChannels.push({ channelId, processed: chProcessed, points: chPoints });
      console.log(`[Recovery] #${channel.name} done: ${chProcessed} msgs, ${chPoints} pts`);

    } catch (err) {
      console.error(`[Recovery] Fatal error on channel ${channelId}:`, err);
      dmLogger.logRecoveryError(client, { channelId, error: err.message });
    }
  }

  if (global.shouldStopRecovery) {
    tDB.disableAutoRecovery();

    const durationMs = Date.now() - startTime;
    dmLogger.logRecoveryComplete(client, {
      totalProcessed,
      totalPoints,
      durationMs,
      channels: summaryChannels,
      stopped: true,
    });
    console.log(`[Recovery] ⛔ Stopped by owner: ${totalProcessed} msgs, ${totalPoints} pts, ${(durationMs/1000).toFixed(1)}s`);
  } else {
    tDB.setLastOnline(Date.now());

    const durationMs = Date.now() - startTime;
    dmLogger.logRecoveryComplete(client, {
      totalProcessed,
      totalPoints,
      durationMs,
      channels: summaryChannels,
    });
    console.log(`[Recovery] ✅ Complete: ${totalProcessed} msgs, ${totalPoints} pts, ${(durationMs/1000).toFixed(1)}s`);
  }

  global.recoveryInProgress = false;
}

module.exports = { runRecovery };