const { EmbedBuilder } = require('discord.js');
const { sendModLog } = require('../utils/moderation');
const { logEvent } = require('../utils/auditLogger');
const { COLOR_ORANGE } = require('../utils/config');
const { applyGuildBranding } = require('../utils/guildBranding');

module.exports = {
  name: 'messageUpdate',

  async execute(oldMessage, newMessage) {
    try {
      if (!newMessage.guild || newMessage.author?.bot) return;
      if (oldMessage.content === newMessage.content) return; // تعديل غير نصي (embed تلقائي مثلاً)
      if (!oldMessage.content && !newMessage.content) return;

      const embed = new EmbedBuilder()
        .setColor(COLOR_ORANGE)
        .setTitle('✏️ رسالة مُعدّلة')
        .addFields(
          { name: 'العضو', value: `${newMessage.author}`, inline: true },
          { name: 'القناة', value: `<#${newMessage.channel.id}>`, inline: true },
          { name: 'قبل', value: (oldMessage.content || '—').slice(0, 500) },
          { name: 'بعد', value: (newMessage.content || '—').slice(0, 500) },
        )
        .setURL(newMessage.url)
        .setTimestamp();

      applyGuildBranding(embed, newMessage.guild.id, { fallbackColor: COLOR_ORANGE });

      await sendModLog(newMessage.guild, embed);

      logEvent(newMessage.guild, 'message_edit', {
        actorId: newMessage.author.id,
        targetId: newMessage.author.id,
        description: `[رسالة معدّلة](${newMessage.url}) لـ <@${newMessage.author.id}> في <#${newMessage.channel.id}>`,
        fields: [
          { name: 'قبل', value: (oldMessage.content || '—').slice(0, 500) },
          { name: 'بعد', value: (newMessage.content || '—').slice(0, 500) },
        ],
      });
    } catch (err) {
      console.error('[ModLog:messageUpdate]', err.message);
    }
  },
};
