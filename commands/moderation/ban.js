const { SlashCommandBuilder } = require('discord.js');
const { botT } = require('../../utils/botI18n');
const { isBanModerator, banUser, clampReason } = require('../../utils/moderation');
const { parseDurationToMs } = require('../../utils/timeParser');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('🔨 حظر عضو من السيرفر')
    .addUserOption(o => o.setName('member').setDescription('العضو (أو ID)').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب').setRequired(false))
    .addStringOption(o => o.setName('duration').setDescription('حظر مؤقت: مثال 7d أو 12h أو 2w (بدونها = دائم)').setRequired(false))
    .addIntegerOption(o => o.setName('delete_days').setDescription('حذف رسائله لآخر كم يوم (0-7)').setMinValue(0).setMaxValue(7).setRequired(false)),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    if (!isBanModerator(interaction.member)) {
      return interaction.reply({ content: t('mod.noPermission'), ephemeral: true });
    }

    const target = interaction.options.getUser('member');
    const reason = interaction.options.getString('reason') || t('mod.reasonUnspecified');
    const deleteDays = interaction.options.getInteger('delete_days') || 0;

    if (target.id === interaction.user.id) return interaction.reply({ content: t('mod.cannotBanSelf'), ephemeral: true });

    const durationInput = interaction.options.getString('duration');
    let durationMs = null;
    if (durationInput) {
      durationMs = parseDurationToMs(durationInput);
      if (!durationMs) return interaction.reply({ content: t('mod.invalidDuration'), ephemeral: true });
    }

    await interaction.deferReply();
    const result = await banUser(interaction.guild, target, interaction.user, reason, deleteDays, durationMs);
    if (!result.ok) return interaction.editReply({ content: result.error });

    const tempLine = result.expiresAt
      ? `\n${t('mod.tempBanLine', { when: `<t:${Math.floor(result.expiresAt / 1000)}:R>` })}${result.tempBanRecorded ? '' : `\n${t('mod.tempBanNotRecorded')}`}`
      : '';
    await interaction.editReply({ content: `🔨 ${t('mod.banned', { case: result.caseNumber, user: target.tag })}\n${t('mod.reasonLine', { reason: clampReason(reason) })}${tempLine}` });
  },
};
