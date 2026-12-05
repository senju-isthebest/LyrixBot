const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { botT } = require('../utils/botI18n');
const { createRedeemCode, getGuildRedeemCodes, deleteRedeemCode } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');

function generateCode() {
  return Array.from({ length: 10 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('redeem-admin')
    .setDescription('🎁 إدارة أكواد الاسترداد')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sc => sc
      .setName('create')
      .setDescription('إنشاء كود جديد')
      .addIntegerOption(o => o.setName('points').setDescription('عدد النقاط').setRequired(true))
      .addIntegerOption(o => o.setName('max_uses').setDescription('أقصى عدد استخدام (افتراضي 1)').setRequired(false))
      .addStringOption(o => o.setName('custom_code').setDescription('كود مخصص (اختياري، وإلا يُولّد تلقائياً)').setRequired(false))
      .addIntegerOption(o => o.setName('expires_in_days').setDescription('ينتهي بعد كم يوم (اختياري)').setRequired(false)))
    .addSubcommand(sc => sc
      .setName('list')
      .setDescription('عرض كل الأكواد'))
    .addSubcommand(sc => sc
      .setName('delete')
      .setDescription('حذف كود')
      .addStringOption(o => o.setName('code').setDescription('الكود').setRequired(true))),

  async execute(interaction) {
    const t = (key, vars) => botT(interaction, key, vars);
    const sub = interaction.options.getSubcommand();

    if (sub === 'create') {
      const points = interaction.options.getInteger('points');
      const maxUses = interaction.options.getInteger('max_uses') || 1;
      const customCode = interaction.options.getString('custom_code');
      const expiresInDays = interaction.options.getInteger('expires_in_days');

      const code = (customCode || generateCode()).toUpperCase();
      const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString() : null;

      createRedeemCode(interaction.guild.id, code, points, maxUses, expiresAt, interaction.user.id);
      return interaction.reply({
        content: t('redeemAdmin.created', { code, points, maxUses }) + (expiresAt ? `\n${t('redeemAdmin.expires', { when: `<t:${Math.floor(new Date(expiresAt).getTime() / 1000)}:R>` })}` : ''),
        ephemeral: true,
      });
    }

    if (sub === 'list') {
      const codes = getGuildRedeemCodes(interaction.guild.id);
      if (codes.length === 0) return interaction.reply({ content: t('redeemAdmin.none'), ephemeral: true });

      const embed = new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(t('redeemAdmin.title'))
        .setDescription(codes.map(c => `\`${c.code}\` — ${c.points} نقطة (${c.uses}/${c.max_uses} استُخدم)`).join('\n'));
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'delete') {
      const code = interaction.options.getString('code').toUpperCase();
      const codes = getGuildRedeemCodes(interaction.guild.id);
      const found = codes.find(c => c.code === code);
      const removed = found ? deleteRedeemCode(found.id, interaction.guild.id) : false;
      return interaction.reply({ content: removed ? t('redeemAdmin.deleted', { code }) : t('redeemAdmin.notFound'), ephemeral: true });
    }
  },
};
