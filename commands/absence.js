const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const {
  setAbsence, endAbsence, getActiveAbsence, getAllActiveAbsences,
} = require('../utils/database');
const { hasAllowedRole, checkAllowedAdmin } = require('../utils/checkAdminUser');
const { COLOR_PRIMARY, COLOR_SUCCESS, COLOR_ERROR } = require('../utils/config');
const { botT } = require('../utils/botI18n');

function parseDurationDays(str) {
  const match = /^(\d+)\s*(يوم|أيام|d|days?)?$/i.exec(str.trim());
  return match ? parseInt(match[1], 10) : null;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absence')
    .setDescription('📋 نظام تتبع غياب الطاقم')
    .addSubcommand(sc =>
      sc.setName('set').setDescription('سجّل غيابك')
        .addStringOption(o => o.setName('duration').setDescription('عدد الأيام (مثال: 7)').setRequired(true))
        .addStringOption(o => o.setName('reason').setDescription('سبب الغياب').setRequired(false)),
    )
    .addSubcommand(sc => sc.setName('end').setDescription('أنهِ غيابك الحالي قبل الموعد'))
    .addSubcommand(sc => sc.setName('list').setDescription('عرض كل الأعضاء الغائبين حالياً'))
    .addSubcommand(sc =>
      sc.setName('status').setDescription('عرض حالة غياب عضو معيّن')
        .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const t = (key, vars) => botT(interaction, key, vars);

    if (sub === 'set') {
      if (!hasAllowedRole(interaction.member)) {
        return interaction.reply({ content: t('absence.staffOnly'), ephemeral: true });
      }
      const durationStr = interaction.options.getString('duration');
      const reason = interaction.options.getString('reason') || t('absence.unspecified');
      const days = parseDurationDays(durationStr);
      if (!days || days <= 0 || days > 90) {
        return interaction.reply({ content: t('absence.invalidDays'), ephemeral: true });
      }

      const endAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      setAbsence(interaction.user.id, interaction.guildId, reason, endAt);

      const endTs = Math.floor(new Date(endAt).getTime() / 1000);
      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('absence.setTitle'))
        .addFields(
          { name: t('absence.fieldReason'), value: reason, inline: true },
          { name: t('absence.fieldEnds'), value: `<t:${endTs}:F> (<t:${endTs}:R>)`, inline: true },
        );
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'end') {
      const ended = endAbsence(interaction.user.id, interaction.guildId);
      return interaction.reply({
        content: ended ? t('absence.ended') : t('absence.noneRegistered'),
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      if (!hasAllowedRole(interaction.member)) {
        return interaction.reply({ content: t('absence.staffOnly'), ephemeral: true });
      }
      const rows = getAllActiveAbsences(interaction.guildId);
      if (rows.length === 0) {
        return interaction.reply({ content: t('absence.listEmpty'), ephemeral: true });
      }
      const embed = new EmbedBuilder()
        .setTitle(t('absence.listTitle'))
        .setColor(COLOR_PRIMARY)
        .setDescription(rows.map((r, i) => {
          const endTs = r.end_at ? Math.floor(new Date(r.end_at).getTime() / 1000) : null;
          return `**${i + 1}.** <@${r.user_id}> — ${r.reason || t('absence.noReason')}${endTs ? ` (${t('absence.until')} <t:${endTs}:R>)` : ''}`;
        }).join('\n'))
        .setFooter({ text: t('absence.listFooter', { count: rows.length }) });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'status') {
      if (!hasAllowedRole(interaction.member)) {
        return interaction.reply({ content: t('absence.staffOnly'), ephemeral: true });
      }
      const target = interaction.options.getUser('member');
      const active = getActiveAbsence(target.id, interaction.guildId);
      if (!active) {
        return interaction.reply({ content: t('absence.notAbsent', { user: target }), ephemeral: true });
      }
      const endTs = active.end_at ? Math.floor(new Date(active.end_at).getTime() / 1000) : null;
      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('absence.statusTitle', { name: target.username }))
        .addFields(
          { name: t('absence.fieldReason'), value: active.reason || t('absence.noReason'), inline: true },
          { name: t('absence.fieldEnds'), value: endTs ? `<t:${endTs}:R>` : t('absence.unspecified'), inline: true },
        );
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
