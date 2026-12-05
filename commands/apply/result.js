const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const applyTypes = require('../../utils/applyTypes');
const { canDecideApplicationType } = require('../../utils/checkAdminUser');
const { getLatestPendingApplicationByType } = require('../../utils/database');
const { resolveApplicationDecision } = require('../../utils/applyHandler');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('result')
    .setDescription('✅ قبول أو رفض طلب تقديم')
    .addUserOption(o => o.setName('member').setDescription('العضو صاحب الطلب').setRequired(true))
    .addStringOption(o =>
      o.setName('type').setDescription('قسم التقديم').setRequired(true).setAutocomplete(true),
    )
    .addStringOption(o =>
      o.setName('decision').setDescription('النتيجة').setRequired(true)
        .addChoices(
          { name: 'قبول العضو', value: 'accept' },
          { name: 'رفض العضو', value: 'reject' },
        ),
    )
    .addStringOption(o => o.setName('reason').setDescription('سبب القبول/الرفض (اختياري)').setRequired(false)),

  async autocomplete(interaction) {
    const focused = String(interaction.options.getFocused() || '').toLowerCase();
    const guildId = interaction.guildId;
    if (!guildId) return interaction.respond([]);
    const list = applyTypes.getAllTypesForAdmin(guildId)
      .filter(t => t.label.toLowerCase().includes(focused) || t.key.includes(focused))
      .slice(0, 25)
      .map(t => ({ name: `${t.label}${t.active ? '' : ' (معطّل)'}`.slice(0, 100), value: t.key }));
    return interaction.respond(list);
  },

  async execute(interaction) {
    const target   = interaction.options.getUser('member');
    const typeKey  = interaction.options.getString('type');
    if (!canDecideApplicationType(interaction.member, typeKey)) {
      return interaction.reply({ content: '❌ هذا الأمر مخصص لمراجعي التقديمات فقط.', ephemeral: true });
    }
    const decision = interaction.options.getString('decision');
    const reason   = interaction.options.getString('reason');

    const application = getLatestPendingApplicationByType(target.id, interaction.guildId, typeKey);
    if (!application) {
      return interaction.reply({
        content: `❌ ما لقيت طلب تقديم **معلّق** لهذا العضو على قسم **${applyTypes.resolveType(interaction.guildId, typeKey)?.label || typeKey}**.`,
        ephemeral: true,
      });
    }

    await interaction.deferReply({ ephemeral: true });

    let adminMessage = null;
    if (application.log_channel_id && application.log_message_id) {
      const logChannel = interaction.guild.channels.cache.get(application.log_channel_id);
      adminMessage = await logChannel?.messages.fetch(application.log_message_id).catch(() => null);
    }

    const result = await resolveApplicationDecision(
      interaction.guild, application, decision, interaction.user.id, reason, adminMessage,
    );

    if (!result.ok) {
      return interaction.editReply({ content: `❌ ${result.reason}` });
    }

    await interaction.editReply({
      content: decision === 'accept'
        ? `✅ تم قبول ${target} كـ${applyTypes.resolveType(interaction.guildId, typeKey)?.label || typeKey}${result.roleAssigned ? ' وتعيين الرتبة تلقائياً' : ' (⚠️ لم يتم تعيين الرتبة — تحقق من الإعدادات)'}`
        : `❌ تم رفض ${target} كـ${applyTypes.resolveType(interaction.guildId, typeKey)?.label || typeKey}`,
    });
  },
};
