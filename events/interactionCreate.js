const { ALLOWED_COMMAND_CHANNEL_IDS, COLOR_ERROR, OWNER_IDS } = require('../utils/config');
const { EmbedBuilder } = require('discord.js');
const { handleOwnerInteraction } = require('./dmHandler');
const { handlePromoteButton }    = require('../utils/promotionSystem');
const { handleIslamicInteraction } = require('../utils/islamic/interactionHandler');
const { handlePlayerInteraction }  = require('../utils/islamic/playerInteractions');
const { handleApplyInteraction }   = require('../utils/applyHandler');
const { handleSuggestionInteraction } = require('../utils/suggestionHandler');
const { handleTicketInteraction } = require('../utils/ticketHandler');
const { handleShopInteraction } = require('../utils/shopHandler');
const { handleBotProfileButton } = require('../utils/botProfileHandler');
const { handlePanelButton } = require('../utils/panelHandler');
const { handleVerifyClick } = require('../utils/verificationHandler');
const { handleGiveawayEntry } = require('../utils/giveawayHandler');
const { handlePollVote } = require('../utils/pollHandler');
const { buildLeaderboardPage }     = require('../utils/leaderboardView');
const { buildSeasonPage }          = require('../utils/seasonView');
const { getSeasonById, getCommandSettings } = require('../utils/database');
const { reportError }              = require('../utils/errorReporter');
const { getRemainingCooldown, recordUsage } = require('../utils/cooldownManager');
const { recordCommandUsage } = require('../utils/database');

function safeRecordCommandUsage(...args) {
  try {
    recordCommandUsage(...args);
  } catch (err) {
    console.error('[CommandUsageAnalytics] فشل تسجيل الاستخدام (تجاهلناه، ما أثّر على تنفيذ الأمر):', err.message);
  }
}
const { checkAndRecordGlobalUsage } = require('../utils/globalRateLimiter');
const { getConfig } = require('../utils/configResolver');

const COOLDOWN_EXEMPT_CMDS = ['settings'];

