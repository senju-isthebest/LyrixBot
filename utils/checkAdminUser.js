const { ALLOWED_ADMIN_ROLE_IDS, ALLOWED_ROLE_IDS, COLOR_ERROR } = require('../utils/config');
const { getConfig } = require('../utils/configResolver');
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

async function checkAllowedAdmin(interaction) {
  const allowedAdminRoleIds = (interaction.guild?.id ? getConfig(interaction.guild.id, 'ALLOWED_ADMIN_ROLE_IDS') : null) || ALLOWED_ADMIN_ROLE_IDS || [];
  if (allowedAdminRoleIds.length === 0) return true;

  const hasRole = interaction.member.roles.cache.some(r => allowedAdminRoleIds.includes(r.id));
  if (!hasRole) {
    const embed = new EmbedBuilder()
      .setColor(COLOR_ERROR)
      .setDescription('❌ ما عندك صلاحية تستخدم هذا الأمر.');
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return false;
  }
  return true;
}

function hasAllowedRole(member) {
  if (!member) return false;
  const allowedRoleIds = (member.guild?.id ? getConfig(member.guild.id, 'ALLOWED_ROLE_IDS') : null) || ALLOWED_ROLE_IDS || [];
  if (allowedRoleIds.length === 0) return true;
  return member.roles.cache.some(r => allowedRoleIds.includes(r.id));
}

function isApplicationReviewer(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const reviewerRoleId = getConfig(member.guild.id, 'APPLICATION_REVIEWER_ROLE_ID');
  if (!reviewerRoleId) return false; // لو غير مضبوطة، الافتراضي رفض الجميع عدا الأدمن
  return member.roles.cache.has(reviewerRoleId);
}

function canDecideApplicationType(member, typeKey) {
  if (isApplicationReviewer(member)) return true;
  if (!member || !typeKey) return false;
  const row = require('./database').getGuildApplyTypeRow(member.guild.id, String(typeKey));
  const roles = row?.approver_role_ids || [];
  return roles.length > 0 && roles.some(r => member.roles.cache.has(r));
}

async function requireApplicationReviewer(interaction) {
  if (isApplicationReviewer(interaction.member)) return true;
  const embed = new EmbedBuilder()
    .setColor(COLOR_ERROR)
    .setDescription('❌ هذا الأمر مخصص لمراجعي التقديمات فقط.');
  const payload = { embeds: [embed], ephemeral: true };
  if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
  else await interaction.reply(payload).catch(() => {});
  return false;
}

async function requireDemotionApprover(interaction) {
  const isAdmin = interaction.member?.permissions?.has(PermissionFlagsBits.Administrator);
  const demotionRoleIds = getConfig(interaction.guild.id, 'DEMOTION_APPROVER_ROLE_IDS') || [];
  const hasRole = interaction.member?.roles.cache.some(r => demotionRoleIds.includes(r.id));
  if (isAdmin || hasRole) return true;

  const embed = new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ هذا الأمر مخصص للمخوّلين بالتنزيل فقط.');
  await interaction.reply({ embeds: [embed], ephemeral: true }).catch(() => {});
  return false;
}

module.exports = { canDecideApplicationType, checkAllowedAdmin, hasAllowedRole, isApplicationReviewer, requireApplicationReviewer, requireDemotionApprover };