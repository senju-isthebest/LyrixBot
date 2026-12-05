const { getVerificationSettings } = require('./database');

async function handleVerifyClick(interaction) {
  const settings = getVerificationSettings(interaction.guild.id);
  if (!settings.enabled || !settings.verified_role_id) {
    return interaction.reply({ content: '❌ نظام التوثيق غير مُفعّل حالياً.', ephemeral: true });
  }

  const member = interaction.member;

  if (member.roles.cache.has(settings.verified_role_id)) {
    return interaction.reply({ content: '✅ أنت موثّق بالفعل!', ephemeral: true });
  }

  if (settings.min_account_age_hours > 0) {
    const accountAgeHours = (Date.now() - interaction.user.createdTimestamp) / 3_600_000;
    if (accountAgeHours < settings.min_account_age_hours) {
      const remaining = Math.ceil(settings.min_account_age_hours - accountAgeHours);
      return interaction.reply({
        content: `❌ حسابك جديد جداً — لازم ينتظر تقريباً **${remaining}** ساعة إضافية قبل التوثيق (إجراء أمني ضد الحسابات الوهمية).`,
        ephemeral: true,
      });
    }
  }

  const role = interaction.guild.roles.cache.get(settings.verified_role_id);
  if (!role) return interaction.reply({ content: '❌ رتبة التوثيق لم تعد موجودة — راجع الإدارة.', ephemeral: true });

  await member.roles.add(role).catch(() => null);

  if (settings.unverified_role_id && member.roles.cache.has(settings.unverified_role_id)) {
    await member.roles.remove(settings.unverified_role_id).catch(() => {});
  }

  return interaction.reply({ content: '✅ تم توثيقك بنجاح! أهلاً فيك 🎉', ephemeral: true });
}

module.exports = { handleVerifyClick };
