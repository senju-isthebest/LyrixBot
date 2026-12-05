const { EmbedBuilder } = require('discord.js');
const { getWeeklyDigestStats, claimWeeklyDigest, releaseWeeklyDigest, addNotification } = require('./database');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');
const { logError } = require('./errorTracking');

const isEnabled = (v) => v === true || v === 'true' || v === 1 || v === '1';
const SNOWFLAKE = /^\d{17,20}$/;
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtStamp = (d) => `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

function startOfWeek(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function digestWindows(now = new Date()) {
  const thisMonday = startOfWeek(now);
  const lastMonday = new Date(thisMonday); lastMonday.setDate(lastMonday.getDate() - 7);
  const prevMonday = new Date(lastMonday); prevMonday.setDate(prevMonday.getDate() - 7);
  return {
    weekKey: fmtDate(thisMonday),
    current: { from: fmtStamp(lastMonday), to: fmtStamp(thisMonday) },
    previous: { from: fmtStamp(prevMonday), to: fmtStamp(lastMonday) },
    label: `${fmtDate(lastMonday)} → ${fmtDate(new Date(thisMonday.getTime() - 86400000))}`,
  };
}

/** نسبة الاحتفاظ بمن انضمّ بالأسبوع (null لو ما انضمّ أحد). */
function retentionPct({ joinedMembers, earlyLeavers }) {
  if (!joinedMembers) return null;
  return Math.round(((joinedMembers - Math.min(earlyLeavers, joinedMembers)) / joinedMembers) * 100);
}

function delta(cur, prev) {
  const d = cur - prev;
  return d === 0 ? '＝' : d > 0 ? `▲${d}` : `▼${Math.abs(d)}`;
}

function buildDigest(guildId, now = new Date()) {
  const w = digestWindows(now);
  const cur = getWeeklyDigestStats(guildId, w.current.from, w.current.to);
  const prev = getWeeklyDigestStats(guildId, w.previous.from, w.previous.to);
  return { ...w, cur, prev, retention: retentionPct(cur), net: cur.joins - cur.leaves };
}

function renderLines(d) {
  const { cur, prev } = d;
  return [
    `👥 **الأعضاء:** انضمّ ${cur.joins} (${delta(cur.joins, prev.joins)}) · غادر ${cur.leaves} (${delta(cur.leaves, prev.leaves)}) · الصافي ${d.net >= 0 ? '+' : ''}${d.net}`,
    `🔁 **الاحتفاظ:** ${d.retention === null ? '—' : `${d.retention}% من المنضمّين الجدد لا يزالون بالسيرفر (غادر ${cur.earlyLeavers} من ${cur.joinedMembers} خلال الأسبوع نفسه)`}`,
    `💬 **الرسائل:** ${cur.messages} (${delta(cur.messages, prev.messages)}) · 🎙️ **دقائق الصوت:** ${cur.voiceMinutes} (${delta(cur.voiceMinutes, prev.voiceMinutes)})`,
    `🎫 **التذاكر:** فُتحت ${cur.ticketsOpened} (${delta(cur.ticketsOpened, prev.ticketsOpened)}) · أُغلقت ${cur.ticketsClosed}`,
    `🛡️ **قضايا الإشراف:** ${cur.modCases} (${delta(cur.modCases, prev.modCases)})`,
  ];
}

async function sendOne(guild, now) {
  const guildId = guild.id;
  const d = buildDigest(guildId, now);
  if (!claimWeeklyDigest(guildId, d.weekKey)) return false; // أُرسل لهذا الأسبوع/سبقنا حجز آخر
  const lines = renderLines(d);

  const channelId = String(getConfig(guildId, 'WEEKLY_DIGEST_CHANNEL_ID') || '');
  if (SNOWFLAKE.test(channelId)) {
    try {
      const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.()) throw new Error('digest channel not found in this guild');
      const embed = new EmbedBuilder().setTitle(`📰 ملخص الأسبوع — ${d.label}`).setDescription(lines.join('\n')).setTimestamp();
      applyGuildBranding(embed, guildId, { fallbackColor: 0x7f5af0 });
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (err) {
      releaseWeeklyDigest(guildId, d.weekKey);
      throw err;
    }
  }
  try {
    addNotification(guildId, null, `📰 ملخص الأسبوع — ${d.label}`, lines.join('\n').replace(/\*\*/g, ''), 'info');
  } catch (err) {
    logError('WeeklyDigestNotify', err, { guildId });
  }
  return true;
}

async function runWeeklyDigest(client, now = new Date()) {
  for (const guild of client.guilds.cache.values()) {
    if (!isEnabled(getConfig(guild.id, 'WEEKLY_DIGEST_ENABLED'))) continue;
    try {
      await sendOne(guild, now);
    } catch (err) {
      logError('WeeklyDigest', err, { guildId: guild.id }); // سيرفر واحد لا يوقف البقية
    }
  }
}

module.exports = { runWeeklyDigest, buildDigest, digestWindows, retentionPct };
