'use strict';

const MAX_CHANNEL_NAME_LENGTH = 100; // حد ديسكورد لاسم القناة

function computeStatValue(guild, statType) {
  if (statType === 'member_count') return guild.memberCount ?? 0;
  if (statType === 'boost_count') return guild.premiumSubscriptionCount ?? 0;
  if (statType === 'online_count') return Number.isFinite(guild.approximatePresenceCount) ? guild.approximatePresenceCount : null; // null = غير متاح (لا نكتب 0 مضلّلاً)
  return null;
}

function renderChannelName(template, value) {
  const rendered = String(template).replace(/\{count\}/g, String(value));
  return rendered.slice(0, MAX_CHANNEL_NAME_LENGTH);
}

function planStatChannelUpdate(row, guildLike) {
  const value = computeStatValue(guildLike, row.stat_type);
  if (value === null) return { needsUpdate: false, value: null, name: null }; // نوع غير معروف (بيانات قديمة/فاسدة)
  if (value === row.last_value) return { needsUpdate: false, value, name: null }; // لا تغيير = لا نستهلك ميزانية إعادة التسمية
  return { needsUpdate: true, value, name: renderChannelName(row.name_template, value) };
}

async function updateStatChannels(client, db = require('./database')) {
  const rows = db.getAllStatChannels();
  let updated = 0, skipped = 0, failed = 0;
  const presenceCache = new Map();

  for (const row of rows) {
    try {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) { skipped++; continue; }
      const channel = guild.channels.cache.get(row.channel_id);
      if (!channel) { skipped++; continue; }

      let source = guild;
      if (row.stat_type === 'online_count') {
        if (!presenceCache.has(guild.id)) {
          // الجلب مرة واحدة لكل سيرفر بالدورة؛ فشله يعزل الصف فقط
          presenceCache.set(guild.id, client.guilds.fetch({ guild: guild.id, withCounts: true }).then(g => g.approximatePresenceCount, () => null));
        }
        source = { approximatePresenceCount: await presenceCache.get(guild.id) };
      }
      const plan = planStatChannelUpdate(row, source);
      if (!plan.needsUpdate) { skipped++; continue; }

      await channel.setName(plan.name);
      db.updateStatChannelLastValue(row.id, plan.value);
      updated++;
    } catch (err) {
      failed++;
      console.error(`[StatChannels] فشل تحديث قناة ${row.channel_id} (سيرفر ${row.guild_id}):`, err.message || err);
    }
  }
  return { updated, skipped, failed, total: rows.length };
}

module.exports = {
  STAT_CHANNEL_TYPES: ['member_count', 'boost_count', 'online_count'],
  MAX_CHANNEL_NAME_LENGTH,
  computeStatValue, renderChannelName, planStatChannelUpdate, updateStatChannels,
};
