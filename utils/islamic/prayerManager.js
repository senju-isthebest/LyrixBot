const schedule  = require('node-schedule');
const moment    = require('moment-timezone');
const { Adhan } = require('adhan');
const { EmbedBuilder } = require('discord.js');
const prayerDB  = require('./prayer.json');
const { applyGuildBranding } = require('../guildBranding');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const FOOTER_ICON = process.env.FOOTER_ICON || null;
const SUPPORT_URL = process.env.SUPPORT_URL || undefined;

const PRAYERS = {
  fajr:    { ar: 'الفجر',  emoji: '🌄', adhan: true  },
  sunrise: { ar: 'الشروق', emoji: '🌅', adhan: false },
  dhuhr:   { ar: 'الظهر',  emoji: '☀️', adhan: true  },
  asr:     { ar: 'العصر',  emoji: '🌤️', adhan: true  },
  maghrib: { ar: 'المغرب', emoji: '🌇', adhan: true  },
  isha:    { ar: 'العشاء', emoji: '🌃', adhan: true  },
};

function getPrayerTimes(lat, lng, timezone) {
  const coords = new Adhan.Coordinates(lat, lng);
  const params = Adhan.CalculationMethod.MuslimWorldLeague();
  params.madhab = Adhan.Madhab.Hanafi;
  const times = new Adhan.PrayerTimes(coords, new Date(), params);
  return {
    fajr:    moment(times.fajr).tz(timezone),
    sunrise: moment(times.sunrise).tz(timezone),
    dhuhr:   moment(times.dhuhr).tz(timezone),
    asr:     moment(times.asr).tz(timezone),
    maghrib: moment(times.maghrib).tz(timezone),
    isha:    moment(times.isha).tz(timezone),
  };
}

function buildPrayerEmbed(client, times, cityAr, flag = '🕌', guildId = null) {
  const embed = new EmbedBuilder()
    .setColor(0x8E44AD)
    .setAuthor({ name: '🕌 مواقيت الصلاة', iconURL: client.user.displayAvatarURL({ size: 256 }), url: SUPPORT_URL })
    .setTitle(`${flag} مواقيت الصلاة — ${cityAr}`)
    .setDescription(`📅 **${moment().locale('ar').format('dddd, D MMMM YYYY')}**`)
    .addFields(Object.entries(times).map(([name, time]) => ({
      name:   `${PRAYERS[name].emoji} ${PRAYERS[name].ar}`,
      value:  `\`${time.format('hh:mm A')}\``,
      inline: true,
    })))
    .setTimestamp();
  return guildId
    ? applyGuildBranding(embed, guildId, { skipColor: true, footer: FOOTER_TEXT })
    : embed.setFooter({ text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) });
}

function buildAdhanEmbed(client, prayerName, cityAr, flag = '🕌', guildId = null) {
  const p = PRAYERS[prayerName];
  const embed = new EmbedBuilder()
    .setColor(0x8E44AD)
    .setAuthor({ name: '🕌 حان وقت الصلاة', iconURL: client.user.displayAvatarURL({ size: 256 }) })
    .setTitle(`${p.emoji} حان وقت صلاة ${p.ar}`)
    .setDescription(`> الآن في **${flag} ${cityAr}**\n\n> *اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ...*`)
    .setTimestamp();
  return guildId
    ? applyGuildBranding(embed, guildId, { skipColor: true, footer: FOOTER_TEXT })
    : embed.setFooter({ text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) });
}

function schedulePrayer(client, guild, data) {
  // Cancel old jobs
  const old = client.PrayerJobs.get(guild.id);
  if (old) { Object.values(old).forEach(j => j?.cancel?.()); client.PrayerJobs.delete(guild.id); }
  if (!data?.enabled || !data?.channelId || !data?.lat) return;

  const jobs = {};

  const scheduleDay = () => {
    const times = getPrayerTimes(data.lat, data.lng, data.timezone);
    for (const [name, time] of Object.entries(times)) {
      if (!PRAYERS[name].adhan) continue;
      const t = time.toDate();
      if (t < new Date()) continue;
      jobs[name] = schedule.scheduleJob(t, async () => {
        try {
          const fresh = client.islamicDB.get(`${guild.id}_prayer`);
          if (!fresh?.enabled || !fresh?.channelId) return;
          const ch = guild.channels.cache.get(fresh.channelId);
          if (!ch) return;
          await ch.send({ embeds: [buildAdhanEmbed(client, name, fresh.cityAr, fresh.flag, guild.id)] });
        } catch (e) { console.log(`[Prayer] ${guild.name}:`, e.message); }
      });
    }
    // Reschedule next day
    const midnight = moment().tz(data.timezone).add(1, 'day').startOf('day').toDate();
    jobs['_midnight'] = schedule.scheduleJob(midnight, () => scheduleDay());
  };

  scheduleDay();
  client.PrayerJobs.set(guild.id, jobs);
}

module.exports = { schedulePrayer, buildPrayerEmbed, buildAdhanEmbed, getPrayerTimes, prayerDB, PRAYERS };
