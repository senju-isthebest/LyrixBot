const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { parseDurationToMs } = require('../utils/timeParser');
const { createGiveaway, setGiveawayMessage, getGiveaway, getGiveawayEntryCount } = require('../utils/database');
const { buildGiveawayButton, buildGiveawayEmbed, endGiveaway } = require('../utils/giveawayHandler');
const { getConfig } = require('../utils/configResolver');

function canHostGiveaway(member) {
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const hostRoleIds = getConfig(member.guild.id, 'GIVEAWAY_HOST_ROLE_IDS') || [];
  if (hostRoleIds.length === 0) return false;
  return member.roles.cache.some(r => hostRoleIds.includes(r.id));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('🎉 إدارة المسابقات')
    .addSubcommand(sc =>
      sc.setName('start').setDescription('ابدأ مسابقة جديدة')
        .addStringOption(o => o.setName('prize').setDescription('الجائزة').setRequired(true))
        .addStringOption(o => o.setName('duration').setDescription('المدة (مثال: 1h, 3d, 30m)').setRequired(true))
        .addIntegerOption(o => o.setName('winners').setDescription('عدد الفائزين').setMinValue(1).setMaxValue(20).setRequired(false))
        .addRoleOption(o => o.setName('required_role').setDescription('رتبة مطلوبة للدخول').setRequired(false))
        .addIntegerOption(o => o.setName('min_points').setDescription('حد أدنى من النقاط للدخول').setMinValue(1).setMaxValue(1000000).setRequired(false)),
    )
    .addSubcommand(sc =>
      sc.setName('end').setDescription('أنهِ مسابقة قبل موعدها')
        .addIntegerOption(o => o.setName('id').setDescription('رقم المسابقة').setRequired(true)),
    )
    .addSubcommand(sc =>
      sc.setName('reroll').setDescription('اختر فائزين جدد لمسابقة منتهية')
        .addIntegerOption(o => o.setName('id').setDescription('رقم المسابقة').setRequired(true)),
    ),

  async execute(interaction) {
    if (!canHostGiveaway(interaction.member)) {
      return interaction.reply({ content: '❌ ما عندك صلاحية إدارة المسابقات.', ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'start') {
      const prize = interaction.options.getString('prize').trim().slice(0, 200);
      const durationStr = interaction.options.getString('duration');
      const winnerCount = interaction.options.getInteger('winners') || 1;

      const durationMs = parseDurationToMs(durationStr);
      if (!durationMs) {
        return interaction.reply({ content: '❌ صيغة المدة غير صحيحة. أمثلة: `30m`, `12h`, `3d`', ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });

      const endsAt = Date.now() + durationMs;
      const giveawayId = createGiveaway(interaction.guildId, interaction.channel.id, prize, winnerCount, interaction.user.id, endsAt, {
        reqRoleId: interaction.options.getRole('required_role')?.id || null,
        minPoints: interaction.options.getInteger('min_points') || null,
      });
      const giveaway = getGiveaway(giveawayId);

      const embed = buildGiveawayEmbed(giveaway, 0);
      const button = buildGiveawayButton(giveawayId, false, interaction);
      const msg = await interaction.channel.send({ embeds: [embed], components: [button] });
      setGiveawayMessage(giveawayId, msg.id);

      await interaction.editReply({ content: `✅ بدأت المسابقة #${giveawayId}!` });
      return;
    }

    if (sub === 'end') {
      const id = interaction.options.getInteger('id');
      const giveaway = getGiveaway(id);
      if (!giveaway || giveaway.guild_id !== interaction.guildId) {
        return interaction.reply({ content: '❌ ما لقيت مسابقة بهذا الرقم.', ephemeral: true });
      }
      if (giveaway.status !== 'active') return interaction.reply({ content: '⚠️ هذي المسابقة منتهية بالفعل.', ephemeral: true });

      await interaction.deferReply({ ephemeral: true });
      await endGiveaway(interaction.client, giveaway);
      return interaction.editReply({ content: `✅ تم إنهاء المسابقة #${id}.` });
    }

    if (sub === 'reroll') {
      const id = interaction.options.getInteger('id');
      const giveaway = getGiveaway(id);
      if (!giveaway || giveaway.guild_id !== interaction.guildId) {
        return interaction.reply({ content: '❌ ما لقيت مسابقة بهذا الرقم.', ephemeral: true });
      }
      if (giveaway.status !== 'ended') return interaction.reply({ content: '⚠️ لازم المسابقة تكون منتهية أولاً عشان تعيد السحب.', ephemeral: true });

      await interaction.deferReply({ ephemeral: true });
      const winners = await endGiveaway(interaction.client, giveaway, true, interaction.user.id);
      return interaction.editReply({ content: winners === null ? `⚠️ إعادة سحب أخرى جارية لمسابقة #${id}.` : `✅ تم إعادة سحب الفائزين لمسابقة #${id}.` });
    }
  },
};
