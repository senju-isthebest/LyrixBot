const { EmbedBuilder } = require('discord.js');
const { getDueReminders, markReminderFired } = require('./database');
const { COLOR_PRIMARY } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

async function checkDueReminders(client) {
  const due = getDueReminders(new Date().toISOString());
  if (due.length === 0) return;

  for (const reminder of due) {
    markReminderFired(reminder.id); // نعلّمه أول شيء لتفادي إرسال مكرر لو صار خطأ بالمنتصف

    try {
      const user = await client.users.fetch(reminder.user_id).catch(() => null);
      if (!user) continue;

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle('⏰ تذكير!')
        .setDescription(reminder.message)
        .setFooter({ text: `طلبته منذ ${Math.round((Date.now() - new Date(reminder.created_at).getTime()) / 60000)} دقيقة` });

      let sent = false;
      if (reminder.channel_id) {
        const guild = client.guilds.cache.get(reminder.guild_id);
        const channel = guild?.channels.cache.get(reminder.channel_id);
        if (channel) {
          applyGuildBranding(embed, reminder.guild_id, { fallbackColor: COLOR_PRIMARY });
          await channel.send({ content: `${user}`, embeds: [embed] }).catch(() => {});
          sent = true;
        }
      }
      if (!sent) {
        await user.send({ embeds: [embed] }).catch(() => {});
      }
    } catch (err) {
      console.error('[ReminderCheck]', err.message);
    }
  }
}

module.exports = { checkDueReminders };
