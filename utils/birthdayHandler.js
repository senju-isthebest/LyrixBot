const { EmbedBuilder } = require('discord.js');
const { getTodaysUnannouncedBirthdays, markBirthdayAnnounced, isFeatureEnabled } = require('./database');
const { BIRTHDAY_ROLE_ID, COLOR_GOLD } = require('./config');
const { getConfig } = require('./configResolver');
const { applyGuildBranding } = require('./guildBranding');

async function checkBirthdaysToday(client) {
  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const year = now.getFullYear();

  for (const [guildId, guild] of client.guilds.cache) {
    if (!isFeatureEnabled(guildId, 'birthdays')) continue;
    const birthdayChannelId = getConfig(guildId, 'BIRTHDAY_CHANNEL_ID');
    if (!birthdayChannelId) continue;

    const birthdays = getTodaysUnannouncedBirthdays(guildId, month, day, year);
    if (birthdays.length === 0) continue;

    const channel = guild.channels.cache.get(birthdayChannelId);
    if (!channel) continue;

    for (const bday of birthdays) {
      const member = await guild.members.fetch(bday.user_id).catch(() => null);
      if (!member) { markBirthdayAnnounced(bday.user_id, guildId, year); continue; }

      const age = bday.year ? year - bday.year : null;
      const embed = new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle('🎂 عيد ميلاد سعيد!')
        .setDescription(`اليوم عيد ميلاد ${member}! 🎉${age ? ` (${age} سنة)` : ''}\nكل عام وأنت بخير 🎈`)
        .setThumbnail(member.user.displayAvatarURL({ dynamic: true }))
        .setTimestamp();

      applyGuildBranding(embed, guildId, { fallbackColor: COLOR_GOLD });

      await channel.send({ content: `${member}`, embeds: [embed] }).catch(() => {});

      const birthdayRoleId = getConfig(guildId, 'BIRTHDAY_ROLE_ID') || BIRTHDAY_ROLE_ID;
      if (birthdayRoleId) {
        const role = guild.roles.cache.get(birthdayRoleId);
        if (role) await member.roles.add(role).catch(() => {});
      }

      markBirthdayAnnounced(bday.user_id, guildId, year);
    }
  }
}

module.exports = { checkBirthdaysToday };
