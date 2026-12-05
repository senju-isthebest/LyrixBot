const tDB                       = require('./trackingDB');
const { processMessage, memberHasTrackedRole, resolveTrackingGuild } = require('./pointsEngine');
const { ALLOWED_ROLE_IDS }  = require('../config');
const { getConfig } = require('../configResolver');

const BATCH_DELAY_MS   = 250;
const FETCH_LIMIT      = 100;
const CHECKPOINT_EVERY = 200;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runManualRecovery(client, ownerUser, opts = {}) {
  const guild = resolveTrackingGuild(client);
  if (!guild) {
    await ownerUser.send('❌ ما لقيت سيرفر مثبّت فيه البوت يملك أي من القنوات المتتبَّعة (TRACKING_CHANNEL_IDS).');
    return;
  }

  const targetChannels = opts.channelIds?.length ? opts.channelIds : getConfig(guild.id, 'TRACKING_CHANNEL_IDS');
  const filterUsers    = opts.userIds?.length     ? new Set(opts.userIds) : null;
  const isDryRun       = opts.dryRun === true;
  const startTs        = Date.now();

  const { EmbedBuilder } = require('discord.js');

  await ownerUser.send({
    embeds: [new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('🔄 بدأ الاسترداد اليدوي')
      .setDescription([
        `📡 القنوات: **${targetChannels.length}** — ${targetChannels.map(id => `<#${id}>`).join(', ')}`,
        filterUsers ? `👤 المستخدمون: ${[...filterUsers].map(id => `<@${id}>`).join(', ')}` : '👥 جميع المستخدمين',
        opts.afterId  ? `🔖 بعد رسالة: \`${opts.afterId}\`` : '',
        opts.afterTs  ? `⏱️ بعد: <t:${Math.floor(opts.afterTs / 1000)}:F>` : '',
        isDryRun      ? '⚠️ **وضع التجربة — لن تُحفَظ أي بيانات**' : '',
      ].filter(Boolean).join('\n'))
      .setTimestamp()],
  }).catch(() => {});

  let totalProcessed = 0;
  let totalPoints    = 0;
  const channelSummaries = [];

  for (const channelId of targetChannels) {
    let chProcessed = 0;
    let chPoints    = 0;

    try {
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        await ownerUser.send(`⚠️ قناة \`${channelId}\` مش موجودة أو مش قناة نص.`).catch(() => {});
        continue;
      }

      await ownerUser.send(`📡 جاري فحص **#${channel.name}**...`).catch(() => {});

      // Determine cursor
      let cursor = opts.afterId || null;
      const tsFilter = opts.afterTs || null;

      let keepFetching = true;

      while (keepFetching) {
        const fetchOpts = { limit: FETCH_LIMIT };
        if (cursor) fetchOpts.after = cursor;

        let batch;
        try {
          batch = await channel.messages.fetch(fetchOpts);
        } catch (err) {
          await ownerUser.send(`❌ خطأ في جلب الرسائل من **#${channel.name}**: \`${err.message}\``).catch(() => {});
          break;
        }

        if (!batch.size) { keepFetching = false; break; }

        const sorted = [...batch.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);

        for (const msg of sorted) {
          // Timestamp filter
          if (tsFilter && msg.createdTimestamp <= tsFilter) continue;

          // Bot filter
          if (msg.author.bot) continue;

          // User filter
          if (filterUsers && !filterUsers.has(msg.author.id)) continue;

          // Dedup check (skip if already counted, unless dry run)
          if (!isDryRun && tDB.isCounted(msg.id)) continue;

          // Role filter
          let member = guild.members.cache.get(msg.author.id);
          if (!member) member = await guild.members.fetch(msg.author.id).catch(() => null);
          if (!member || !memberHasTrackedRole(member)) continue;

          // Process
          if (!isDryRun) {
            processMessage(msg.author.id, guild.id, 'manual-recovery');
            tDB.markCounted(msg.id);
          }

          chProcessed++;
          totalProcessed++;

          // Count points for summary (approximate for dry run)
          const { db } = require('../database');
          const row = db.prepare('SELECT message_count FROM users WHERE user_id = ? AND guild_id = ?').get(msg.author.id, guild.id);
          const msgCount = row ? row.message_count : 0;
          const { MESSAGES_PER_POINT } = require('../config');
          const wouldEarn = isDryRun
            ? (msgCount + chProcessed) % MESSAGES_PER_POINT === 0
            : false;
          if (wouldEarn) { chPoints++; totalPoints++; }

          // Checkpoint
          if (!isDryRun && chProcessed % CHECKPOINT_EVERY === 0) {
            tDB.setCheckpoint(channelId, msg.id);
            await ownerUser.send(
              `💾 Checkpoint: **#${channel.name}** — \`${chProcessed}\` رسالة، نقطة ID: \`${msg.id}\``
            ).catch(() => {});
          }
        }

        // Advance cursor
        cursor = sorted[sorted.length - 1].id;
        if (batch.size < FETCH_LIMIT) keepFetching = false;
        if (keepFetching) await sleep(BATCH_DELAY_MS);
      }

      channelSummaries.push({ channelId, name: channel.name, processed: chProcessed, points: chPoints });

    } catch (err) {
      await ownerUser.send(`❌ خطأ في **#${channelId}**: \`${err.message}\``).catch(() => {});
    }
  }

  if (!isDryRun && !opts.channelIds?.length && !filterUsers) {
    tDB.setLastOnline(Date.now());
  }

  const duration = ((Date.now() - startTs) / 1000).toFixed(1);
  const rows = channelSummaries.map(c =>
    `• **#${c.name}**: \`${c.processed}\` رسالة → \`${c.points}\` نقطة`
  ).join('\n');

  await ownerUser.send({
    embeds: [new EmbedBuilder()
      .setColor(isDryRun ? 0xFEE75C : 0x57F287)
      .setTitle(isDryRun ? '🔍 نتيجة الاسترداد التجريبي' : '✅ اكتمل الاسترداد اليدوي')
      .setDescription([
        `📊 إجمالي الرسائل: **${totalProcessed}**`,
        `⭐ إجمالي النقاط: **${totalPoints}**`,
        `⏱️ المدة: **${duration}s**`,
        isDryRun ? '\n⚠️ لم تُحفَظ أي بيانات (وضع التجربة)' : '',
        '\n**التفاصيل:**',
        rows || '`لم توجد رسائل جديدة`',
      ].filter(s => s !== '').join('\n'))
      .setTimestamp()],
  }).catch(() => {});
}

module.exports = { runManualRecovery };
