const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const {
  getConfessionSettings, addConfession, setConfessionMessage, getLastConfessionTime, isFeatureEnabled,
} = require('../utils/database');
const { COLOR_PURPLE } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('confess')
    .setDescription('🤫 أرسل اعترافاً مجهول الهوية للسيرفر')
    .addStringOption(o => o.setName('message').setDescription('اعترافك').setRequired(true)),

  async execute(interaction) {
    if (!isFeatureEnabled(interaction.guild.id, 'confessions')) {
      return interaction.reply({ content: '🛠️ نظام الاعترافات معطّل مؤقتاً من الإدارة — جرب لاحقاً.', ephemeral: true });
    }
    const settings = getConfessionSettings(interaction.guild.id);
    if (!settings.enabled || !settings.channel_id) {
      return interaction.reply({ content: '❌ نظام الاعترافات غير مُفعّل حالياً بهذا السيرفر.', ephemeral: true });
    }

    const lastTime = getLastConfessionTime(interaction.guild.id, interaction.user.id);
    if (lastTime && settings.cooldown_seconds > 0) {
      const elapsed = (Date.now() - new Date(lastTime).getTime()) / 1000;
      const remaining = Math.ceil(settings.cooldown_seconds - elapsed);
      if (remaining > 0) {
        return interaction.reply({ content: `⏳ لازم تنتظر **${remaining}** ثانية قبل اعتراف جديد.`, ephemeral: true });
      }
    }

    const channel = interaction.guild.channels.cache.get(settings.channel_id);
    if (!channel) return interaction.reply({ content: '❌ قناة الاعترافات غير موجودة. راجع الإدارة.', ephemeral: true });

    const content = interaction.options.getString('message').slice(0, 1000);
    const confessionId = addConfession(interaction.guild.id, interaction.user.id, content);

    const embed = new EmbedBuilder()
      .setColor(COLOR_PURPLE || 0x9b59b6)
      .setTitle(`🤫 اعتراف مجهول #${confessionId}`)
      .setDescription(content)
      .setTimestamp();

    applyGuildBranding(embed, interaction.guild.id, { fallbackColor: COLOR_PURPLE || 0x9b59b6 });

    const msg = await channel.send({ embeds: [embed] }).catch(() => null);
    if (msg) setConfessionMessage(confessionId, msg.id);

    if (settings.mod_log_channel_id) {
      const logChannel = interaction.guild.channels.cache.get(settings.mod_log_channel_id);
      if (logChannel) {
        logChannel.send({
          content: `🔒 اعتراف #${confessionId} — بواسطة ${interaction.user} (<@${interaction.user.id}>)`,
        }).catch(() => {});
      }
    }

    await interaction.reply({ content: `✅ تم نشر اعترافك مجهول الهوية في ${channel}!`, ephemeral: true });
  },
};
