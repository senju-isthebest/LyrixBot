const { EmbedBuilder } = require('discord.js');
const { getDueAnnouncements, markAnnouncementSent, rescheduleAnnouncement } = require('./database');
const { applyGuildBranding } = require('./guildBranding');

function nextOccurrence(sendAtIso, rule) {
  const d = new Date(sendAtIso);
  if (rule === 'daily') d.setDate(d.getDate() + 1);
  else if (rule === 'weekly') d.setDate(d.getDate() + 7);
  else if (rule === 'monthly') d.setMonth(d.getMonth() + 1);
  else return null;
  return d.toISOString();
}

async function checkDueAnnouncements(client) {
  const due = getDueAnnouncements(new Date().toISOString());
  if (due.length === 0) return;

  for (const ann of due) {
    try {
      const guild = client.guilds.cache.get(ann.guild_id);
      const channel = guild?.channels.cache.get(ann.channel_id);

      if (channel) {
        const embed = new EmbedBuilder()
          .setColor(parseInt(ann.color || '5865F2', 16))
          .setDescription(ann.description)
          .setTimestamp();
        if (ann.title) embed.setTitle(ann.title);
        applyGuildBranding(embed, ann.guild_id, { skipColor: true });

        await channel.send({ embeds: [embed] }).catch(() => {});
      }

      if (ann.repeat_rule) {
        const next = nextOccurrence(ann.send_at, ann.repeat_rule);
        if (next) rescheduleAnnouncement(ann.id, next);
        else markAnnouncementSent(ann.id);
      } else {
        markAnnouncementSent(ann.id);
      }
    } catch (err) {
      console.error('[ScheduledAnnouncement]', err.message);
      markAnnouncementSent(ann.id); // نمنع تكرار المحاولة الفاشلة كل دقيقة
    }
  }
}

module.exports = { checkDueAnnouncements };
