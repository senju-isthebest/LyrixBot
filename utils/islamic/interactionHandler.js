const joinAndPlay          = require('./joinAndPlay');
const { buildRadioEmbed }  = require('./radioEmbed');
const { scheduleAzkar, buildAzkarEmbed, getNextZekr } = require('./azkarManager');
const { schedulePrayer, buildPrayerEmbed, getPrayerTimes, prayerDB } = require('./prayerManager');
const {
  EmbedBuilder, ActionRowBuilder, ChannelSelectMenuBuilder,
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ChannelType,
} = require('discord.js');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const FOOTER_ICON = process.env.FOOTER_ICON || null;

async function handleIslamicInteraction(interaction, client) {
  const id      = interaction.customId;
  const guildId = interaction.guildId;

  if (id.startsWith('islamic_radio_select_')) {
    const url  = interaction.values[0];
    let data   = client.islamicDB.get(`${guildId}_radio`) || {};
    if (!data.channelId) return interaction.reply({ content: '⚠️ استخدم `/setup-islamic` → راديو أولاً.', ephemeral: true });
    await interaction.deferUpdate().catch(() => {});

    const conn = await joinAndPlay(client, data.channelId, interaction.guild, url, true);
    if (conn === null)         return interaction.followUp({ content: '❌ القناة الصوتية غير موجودة.', ephemeral: true });
    if (conn === 'cantConnect') return interaction.followUp({ content: '❌ لا أملك صلاحية الانضمام.', ephemeral: true });

    client.Radio.set(guildId, conn);
    data = { ...data, url, enabled: true };
    client.islamicDB.set(`${guildId}_radio`, data);

    const panel = buildRadioEmbed(client, data);
    // Save panel ref
    const msg = await interaction.editReply(panel).catch(() => null);
    if (msg) client.islamicDB.set(`${guildId}_radio`, { ...data, panelChannelId: interaction.channelId, panelMessageId: msg.id });
    return;
  }

  if (id === 'islamic_radio_toggle') {
    const data = client.islamicDB.get(`${guildId}_radio`) || {};
    await interaction.deferUpdate().catch(() => {});
    if (data.enabled) {
      const conn = client.Radio.get(guildId);
      if (conn) { try { conn.destroy(); } catch (_) {} }
      client.Radio.delete(guildId);
      client.islamicDB.set(`${guildId}_radio`, { ...data, enabled: false });
    } else {
      if (!data.url) return interaction.followUp({ content: '⚠️ اختر محطة أولاً.', ephemeral: true });
      const conn = await joinAndPlay(client, data.channelId, interaction.guild, data.url);
      if (conn && conn !== 'cantConnect') {
        client.Radio.set(guildId, conn);
        client.islamicDB.set(`${guildId}_radio`, { ...data, enabled: true });
      }
    }
    const newData = client.islamicDB.get(`${guildId}_radio`);
    return interaction.editReply(buildRadioEmbed(client, newData)).catch(() => {});
  }

  if (id === 'islamic_radio_refresh') {
    const data = client.islamicDB.get(`${guildId}_radio`) || {};
    return interaction.update(buildRadioEmbed(client, data));
  }

  if (id === 'islamic_radio_status') {
    const RadioChannels = require('./RadioChannels');
    const data    = client.islamicDB.get(`${guildId}_radio`) || {};
    const isConn  = client.Radio.has(guildId);
    const station = RadioChannels.find(r => r.value === data.url);
    const footer  = { text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) };
    const embed = new EmbedBuilder()
      .setColor(isConn ? 0x2ECC71 : 0xED4245)
      .setTitle('📻 حالة الراديو')
      .addFields(
        { name: '🔌 الاتصال', value: isConn ? '`متصل 🟢`' : '`غير متصل 🔴`', inline: true },
        { name: '🔊 الحالة',  value: data.enabled ? '`تشغيل ▶️`' : '`إيقاف ⏹️`', inline: true },
        { name: '📻 المحطة',  value: station ? `\`${station.name}\`` : '`غير محددة`', inline: false },
        { name: '📡 القناة',  value: data.channelId ? `<#${data.channelId}>` : '`غير محددة`', inline: true },
      )
      .setThumbnail(station?.img || client.user.displayAvatarURL())
      .setFooter(footer);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (id === 'setup_islamic_radio_channel') {
    const channelId = interaction.values[0];
    const data      = client.islamicDB.get(`${guildId}_radio`) || {};
    client.islamicDB.set(`${guildId}_radio`, { ...data, guildId, channelId, enabled: false });
    const footer = { text: FOOTER_TEXT, ...(FOOTER_ICON ? { iconURL: FOOTER_ICON } : {}) };
    const embed = new EmbedBuilder()
      .setColor(0x2ECC71)
      .setDescription(`✅ تم تحديد القناة الصوتية: <#${channelId}>\n\nاستخدم \`/radio\` لفتح لوحة التحكم!`)
      .setFooter(footer);
    return interaction.update({ embeds: [embed], components: [] });
  }

  if (id === 'setup_islamic_azkar_channel') {
    const channelId = interaction.values[0];
    const data      = client.islamicDB.get(`${guildId}_azkar`) || {};
    client.islamicDB.set(`${guildId}_azkar`, { ...data, guildId, channelId });
    return interaction.reply({ content: `✅ قناة الأذكار: <#${channelId}>`, ephemeral: true });
  }

  if (id === 'setup_islamic_azkar_interval') {
    const minutes = parseInt(interaction.values[0]);
    const data    = client.islamicDB.get(`${guildId}_azkar`) || {};
    client.islamicDB.set(`${guildId}_azkar`, { ...data, guildId, intervalMinutes: minutes });
    return interaction.reply({ content: `✅ سيُرسَل ذكر كل **${minutes}** دقيقة.`, ephemeral: true });
  }

  if (id === 'setup_islamic_azkar_category') {
    const category = interaction.values[0];
    const data     = client.islamicDB.get(`${guildId}_azkar`) || {};
    client.islamicDB.set(`${guildId}_azkar`, { ...data, guildId, category });
    return interaction.reply({ content: `✅ الفئة: **${category === 'all' ? 'الكل' : category}**`, ephemeral: true });
  }

  if (id === 'islamic_toggle_azkar') {
    const data     = client.islamicDB.get(`${guildId}_azkar`) || {};
    if (!data.channelId) return interaction.reply({ content: '⚠️ حدد قناة الأذكار أولاً.', ephemeral: true });
    const newState = !data.enabled;
    client.islamicDB.set(`${guildId}_azkar`, { ...data, enabled: newState });
    if (newState) {
      await scheduleAzkar(client, interaction.guild, { ...data, enabled: true });
      return interaction.reply({ content: '✅ تم تفعيل الأذكار التلقائية!', ephemeral: true });
    } else {
      if (client.Azkar.has(guildId)) { clearInterval(client.Azkar.get(guildId)); client.Azkar.delete(guildId); }
      return interaction.reply({ content: '⏹️ تم إيقاف الأذكار.', ephemeral: true });
    }
  }

  if (id === 'setup_islamic_prayer_channel') {
    const channelId = interaction.values[0];
    const data      = client.islamicDB.get(`${guildId}_prayer`) || {};
    client.islamicDB.set(`${guildId}_prayer`, { ...data, guildId, channelId });
    return interaction.reply({ content: `✅ قناة الأذان: <#${channelId}>`, ephemeral: true });
  }

  if (id === 'setup_islamic_prayer_country') {
    const country     = interaction.values[0];
    const countryData = prayerDB[country];
    if (!countryData) return interaction.reply({ content: '❌ دولة غير صالحة.', ephemeral: true });
    const data = client.islamicDB.get(`${guildId}_prayer`) || {};
    client.islamicDB.set(`${guildId}_prayer`, { ...data, guildId, country, flag: countryData.flag });

    const cityOptions = countryData.cities.slice(0, 25).map(c => ({
      label: `${countryData.flag} ${c.city_ar}`, value: c.city, description: c.city,
    }));
    const citySelect = new StringSelectMenuBuilder()
      .setCustomId('setup_islamic_prayer_city')
      .setPlaceholder(`🏙️ اختر المدينة في ${country}`)
      .addOptions(cityOptions);
    return interaction.update({
      content: `✅ **${countryData.flag} ${country}** — اختر المدينة:`,
      components: [new ActionRowBuilder().addComponents(citySelect)],
      embeds: [],
    });
  }

  if (id === 'setup_islamic_prayer_city') {
    const cityName    = interaction.values[0];
    const data        = client.islamicDB.get(`${guildId}_prayer`) || {};
    const countryData = prayerDB[data.country];
    if (!countryData) return interaction.reply({ content: '❌ اختر الدولة أولاً.', ephemeral: true });
    const cityData = countryData.cities.find(c => c.city === cityName);
    if (!cityData) return interaction.reply({ content: '❌ مدينة غير صالحة.', ephemeral: true });

    const updated = { ...data, lat: cityData.latitude, lng: cityData.longitude, timezone: cityData.timezone, cityAr: cityData.city_ar };
    client.islamicDB.set(`${guildId}_prayer`, updated);

    const times = getPrayerTimes(cityData.latitude, cityData.longitude, cityData.timezone);
    const embed = buildPrayerEmbed(client, times, cityData.city_ar, countryData.flag, guildId);
    return interaction.update({ content: `✅ تم تحديد **${countryData.flag} ${cityData.city_ar}**`, embeds: [embed], components: [] });
  }

  if (id === 'islamic_toggle_prayer') {
    const data = client.islamicDB.get(`${guildId}_prayer`) || {};
    if (!data.channelId) return interaction.reply({ content: '⚠️ حدد قناة الأذان أولاً.', ephemeral: true });
    if (!data.lat)       return interaction.reply({ content: '⚠️ حدد المدينة أولاً.', ephemeral: true });
    const newState = !data.enabled;
    client.islamicDB.set(`${guildId}_prayer`, { ...data, enabled: newState });
    if (newState) {
      schedulePrayer(client, interaction.guild, { ...data, enabled: true });
      return interaction.reply({ content: '✅ تم تفعيل تنبيهات الأذان!', ephemeral: true });
    } else {
      const jobs = client.PrayerJobs.get(guildId);
      if (jobs) { Object.values(jobs).forEach(j => j?.cancel?.()); client.PrayerJobs.delete(guildId); }
      return interaction.reply({ content: '⏹️ تم إيقاف تنبيهات الأذان.', ephemeral: true });
    }
  }
}

module.exports = { handleIslamicInteraction };
