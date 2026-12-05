'use strict';

const { logError } = require('../../services/errorTracking');

module.exports = function registerAdminRoutes(router, ctx) {
  const { db, discordApi, broadcast, setFlash, Types, applyService, resolveWelcomeLeaveSettings, refreshAutoResponseCache, env, fs, path, csrfProtection, adminActionLimiter } = ctx;

  router.get('/admin/bot-profile', async (req, res) => {
    let currentProfile = null;
    try {
      currentProfile = await discordApi.getMyBotUser();
    } catch (err) {
      logError('BotProfileFetch', err);
    }
    res.render('admin/bot-profile', {
      title: '🤖 بروفايل البوت',
      currentProfile,
      guildProfile: db.getGuildBotProfile(req.guildId),
      requestHistory: db.getBotProfileRequestHistory(req.guildId, 20),
    });
  });

  router.post('/admin/bot-profile/request', csrfProtection, adminActionLimiter, async (req, res) => {
    const field = (req.body.field || '').trim();
    if (!['guild_name', 'guild_avatar', 'guild_banner', 'guild_accent', 'guild_footer', 'guild_welcome_style'].includes(field)) {
      setFlash(req, 'error', 'حقل غير معروف.');
      return res.redirect('/admin/bot-profile');
    }

    try {
      const { OWNER_IDS, TICKET_CATEGORY_ID } = require('../../../utils/config');
      const { getConfig } = require('../../../utils/configResolver');
      if (!OWNER_IDS || OWNER_IDS.length === 0) {
        throw new Error('ما فيه أي حساب مسجّل بـ OWNER_IDS بملف config.js — لازم يكون فيه أونر واحد على الأقل يقدر يوافق.');
      }

      let newValue;
      let oldValue = null;
      let sourceImageUrl = null;
      const currentProfile = db.getGuildBotProfile(req.guildId) || {};

      if (field === 'guild_name' || field === 'guild_footer' || field === 'guild_welcome_style' || field === 'guild_accent') {
        newValue = (req.body.value || '').trim();
        if (field === 'guild_name' && (newValue.length < 2 || newValue.length > 32)) {
          throw new Error('اسم العرض لازم يكون بين 2 و32 حرف.');
        }
        if (field === 'guild_footer' && newValue.length > 128) throw new Error('تذييل الإيمبد لا يتجاوز 128 حرف.');
        if (field === 'guild_welcome_style' && !['classic', 'minimal', 'celebration'].includes(newValue)) throw new Error('نمط الترحيب غير صالح.');
        if (field === 'guild_accent' && !/^#[0-9a-fA-F]{6}$/.test(newValue)) throw new Error('اختر لون HEX صالحاً.');
        oldValue = ({ guild_name: currentProfile.display_name, guild_footer: currentProfile.embed_footer, guild_welcome_style: currentProfile.welcome_style, guild_accent: currentProfile.accent_color })[field] || null;
      } else {
        const imageUrl = (req.body.image_url || '').trim();
        if (!/^https?:\/\/.+/.test(imageUrl)) throw new Error('رابط صورة صالح مطلوب.');
        sourceImageUrl = imageUrl;

        const { fetchRemoteImage } = require('../../../utils/safeFetch');
        const { buffer, contentType } = await fetchRemoteImage(imageUrl, { maxBytes: 10 * 1024 * 1024 });

        newValue = `data:${contentType};base64,${buffer.toString('base64')}`;
        oldValue = field === 'guild_avatar' ? currentProfile.avatar_data : currentProfile.banner_data;
      }

      const ticketCategoryId = getConfig(req.guildId, 'TICKET_CATEGORY_ID') || TICKET_CATEGORY_ID;
      const guildForCategoryCheck = await discordApi.getGuildChannels(req.guildId).catch(() => null);
      const categoryExistsHere = Array.isArray(guildForCategoryCheck) && guildForCategoryCheck.some(c => c.id === ticketCategoryId && c.type === 4);
      const VIEW_CHANNEL = 1024, SEND_MESSAGES = 2048, READ_MESSAGE_HISTORY = 65536;
      const ownerAllow = String(VIEW_CHANNEL | SEND_MESSAGES | READ_MESSAGE_HISTORY);
      const channel = await discordApi.createGuildChannel(req.guildId, {
        name: `bot-profile-${field}`,
        type: 0, // GUILD_TEXT
        parent_id: categoryExistsHere ? ticketCategoryId : undefined,
        permission_overwrites: [
          { id: req.guildId, type: 0, deny: String(VIEW_CHANNEL) }, // @everyone (role id == guild id)
          ...OWNER_IDS.map(id => ({ id, type: 1, allow: ownerAllow })),
        ],
      });

      const ticketId = db.createTicket(req.guildId, channel.id, req.session.user.id, `طلب تعديل بروفايل البوت — ${field}`);
      const requestId = db.createBotProfileRequest(ticketId, req.guildId, req.session.user.id, field, oldValue, newValue);

      const fieldLabel = { guild_name: '📝 اسم العرض', guild_avatar: '🖼️ أفتار العرض', guild_banner: '🎨 بانر العرض', guild_accent: '🎨 لون الإيمبد', guild_footer: '✍️ تذييل الإيمبد', guild_welcome_style: '👋 نمط الترحيب' }[field];
      const requestGuild = await discordApi.getGuild(req.guildId).catch(() => null);
      const embedFields = [
        { name: 'الحقل', value: fieldLabel, inline: true },
        { name: 'طلبها', value: `<@${req.session.user.id}>`, inline: true },
        { name: 'رقم التذكرة', value: `#${ticketId}`, inline: true },
        { name: 'السيرفر', value: requestGuild ? `${requestGuild.name} (\`${req.guildId}\`)` : `\`${req.guildId}\``, inline: false },
      ];
      if (field === 'guild_avatar' || field === 'guild_banner') {
        embedFields.push({ name: 'القيمة الحالية', value: oldValue ? '(هوية مخصّصة موجودة حالياً — بدون رابط مباشر للمعاينة)' : '— لا يوجد، افتراضي —', inline: true });
        embedFields.push({ name: 'القيمة المقترحة', value: '(معروضة كصورة أدناه)', inline: true });
      } else if (field === 'guild_accent') {
        embedFields.push({ name: 'القيمة الحالية', value: oldValue || '—', inline: true });
        embedFields.push({ name: 'القيمة المقترحة', value: `${newValue} (لون هذا الإيمبد نفسه = معاينة حيّة)`, inline: true });
      } else {
        embedFields.push({ name: 'القيمة الحالية', value: oldValue || '—', inline: true });
        embedFields.push({ name: 'القيمة المقترحة', value: newValue, inline: true });
      }

      await discordApi.sendChannelMessage(channel.id, {
        content: OWNER_IDS.map(id => `<@${id}>`).join(' '),
        embeds: [{
          title: '🤖 طلب تعديل بروفايل البوت — يحتاج موافقتك',
          description: 'هذا التعديل خاص بهذا السيرفر فقط. سيظهر كهوية Lyrix داخل اللوحة والرسائل/اللوحات التي تدعم هوية السيرفر. الموافقة تتطلب حساب مذكور في OWNER_IDS.',
          fields: embedFields,
          color: field === 'guild_accent' ? parseInt(newValue.replace('#', ''), 16) : 0xFEE75C,
          image: field === 'guild_banner' && sourceImageUrl ? { url: sourceImageUrl } : undefined,
          thumbnail: field === 'guild_avatar' && sourceImageUrl ? { url: sourceImageUrl } : undefined,
        }],
        components: [{
          type: 1,
          components: [
            { type: 2, style: 3, custom_id: `botprofile_approve_${requestId}`, label: '✅ موافقة وتنفيذ' },
            { type: 2, style: 4, custom_id: `botprofile_reject_${requestId}`, label: '❌ رفض' },
          ],
        }],
      });

      setFlash(req, 'success', `تم فتح تذكرة #${ticketId} — بانتظار موافقة الأونر.`);
    } catch (err) {
      const errorId = logError('BotProfileRequest', err, { guildId: req.guildId });
      setFlash(req, 'error', `تعذّر إرسال الطلب (رمز: ${errorId}): ${err.message}`);
    }
    res.redirect('/admin/bot-profile');
  });

};