const UNRESTRICTED_CMDS = [
  'setup-islamic', 'radio', 'azkar', 'quran',
  'prayer', 'play-quran', 'list-reciters',
  'quran-queue', 'quran-stop', 'quran-skip',
  'setup-apply', 'result', 'apply-publish', 'apply-toggle', 'apply-blacklist',
  'demote', 'absence', 'settings', 'season',
  'setup-tickets', 'giveaway', 'reaction-roles', 'autoresponder', 'suggest', 'rank', 'help', 'achievements',
  'poll', 'birthday', 'temprole', 'levelroles',
  'warn', 'warnings', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge',
  'invites', 'ticketstaff', 'afk', 'remind', 'setup-verification', 'case', 'confess', 'server-backup',
  'note', 'watchlist', 'redeem', 'redeem-admin', 'tag', 'snipe', 'appeal-review', 'setup-ticket-departments',
  'translate',
];

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {

    if (!interaction.guild && OWNER_IDS.includes(interaction.user.id)) {
      return handleOwnerInteraction(interaction, client);
    }

    if (!interaction.guild) {
      if (interaction.isAutocomplete?.()) return interaction.respond([]).catch(() => {});
      if (interaction.isRepliable?.()) return interaction.reply({ content: '❌ هذا الأمر يعمل داخل السيرفرات فقط.', ephemeral: true }).catch(() => {});
      return;
    }

    if (interaction.isAutocomplete()) {
      const cmd = client.commands.get(interaction.commandName);
      if (cmd?.autocomplete) {
        try { await cmd.autocomplete(interaction, client); } catch (e) {
          console.error('[Autocomplete]', e.message);
        }
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('promote_approve:')) {
      return handlePromoteButton(interaction, client);
    }

    if (interaction.isButton() && interaction.customId.startsWith('lb_page_')) {
      const page = parseInt(interaction.customId.replace('lb_page_', ''), 10);
      await interaction.deferUpdate();
      const payload = await buildLeaderboardPage(interaction.guild, page);
      return interaction.editReply(payload);
    }

    if (interaction.isButton() && interaction.customId.startsWith('season_page_')) {
      const [, , seasonIdStr, pageStr] = interaction.customId.split('_');
      const season = getSeasonById(parseInt(seasonIdStr, 10));
      if (!season || season.guild_id !== interaction.guildId) return interaction.reply({ content: '❌ هذا الموسم لم يعد موجوداً.', ephemeral: true });
      await interaction.deferUpdate();
      const payload = await buildSeasonPage(season, parseInt(pageStr, 10));
      return interaction.editReply(payload);
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu()) &&
      (interaction.customId.startsWith('quran_') || interaction.customId.startsWith('reciters_page_'))
    ) {
      return handlePlayerInteraction(interaction, client);
    }

    if (
      (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isChannelSelectMenu()) &&
      (interaction.customId.startsWith('islamic_') || interaction.customId.startsWith('setup_islamic_'))
    ) {
      return handleIslamicInteraction(interaction, client);
    }

    if (
      (interaction.isButton() || interaction.isModalSubmit()) &&
      interaction.customId.startsWith('apply_')
    ) {
      return handleApplyInteraction(interaction, client);
    }

    if (
      (interaction.isButton() || interaction.isModalSubmit()) &&
      interaction.customId.startsWith('sugg_')
    ) {
      return handleSuggestionInteraction(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith('ticket_')) {
      return handleTicketInteraction(interaction);
    }
    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_department_select') {
      return handleTicketInteraction(interaction);
    }
    if (
      (interaction.isButton() && interaction.customId.startsWith('shop_'))
      || (interaction.isStringSelectMenu() && interaction.customId === 'shop_select_product')
      || (interaction.isModalSubmit() && interaction.customId.startsWith('shop_couponmodal_'))
    ) {
      return handleShopInteraction(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('botprofile_')) {
      return handleBotProfileButton(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith('panelbtn_')) {
      return handlePanelButton(interaction);
    }

    if (interaction.isButton() && interaction.customId === 'verify_click') {
      return handleVerifyClick(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith('giveaway_enter_')) {
      return handleGiveawayEntry(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith('poll_vote_')) {
      return handlePollVote(interaction);
    }

    if (!interaction.isChatInputCommand()) return;

    if (interaction.guild && !OWNER_IDS.includes(interaction.user.id)) {
      const rateLimitEnabled = getConfig(interaction.guild.id, 'GLOBAL_RATE_LIMIT_ENABLED');
      if (rateLimitEnabled) {
        const max = Number(getConfig(interaction.guild.id, 'GLOBAL_RATE_LIMIT_MAX')) || 8;
        const windowSeconds = Number(getConfig(interaction.guild.id, 'GLOBAL_RATE_LIMIT_WINDOW_SECONDS')) || 10;
        const { limited, retryAfterSeconds } = checkAndRecordGlobalUsage(interaction.user.id, max, windowSeconds);
        if (limited) {
          return interaction.reply({
            embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription(`⏳ تستخدم أوامر بسرعة كبيرة — جرّب مرة ثانية بعد **${retryAfterSeconds}** ثانية.`)],
            ephemeral: true,
          }).catch(() => {});
        }
      }
    }

    const { getMaintenanceMode } = require('../utils/database');
    const maintenance = getMaintenanceMode(interaction.guild?.id);
    if (interaction.guild && maintenance.enabled && !interaction.member.permissions.has('Administrator')) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription(`🛠️ ${maintenance.message}`)],
        ephemeral: true,
      });
    }

    const dashboardSettings = getCommandSettings(interaction.commandName, interaction.guild.id);
    if (!dashboardSettings.enabled) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ هذا الأمر معطّل حالياً من لوحة التحكم.')],
        ephemeral: true,
      });
    }
    if (dashboardSettings.allowed_channel_ids.length > 0 && !dashboardSettings.allowed_channel_ids.includes(interaction.channelId)) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ هذا الأمر مقيّد بقنوات معينة من لوحة التحكم — لا يعمل هنا.')],
        ephemeral: true,
      });
    }
    if (
      dashboardSettings.allowed_role_ids.length > 0 &&
      !interaction.member.roles.cache.some(r => dashboardSettings.allowed_role_ids.includes(r.id)) &&
      !interaction.member.permissions.has('Administrator')
    ) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ ما عندك الرتبة المطلوبة لاستخدام هذا الأمر (مقيّد من لوحة التحكم).')],
        ephemeral: true,
      });
    }

    const allowedCommandChannelIds = getConfig(interaction.guild.id, 'ALLOWED_COMMAND_CHANNEL_IDS') || ALLOWED_COMMAND_CHANNEL_IDS || [];
    if (
      allowedCommandChannelIds.length > 0 &&
      interaction.commandName !== 'request-promotion' &&
      !UNRESTRICTED_CMDS.includes(interaction.commandName) &&
      !allowedCommandChannelIds.includes(interaction.channelId)
    ) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription('❌ هذا الأمر لا يعمل في هذه القناة.')],
        ephemeral: true,
      });
    }

    if (!COOLDOWN_EXEMPT_CMDS.includes(interaction.commandName)) {
      const remaining = getRemainingCooldown(interaction.commandName, interaction.user.id, dashboardSettings.cooldown_seconds);
      if (remaining > 0) {
        return interaction.reply({
          embeds: [new EmbedBuilder().setColor(COLOR_ERROR).setDescription(`⏳ اهدأ شوي! جرّب مرة ثانية بعد **${remaining}** ثانية.`)],
          ephemeral: true,
        });
      }
    }

    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    if (!COOLDOWN_EXEMPT_CMDS.includes(interaction.commandName)) {
      recordUsage(interaction.commandName, interaction.user.id);
    }

    const startedAt = Date.now();
    try {
      await command.execute(interaction, client);
      safeRecordCommandUsage(interaction.guildId, interaction.commandName, interaction.user.id, true, null, Date.now() - startedAt);
    } catch (err) {
      safeRecordCommandUsage(interaction.guildId, interaction.commandName, interaction.user.id, false, err.message || String(err), Date.now() - startedAt);
      reportError(`[CMD] /${interaction.commandName}`, err, { critical: false });
      const payload = { content: '❌ صار خطأ أثناء تنفيذ الأمر.', ephemeral: true };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
      else await interaction.reply(payload);
    }
  },
};
