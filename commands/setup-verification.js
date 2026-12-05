const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getVerificationSettings, setVerificationSettings } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-verification')
    .setDescription('✅ إعداد بوابة التوثيق (Verification Gate) للأعضاء الجدد')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(o => o.setName('channel').setDescription('القناة اللي تُنشر فيها بوابة التوثيق').setRequired(true))
    .addRoleOption(o => o.setName('verified_role').setDescription('الرتبة اللي تُعطى بعد التوثيق').setRequired(true))
    .addRoleOption(o => o.setName('unverified_role').setDescription('رتبة "غير موثّق" تُزال عند التوثيق (اختياري)').setRequired(false))
    .addIntegerOption(o => o.setName('min_account_age_hours').setDescription('أقل عمر حساب مقبول بالساعات (اختياري، 0 = بدون شرط)').setRequired(false)),

  async execute(interaction) {
    const channel = interaction.options.getChannel('channel');
    const verifiedRole = interaction.options.getRole('verified_role');
    const unverifiedRole = interaction.options.getRole('unverified_role');
    const minAge = interaction.options.getInteger('min_account_age_hours') || 0;

    if (verifiedRole.position >= interaction.guild.members.me.roles.highest.position) {
      return interaction.reply({ content: '❌ رتبة "الموثّق" أعلى من رتبة البوت — لازم أرفع رتبة البوت فوقها.', ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setTitle('✅ التوثيق مطلوب')
      .setDescription('اضغط الزر بالأسفل للتوثيق والوصول لباقي السيرفر ✅');
    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PRIMARY });

    const button = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('verify_click').setLabel('✅ توثيق').setStyle(ButtonStyle.Success),
    );

    const msg = await channel.send({ embeds: [embed], components: [button] }).catch(() => null);
    if (!msg) return interaction.reply({ content: '❌ ما قدرت أنشر الرسالة — تأكد من صلاحيات البوت بالقناة.', ephemeral: true });

    setVerificationSettings(interaction.guild.id, {
      enabled: true,
      channelId: channel.id,
      messageId: msg.id,
      verifiedRoleId: verifiedRole.id,
      unverifiedRoleId: unverifiedRole?.id || null,
      minAccountAgeHours: minAge,
    });

    await interaction.reply({ content: `✅ تم إعداد بوابة التوثيق في ${channel}!`, ephemeral: true });
  },
};
