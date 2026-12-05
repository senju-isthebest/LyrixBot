const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ChannelSelectMenuBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require('discord.js');
const { prayerDB } = require('../../utils/islamic/prayerManager');

const FOOTER_TEXT = process.env.FOOTER_TEXT || '✨ Lyrix Bot';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-islamic')
    .setDescription('⚙️ إعداد ميزات الإسلاميات (راديو، أذكار، أذان)')
    .addSubcommand(s => s.setName('radio').setDescription('📻 إعداد قناة الراديو الصوتية'))
    .addSubcommand(s => s.setName('azkar').setDescription('🤲 إعداد قناة الأذكار التلقائية'))
    .addSubcommand(s => s.setName('prayer').setDescription('🕌 إعداد تنبيهات مواقيت الصلاة والأذان')),

  async execute(interaction, client) {
    if (!interaction.member.permissions.has('ManageChannels')) {
      return interaction.reply({ content: '❌ تحتاج صلاحية **إدارة القنوات**.', ephemeral: true });
    }

    const sub     = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const footer  = { text: FOOTER_TEXT };

    if (sub === 'radio') {
      const data = client.islamicDB.get(`${guildId}_radio`) || {};
      const embed = new EmbedBuilder()
        .setColor(0x1B6CA8)
        .setTitle('📻 إعداد قناة الراديو الصوتية')
        .setDescription(
          '> اختر القناة الصوتية التي سيبث فيها البوت القرآن الكريم.\n\n' +
          (data.channelId ? `✅ القناة الحالية: <#${data.channelId}>` : '⚠️ لم تُحدَّد قناة بعد.')
        )
        .setFooter(footer);
      const menu = new ChannelSelectMenuBuilder()
        .setCustomId('setup_islamic_radio_channel')
        .setPlaceholder('🎙️ اختر القناة الصوتية')
        .setChannelTypes(ChannelType.GuildVoice);
      if (data.channelId) menu.setDefaultChannels([data.channelId]);
      return interaction.reply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)], ephemeral: true });
    }

    if (sub === 'azkar') {
      const data = client.islamicDB.get(`${guildId}_azkar`) || {};
      const embed = new EmbedBuilder()
        .setColor(0x27AE60)
        .setTitle('🤲 إعداد قناة الأذكار')
        .setDescription(
          '> حدد القناة والتكرار والفئة.\n\n' +
          (data.channelId ? `✅ القناة: <#${data.channelId}>\n⏱️ كل **${data.intervalMinutes || 60}** دقيقة` : '⚠️ لم تُحدَّد قناة بعد.')
        )
        .setFooter(footer);

      const chanMenu = new ChannelSelectMenuBuilder()
        .setCustomId('setup_islamic_azkar_channel').setPlaceholder('📢 اختر القناة النصية')
        .setChannelTypes(ChannelType.GuildText);
      if (data.channelId) chanMenu.setDefaultChannels([data.channelId]);

      const intervalMenu = new StringSelectMenuBuilder()
        .setCustomId('setup_islamic_azkar_interval').setPlaceholder('⏱️ تكرار الإرسال')
        .addOptions([
          { label: 'كل 30 دقيقة', value: '30', default: data.intervalMinutes === 30 },
          { label: 'كل ساعة',     value: '60', default: !data.intervalMinutes || data.intervalMinutes === 60 },
          { label: 'كل ساعتين',   value: '120', default: data.intervalMinutes === 120 },
          { label: 'كل 4 ساعات',  value: '240', default: data.intervalMinutes === 240 },
          { label: 'كل 6 ساعات',  value: '360', default: data.intervalMinutes === 360 },
          { label: 'كل 12 ساعة',  value: '720', default: data.intervalMinutes === 720 },
        ]);

      const catMenu = new StringSelectMenuBuilder()
        .setCustomId('setup_islamic_azkar_category').setPlaceholder('🗂️ نوع الأذكار')
        .addOptions([
          { label: 'الكل',                 value: 'all',                                   default: !data.category || data.category === 'all' },
          { label: '🌅 أذكار الصباح',      value: 'أذكار الصباح',                          default: data.category === 'أذكار الصباح' },
          { label: '🌆 أذكار المساء',      value: 'أذكار المساء',                          default: data.category === 'أذكار المساء' },
          { label: '🌙 أذكار النوم',       value: 'أذكار النوم',                           default: data.category === 'أذكار النوم' },
          { label: '☀️ أذكار الاستيقاظ',  value: 'أذكار الاستيقاظ من النوم',              default: data.category === 'أذكار الاستيقاظ من النوم' },
          { label: '🕌 أذكار بعد الصلاة', value: 'الأذكار بعد السلام من الصلاة',          default: data.category === 'الأذكار بعد السلام من الصلاة' },
          { label: '🙏 الاستغفار',         value: 'الاستغفار و التوبة',                    default: data.category === 'الاستغفار و التوبة' },
        ]);

      const toggleBtn = new ButtonBuilder()
        .setCustomId('islamic_toggle_azkar')
        .setLabel(data.enabled ? 'إيقاف الأذكار ⏹️' : 'تفعيل الأذكار ▶️')
        .setStyle(data.enabled ? ButtonStyle.Danger : ButtonStyle.Success);

      return interaction.reply({
        embeds: [embed],
        components: [
          new ActionRowBuilder().addComponents(chanMenu),
          new ActionRowBuilder().addComponents(intervalMenu),
          new ActionRowBuilder().addComponents(catMenu),
          new ActionRowBuilder().addComponents(toggleBtn),
        ],
        ephemeral: true,
      });
    }

    if (sub === 'prayer') {
      const data = client.islamicDB.get(`${guildId}_prayer`) || {};
      const embed = new EmbedBuilder()
        .setColor(0x8E44AD)
        .setTitle('🕌 إعداد مواقيت الصلاة والأذان')
        .setDescription(
          '> حدد القناة والدولة والمدينة لتلقي تنبيهات الأذان.\n\n' +
          (data.channelId ? `✅ القناة: <#${data.channelId}>\n📍 المدينة: **${data.cityAr || 'غير محددة'}**` : '⚠️ لم تُحدَّد قناة بعد.')
        )
        .setFooter(footer);

      const chanMenu = new ChannelSelectMenuBuilder()
        .setCustomId('setup_islamic_prayer_channel').setPlaceholder('📢 اختر قناة الأذان')
        .setChannelTypes(ChannelType.GuildText);
      if (data.channelId) chanMenu.setDefaultChannels([data.channelId]);

      const countryMenu = new StringSelectMenuBuilder()
        .setCustomId('setup_islamic_prayer_country').setPlaceholder('🌍 اختر الدولة')
        .addOptions(Object.entries(prayerDB).slice(0, 25).map(([key, val]) => ({
          label: `${val.flag} ${key}`, value: key, default: data.country === key,
        })));

      const toggleBtn = new ButtonBuilder()
        .setCustomId('islamic_toggle_prayer')
        .setLabel(data.enabled ? 'إيقاف الأذان ⏹️' : 'تفعيل الأذان ▶️')
        .setStyle(data.enabled ? ButtonStyle.Danger : ButtonStyle.Success);

      return interaction.reply({
        embeds: [embed],
        components: [
          new ActionRowBuilder().addComponents(chanMenu),
          new ActionRowBuilder().addComponents(countryMenu),
          new ActionRowBuilder().addComponents(toggleBtn),
        ],
        ephemeral: true,
      });
    }
  },
};
