const { EmbedBuilder } = require('discord.js');
const { sendModLog } = require('../utils/moderation');
const { logEvent } = require('../utils/auditLogger');
const { recordDeletedMessage } = require('../utils/snipeCache');
const { COLOR_ERROR } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  name: 'messageDelete',

  async execute(message) {
    try {
      recordDeletedMessage(message);

      if (!message.guild || message.author?.bot) return;
      if (!message.content && message.attachments?.size === 0) return; // رسالة فاضية (لا محتوى بالكاش)

      const embed = new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle('🗑️ رسالة محذوفة')
        .addFields(
          { name: 'العضو', value: `${message.author ? `${message.author}` : 'غير معروف'}`, inline: true },
          { name: 'القناة', value: `<#${message.channel.id}>`, inline: true },
        )
        .setTimestamp();

      if (message.content) embed.addFields({ name: 'المحتوى', value: message.content.slice(0, 1000) });
      if (message.attachments?.size > 0) {
        embed.addFields({ name: 'مرفقات', value: [...message.attachments.values()].map(a => a.name).join(', ').slice(0, 500) });
      }

      applyGuildBranding(embed, message.guild.id, { fallbackColor: COLOR_ERROR });

      await sendModLog(message.guild, embed);

      logEvent(message.guild, 'message_delete', {
        actorId: message.author?.id,
        targetId: message.author?.id,
        description: `رسالة لـ ${message.author ? `<@${message.author.id}>` : 'مستخدم غير معروف'} انحذفت في <#${message.channel.id}>`,
        fields: message.content ? [{ name: 'المحتوى', value: message.content.slice(0, 1000) }] : [],
      });
    } catch (err) {
      console.error('[ModLog:messageDelete]', err.message);
    }
  },
};
