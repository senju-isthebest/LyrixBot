const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getModCase, updateModCaseReason, getUserModCases, getRecentModCases } = require('../utils/database');
const { isModerator } = require('../utils/moderation');
const { COLOR_PRIMARY } = require('../utils/config');
const { botT } = require('../utils/botI18n');

const ACTION_EMOJI = { warn: '⚠️', timeout: '⏱️', kick: '👢', ban: '🔨', unban: '✅' };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('case')
    .setDescription('📋 عرض/تعديل قضايا الإشراف الموحّدة')
    .addSubcommand(sc => sc
      .setName('view')
      .setDescription('عرض قضية بحد ذاتها')
      .addIntegerOption(o => o.setName('number').setDescription('رقم القضية').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('reason')
      .setDescription('تعديل سبب قضية')
      .addIntegerOption(o => o.setName('number').setDescription('رقم القضية').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('السبب الجديد').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('history')
      .setDescription('عرض كل قضايا عضو معيّن')
      .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true)))
    .addSubcommand(sc => sc
      .setName('recent')
      .setDescription('آخر القضايا بالسيرفر')),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isModerator(interaction.member)) {
      return interaction.reply({ content: t('case.noPermission'), ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'view') {
      const number = interaction.options.getInteger('number');
      const modCase = getModCase(interaction.guild.id, number);
      if (!modCase) return interaction.reply({ content: t('case.notFound', { number }), ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(`${ACTION_EMOJI[modCase.action_type] || '📋'} Case #${modCase.case_number}`)
        .addFields(
          { name: t('case.fieldType'), value: modCase.action_type, inline: true },
          { name: t('case.fieldMember'), value: `<@${modCase.user_id}>`, inline: true },
          { name: t('case.fieldBy'), value: `<@${modCase.moderator_id}>`, inline: true },
          { name: t('case.fieldReason'), value: modCase.reason || t('case.reasonUnspecified') },
        )
        .setFooter({ text: modCase.created_at });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'reason') {
      const number = interaction.options.getInteger('number');
      const newReason = interaction.options.getString('reason');
      const updated = updateModCaseReason(interaction.guild.id, number, newReason);
      return interaction.reply({
        content: updated ? t('case.reasonUpdated', { number }) : t('case.notFound', { number }),
        ephemeral: true,
      });
    }

    if (sub === 'history') {
      const target = interaction.options.getUser('member');
      const cases = getUserModCases(interaction.guild.id, target.id, 20);
      if (cases.length === 0) return interaction.reply({ content: t('case.historyEmpty', { user: target }), ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('case.historyTitle', { tag: target.tag }))
        .setDescription(cases.map(c => `${ACTION_EMOJI[c.action_type] || '📋'} **#${c.case_number}** ${c.action_type} — ${c.reason || t('case.reasonNone')}`).join('\n'))
        .setFooter({ text: t('case.total', { count: cases.length }) });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'recent') {
      const cases = getRecentModCases(interaction.guild.id, 20);
      if (cases.length === 0) return interaction.reply({ content: t('case.recentEmpty'), ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('case.recentTitle'))
        .setDescription(cases.map(c => `${ACTION_EMOJI[c.action_type] || '📋'} **#${c.case_number}** ${c.action_type} — <@${c.user_id}>`).join('\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },
};
