const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
} = require('discord.js');

const {
  getUser, getLeaderboard, getUserRank, getAllUsers,
  addPoints, setPoints, resetUser,
  getHistory, getPromotionLog, logPromotion,
  getOwnerActiveGuild, setOwnerActiveGuild,
  getPromotionTiers,
} = require('../utils/database');

const { checkPromotion, getMemberCurrentTier } = require('../utils/promotionChecker');
const { getConfig } = require('../utils/configResolver');
const moderationActions = require('../utils/action');

const {
  OWNER_IDS,
  OWNER_PREFIX,
  COLOR_PRIMARY,
  COLOR_SUCCESS,
  COLOR_ERROR,
  COLOR_GOLD,
  COLOR_ORANGE,
  COLOR_PURPLE,
  MESSAGES_PER_POINT,
  VOICE_MINUTES_PER_POINT,
  ALLOWED_ROLE_IDS,
} = require('../utils/config');

function isOwner(userId) {
  return OWNER_IDS.includes(userId);
}

async function resolveGuild(client, ownerId) {
  const activeId = ownerId ? getOwnerActiveGuild(ownerId) : null;
  if (activeId) {
    const guild = client.guilds.cache.get(activeId);
    if (guild) return guild;
    if (ownerId) setOwnerActiveGuild(ownerId, null);
  }
  if (client.guilds.cache.size === 1) return client.guilds.cache.first();
  return null;
}

async function sendGuildPicker(channel, client) {
  const guilds = [...client.guilds.cache.values()].slice(0, 25); // حد Discord لعناصر select menu
  if (guilds.length === 0) {
    return channel.send('❌ البوت مو موجود بأي سيرفر حالياً.');
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId('owner_panel_select_guild')
    .setPlaceholder('اختر السيرفر اللي تبي تديره')
    .addOptions(guilds.map(g => ({ label: g.name.slice(0, 100), value: g.id, description: `${g.memberCount ?? '?'} عضو` })));
  const row = new ActionRowBuilder().addComponents(menu);
  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle('🔀 اختر السيرفر')
    .setDescription('البوت مثبّت بأكثر من سيرفر — اختر أي سيرفر تبي تدير بياناته من القائمة تحت.');
  await channel.send({ embeds: [embed], components: [row] });
}

async function requireActiveGuild(channel, client, ownerId) {
  const guild = await resolveGuild(client, ownerId);
  if (!guild) {
    await sendGuildPicker(channel, client);
    return null;
  }
  return guild;
}

async function resolveMember(client, userResolvable, guild) {
  if (!guild) return null;
  const cleaned = userResolvable.replace(/[<@!>]/g, '').trim();
  try {
    return await guild.members.fetch(cleaned);
  } catch {
    await guild.members.fetch({ query: cleaned, limit: 5 }).catch(() => {});
    return guild.members.cache.find(m =>
      m.user.username.toLowerCase() === cleaned.toLowerCase() ||
      m.displayName.toLowerCase() === cleaned.toLowerCase()
    ) || null;
  }
}

function progressBar(current, total, length = 12) {
  if (total <= 0) return '░'.repeat(length);
  const filled = Math.min(Math.round((current / total) * length), length);
  return '█'.repeat(filled) + '░'.repeat(length - filled);
}

function hasAllowedRole(member) {
  if (!member) return false;
  const allowedRoleIds = (member.guild?.id ? getConfig(member.guild.id, 'ALLOWED_ROLE_IDS') : null) || ALLOWED_ROLE_IDS || [];
  if (allowedRoleIds.length === 0) return true;
  return member.roles.cache.some(role => allowedRoleIds.includes(role.id));
}

async function sendMainPanel(channel, client, ownerId) {
  const guild      = await resolveGuild(client, ownerId);
  const totalUsers = guild ? getAllUsers(guild.id).length : 0;

  if (!guild) {
    return sendGuildPicker(channel, client);
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_PURPLE)
    .setTitle('🛡️ لوحة تحكم الأونر — Lyrix Bot')
    .setDescription([
      '**مرحباً!** اختر العملية من الأزرار أدناه.',
      'أو استخدم الأوامر النصية مباشرة.',
      '',
      `📌 السيرفر: **${guild.name}**${client.guilds.cache.size > 1 ? ' (اضغط 🔀 لتغييره)' : ''}`,
      `👥 إجمالي الأعضاء المسجلين: **${totalUsers}**`,
    ].join('\n'))
    .addFields({
      name: '📋 الأوامر النصية',
      value: [
        `\`${OWNER_PREFIX}add @user <نقاط>\` — إضافة نقاط`,
        `\`${OWNER_PREFIX}remove @user <نقاط>\` — سحب نقاط`,
        `\`${OWNER_PREFIX}set @user <نقاط>\` — تعيين نقاط`,
        `\`${OWNER_PREFIX}reset @user\` — ريست كامل`,
        `\`${OWNER_PREFIX}profile @user\` — بروفايل`,
        `\`${OWNER_PREFIX}history @user\` — السجل`,
        `\`${OWNER_PREFIX}leaderboard\` — المتصدرين`,
        `\`${OWNER_PREFIX}checkpromo @user\` — فحص ترقية`,
      ].join('\n'),
    })
    .setFooter({ text: 'هذا البانل حصري للأونر فقط • كل العمليات مسجّلة' })
    .setTimestamp();

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('owner_panel_add').setLabel('➕ إضافة نقاط').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('owner_panel_remove').setLabel('➖ سحب نقاط').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('owner_panel_set').setLabel('✏️ تعيين نقاط').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('owner_panel_reset').setLabel('🔄 ريست').setStyle(ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('owner_panel_profile').setLabel('👤 بروفايل').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('owner_panel_history').setLabel('📜 السجل').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('owner_panel_leaderboard').setLabel('🏆 المتصدرين').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('owner_panel_checkpromo').setLabel('⬆️ فحص ترقية').setStyle(ButtonStyle.Success),
  );

  const rows = [row1, row2];
  if (client.guilds.cache.size > 1) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('owner_panel_switch_guild').setLabel('🔀 تبديل السيرفر').setStyle(ButtonStyle.Secondary),
    ));
  }

  await channel.send({ embeds: [embed], components: rows });
}

async function sendProfile(channel, client, member, guild) {
  const data = getUser(member.id, guild.id);
  const rank = getUserRank(member.id, guild.id);

  const msgProgress = data.message_count % MESSAGES_PER_POINT;
  const voiceProgress   = data.voice_minutes % VOICE_MINUTES_PER_POINT;
  const voiceTotalH     = Math.floor(data.voice_minutes / 60);
  const voiceTotalM     = data.voice_minutes % 60;
  const voiceProgressH  = Math.floor(voiceProgress / 60);
  const voiceProgressM  = voiceProgress % 60;

  const { tier: currentTier, tierIndex } = getMemberCurrentTier(member);
  const nextTier = currentTier ? getPromotionTiers(guild.id)[tierIndex + 1] : null;

  let promoField = '';
  if (currentTier && nextTier) {
    const needed = currentTier.points_required;
    promoField   = `${progressBar(Math.min(data.points, needed), needed)}\n**${data.points}** / **${needed}** نقطة للترقية إلى **${nextTier.name}**`;
  } else if (currentTier && !nextTier) {
    promoField = '👑 أعلى رتبة! لا يوجد ترقية بعدها';
  } else {
    promoField = 'ما عنده رتبة من رتب النظام';
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setAuthor({ name: member.displayName, iconURL: member.user.displayAvatarURL() })
    .setTitle('📊 البروفايل الكامل')
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '⭐ النقاط الكلية', value: `**${data.points.toLocaleString()}** نقطة`, inline: true },
      { name: '🏅 الترتيب', value: `**#${rank}**`, inline: true },
      { name: '🎖️ الرتبة', value: `**${currentTier?.name ?? 'بدون رتبة'}**`, inline: true },
      { name: '💬 تقدم الرسائل', value: `${progressBar(msgProgress, MESSAGES_PER_POINT)}\n**${msgProgress}** / **${MESSAGES_PER_POINT}** رسالة\nإجمالي: ${data.message_count.toLocaleString()}`, inline: false },
      { name: '🎙️ تقدم الفويس', value: `${progressBar(voiceProgress, VOICE_MINUTES_PER_POINT)}\n**${voiceProgressH}س ${voiceProgressM}د** / **10س**\nإجمالي: ${voiceTotalH}س ${voiceTotalM}د`, inline: false },
      { name: '⬆️ الترقية', value: promoField, inline: false },
      { name: '🆔 الـ ID', value: `\`${member.id}\``, inline: true },
      { name: '📅 اليوزرنيم', value: `${member.user.tag}`, inline: true },
    )
    .setFooter({ text: guild.name })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`quick_add_${member.id}`).setLabel('➕ إضافة نقاط').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`quick_remove_${member.id}`).setLabel('➖ سحب نقاط').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`quick_history_${member.id}`).setLabel('📜 السجل').setStyle(ButtonStyle.Secondary),
  );

  await channel.send({ embeds: [embed], components: [row] });
}

async function sendHistory(channel, client, member, guild) {
  const logs = getHistory(member.id, guild.id, 20);

  const embed = new EmbedBuilder()
    .setColor(COLOR_PURPLE)
    .setTitle(`📜 سجل النقاط — ${member.displayName}`)
    .setThumbnail(member.user.displayAvatarURL());

  if (!logs.length) {
    embed.setDescription('لا يوجد سجل لهذا العضو بعد.');
  } else {
    const lines = logs.map(l => {
      const sign = l.delta >= 0 ? '➕' : '➖';
      const abs  = Math.abs(l.delta);
      return `${sign} \`${l.delta >= 0 ? '+' : ''}${l.delta}\` — ${l.reason} • \`${l.created_at}\``;
    });
    embed.setDescription(lines.join('\n'));
  }

  embed.setFooter({ text: `آخر 20 عملية • ID: ${member.id}` }).setTimestamp();
  await channel.send({ embeds: [embed] });
}

async function sendLeaderboard(channel, client, guild) {
  const rows   = getLeaderboard(guild.id, 10);
  const MEDALS = ['🥇', '🥈', '🥉'];

  const embed = new EmbedBuilder().setColor(COLOR_GOLD).setTitle('🏆 لوحة المتصدرين').setTimestamp();

  if (!rows.length) {
    embed.setDescription('لا يوجد بيانات بعد.');
  } else {
    const lines = await Promise.all(rows.map(async (row, i) => {
      let name = `\`${row.user_id}\``;
      try { const m = await guild.members.fetch(row.user_id); name = m.displayName; } catch {}
      return `${MEDALS[i] ?? `**${i + 1}.**`} ${name} — **${row.points}** نقطة`;
    }));
    embed.setDescription(lines.join('\n'));
  }

  embed.setFooter({ text: 'كل 300 رسالة أو 10 ساعات فويس = نقطة' });
  await channel.send({ embeds: [embed] });
}

async function sendPromoStatus(channel, member, guild) {
  const data = getUser(member.id, guild.id);
  const { tier: currentTier, tierIndex } = getMemberCurrentTier(member);
  const nextTier = currentTier ? getPromotionTiers(guild.id)[tierIndex + 1] : null;

  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`⬆️ حالة الترقية — ${member.displayName}`)
    .setThumbnail(member.user.displayAvatarURL());

  if (!currentTier) {
    embed.setDescription('❌ هذا العضو ما عنده أي رتبة من رتب الترقية المحددة.');
  } else if (!nextTier) {
    embed.setDescription(`👑 **${member.displayName}** بأعلى رتبة: **${currentTier.name}**\nلا يوجد ترقية بعدها.`);
    embed.addFields({ name: '⭐ نقاطه', value: `**${data.points}**`, inline: true });
  } else {
    const needed    = currentTier.points_required;
    const remaining = Math.max(0, needed - data.points);
    const ready     = data.points >= needed;
    embed.setDescription(ready
      ? `✅ **${member.displayName}** جاهز للترقية من **${currentTier.name}** ← **${nextTier.name}**!`
      : `⏳ يحتاج **${remaining}** نقطة إضافية للترقية.`
    );
    embed.addFields(
      { name: '🎖️ الرتبة الحالية', value: `**${currentTier.name}**`, inline: true },
      { name: '⬆️ الرتبة التالية', value: `**${nextTier.name}**`, inline: true },
      { name: '⭐ النقاط', value: `${progressBar(Math.min(data.points, needed), needed)}\n**${data.points}** / **${needed}**`, inline: false },
    );
  }

  embed.setTimestamp();
  await channel.send({ embeds: [embed] });
}

async function handleTextCommand(message, client) {
  const content = message.content.slice(OWNER_PREFIX.length).trim();
  const args    = content.split(/\s+/);
  const cmd     = args[0]?.toLowerCase();

  if (cmd === 'panel') return sendMainPanel(message.channel, client, message.author.id);
  if (cmd === 'servers' || cmd === 'server') return sendGuildPicker(message.channel, client);

  const guild = await resolveGuild(client, message.author.id);
  if (!guild) {
    if (client.guilds.cache.size > 1) return sendGuildPicker(message.channel, client);
    return message.channel.send('❌ ما قدرت أوصل للسيرفر.');
  }

  if (cmd === 'help') {
    const embed = new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setTitle('📖 قائمة أوامر المالك')
      .setDescription('جميع الأوامر تعمل في خاص البوت فقط.')
      .addFields(
        {
          name: '🛡️ الإدارة',
          value: [
            `\`${OWNER_PREFIX}panel\` — فتح لوحة التحكم`,
            `\`${OWNER_PREFIX}servers\` — عرض/تبديل السيرفر النشط`,
            `\`${OWNER_PREFIX}add @user <pts>\` — إضافة نقاط`,
            `\`${OWNER_PREFIX}remove @user <pts>\` — سحب نقاط`,
            `\`${OWNER_PREFIX}set @user <pts>\` — تعيين نقاط`,
            `\`${OWNER_PREFIX}reset @user\` — مسح بيانات عضو`,
            `\`${OWNER_PREFIX}action\` — إجراءات مشرف`,
          ].join('\n'),
        },
        {
          name: '📊 المعلومات',
          value: [
            `\`${OWNER_PREFIX}profile @user\` — بروفايل عضو`,
            `\`${OWNER_PREFIX}history @user\` — سجل النقاط`,
            `\`${OWNER_PREFIX}leaderboard\` / \`${OWNER_PREFIX}lb\` — المتصدرين`,
            `\`${OWNER_PREFIX}checkpromo @user\` — فحص ترقية`,
            `\`${OWNER_PREFIX}trackstatus\` — حالة نظام التتبع`,
          ].join('\n'),
        },
        {
          name: '🔄 الاسترداد',
          value: [
            `\`${OWNER_PREFIX}recover\` — استرداد يدوي كامل`,
            `\`${OWNER_PREFIX}recover dry\` — تجربة بدون حفظ`,
            `\`${OWNER_PREFIX}recover channel <id>\` — قناة محددة`,
            `\`${OWNER_PREFIX}recover user <id>\` — مستخدم محدد`,
            `\`${OWNER_PREFIX}recover after <id>\` — بعد رسالة معينة`,
            `\`${OWNER_PREFIX}stop-recovery\` — إيقاف الاسترداد التلقائي`,
          ].join('\n'),
        },
      )
      .setFooter({ text: `المستخدم: ${message.author.tag}` })
      .setTimestamp();
    return message.channel.send({ embeds: [embed] });
  }

  if (cmd === 'add' || cmd === 'remove') {
    const userArg = args[1];
    const pts     = parseInt(args[2]);
    if (!userArg || isNaN(pts) || pts <= 0)
      return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}${cmd} @user <نقاط>\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (member.user.bot) return message.channel.send('❌ البوتات ما عندها نقاط.');
    if (!hasAllowedRole(member)) return message.channel.send('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');

    const delta  = cmd === 'add' ? pts : -pts;
    addPoints(member.id, guild.id, delta, `${cmd === 'add' ? 'إضافة' : 'سحب'} يدوي بالخاص`, message.author.id);
    const updated = getUser(member.id, guild.id);

    const embed = new EmbedBuilder()
      .setColor(cmd === 'add' ? COLOR_SUCCESS : COLOR_ERROR)
      .setTitle(cmd === 'add' ? '✅ تم إضافة النقاط' : '✅ تم سحب النقاط')
      .addFields(
        { name: '👤 العضو', value: `${member.user.tag}`, inline: true },
        { name: cmd === 'add' ? '➕ المضاف' : '➖ المسحوب', value: `**${pts}** نقطة`, inline: true },
        { name: '⭐ المجموع الآن', value: `**${updated.points}** نقطة`, inline: true },
      ).setTimestamp();

    await message.channel.send({ embeds: [embed] });
    if (cmd === 'add') await checkPromotion(client, member.id, guild.id, updated.points);
    return;
  }

  if (cmd === 'set') {
    const userArg = args[1];
    const pts     = parseInt(args[2]);
    if (!userArg || isNaN(pts) || pts < 0)
      return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}set @user <نقاط>\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (member.user.bot) return message.channel.send('❌ البوتات ما عندها نقاط.');
    if (!hasAllowedRole(member)) return message.channel.send('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');

    setPoints(member.id, guild.id, pts, 'تعيين يدوي بالخاص', message.author.id);
    const updated = getUser(member.id, guild.id);
    const embed = new EmbedBuilder()
      .setColor(COLOR_ORANGE)
      .setTitle('✏️ تم تعيين النقاط')
      .addFields(
        { name: '👤 العضو', value: `${member.user.tag}`, inline: true },
        { name: '⭐ النقاط الجديدة', value: `**${updated.points}** نقطة`, inline: true },
      ).setTimestamp();
    await message.channel.send({ embeds: [embed] });
    await checkPromotion(client, member.id, guild.id, updated.points);
    return;
  }

  if (cmd === 'reset') {
    const userArg = args[1];
    if (!userArg) return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}reset @user\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (member.user.bot) return message.channel.send('❌ البوتات ما عندها نقاط.');
    // تم حذف شرط الرتبة من هنا بنجاح

    const confirmEmbed = new EmbedBuilder()
      .setColor(COLOR_ERROR)
      .setTitle('⚠️ تأكيد الريست')
      .setDescription(`هل أنت متأكد من مسح **كل** بيانات **${member.user.tag}**؟`);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`confirm_reset_${member.id}`).setLabel('نعم، امسح').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('cancel_reset').setLabel('إلغاء').setStyle(ButtonStyle.Secondary),
    );
    return message.channel.send({ embeds: [confirmEmbed], components: [row] });
  }
  if (cmd === 'profile') {
    const userArg = args[1];
    if (!userArg) return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}profile @user\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (!hasAllowedRole(member)) return message.channel.send('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
    return sendProfile(message.channel, client, member, guild);
  }

  if (cmd === 'history') {
    const userArg = args[1];
    if (!userArg) return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}history @user\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (!hasAllowedRole(member)) return message.channel.send('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
    return sendHistory(message.channel, client, member, guild);
  }

  if (cmd === 'leaderboard' || cmd === 'lb') {
    return sendLeaderboard(message.channel, client, guild);
  }

  if (cmd === 'checkpromo') {
    const userArg = args[1];
    if (!userArg) return message.channel.send(`❌ الاستخدام: \`${OWNER_PREFIX}checkpromo @user\``);
    const member = await resolveMember(client, userArg, guild);
    if (!member) return message.channel.send('❌ ما قدرت أوجد العضو.');
    if (!hasAllowedRole(member)) return message.channel.send('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
    return sendPromoStatus(message.channel, member, guild);
  }

  if (cmd === 'action') {
  return moderationActions.execute(args.slice(1), message, client, guild);
  }

  if (cmd === 'recover') {
    const { runManualRecovery } = require('../utils/tracking/manualRecovery');

    const opts    = {};
    let   i       = 1; // start after 'recover'

    while (i < args.length) {
      const token = args[i]?.toLowerCase();

      if (token === 'dry') {
        opts.dryRun = true;
        i++;

      } else if (token === 'channel') {
        // collect channel IDs (can be multiple)
        opts.channelIds = opts.channelIds || [];
        i++;
        while (i < args.length && /^\d+$/.test(args[i])) {
          opts.channelIds.push(args[i]);
          i++;
        }

      } else if (token === 'user') {
        // collect user IDs (can be multiple, strip mention formatting)
        opts.userIds = opts.userIds || [];
        i++;
        while (i < args.length) {
          const raw = args[i].replace(/[<@!>]/g, '');
          if (/^\d+$/.test(raw)) { opts.userIds.push(raw); i++; }
          else break;
        }

      } else if (token === 'after') {
        i++;
        const sub = args[i]?.toLowerCase();
        if (sub === 'ts') {
          // after ts <timestamp_ms>
          i++;
          const ts = parseInt(args[i]);
          if (!isNaN(ts)) opts.afterTs = ts;
          i++;
        } else if (/^\d{17,20}$/.test(args[i])) {
          // after <messageId>
          opts.afterId = args[i];
          i++;
        } else {
          i++;
        }
      } else {
        i++;
      }
    }

    await message.channel.send('⏳ جاري التحضير... ستصلك تحديثات.').catch(() => {});
    runManualRecovery(client, message.author, opts).catch(err => {
      message.channel.send(`❌ خطأ في الاسترداد: ${err.message}`).catch(() => {});
    });
    return;
  }

  if (cmd === 'trackstatus') {
    const tDB      = require('../utils/tracking/trackingDB');
    const { resolveTrackingGuild } = require('../utils/tracking/pointsEngine');
    const guild = resolveTrackingGuild(client);
    if (!guild) {
      await message.channel.send('❌ ما لقيت سيرفر مثبّت فيه البوت يملك أي من القنوات المتتبَّعة.').catch(() => {});
      return;
    }
    const trackingChannelIds = getConfig(guild.id, 'TRACKING_CHANNEL_IDS');
    const lastOnline = tDB.getLastOnline();
    const lines = trackingChannelIds.map(id => {
      const cp = tDB.getCheckpoint(id);
      return `• <#${id}>: ${cp ? `\`${cp}\`` : '`لا يوجد checkpoint`'}`;
    });
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('📊 حالة نظام التتبع')
      .setDescription([
        `⏱️ آخر تشغيل: ${lastOnline ? `<t:${Math.floor(lastOnline/1000)}:F>` : '`لم يُحدَّد بعد`'}`,
        '',
        '**Checkpoints:**',
        ...lines,
        '',
        `💡 **أوامر الاسترداد:**`,
        `\`!recover\` — استرداد كامل`,
        `\`!recover dry\` — تجربة بدون حفظ`,
        `\`!recover channel <id>\` — قناة محددة`,
        `\`!recover user <id>\` — مستخدم محدد`,
        `\`!recover after <messageId>\` — بعد رسالة معينة`,
        `\`!recover after ts <timestamp>\` — بعد وقت معين`,
      ].join('\n'))
      .setTimestamp();
    return message.channel.send({ embeds: [embed] });
  }

  if (cmd === 'stop-recovery') {
    if (!isOwner(message.author.id)) return message.channel.send('❌ ليس لديك صلاحية.');

    if (!global.recoveryInProgress) {
      return message.channel.send('❌ لا توجد عملية استرداد تلقائي قيد التشغيل حالياً.');
    }

    global.shouldStopRecovery = true;

    const tDB = require('../utils/tracking/trackingDB');
    tDB.disableAutoRecovery();

    const embed = new EmbedBuilder()
      .setColor(COLOR_ERROR)
      .setTitle('⛔ إيقاف الاسترداد التلقائي')
      .setDescription([
        '✅ تم إرسال إشارة الإيقاف لعملية الاسترداد التلقائي.',
        '',
        'سيقوم النظام بـ:',
        '• إيقاف جلب الرسائل فوراً',
        '• حفظ آخر checkpoint للقناة الحالية',
        '• تعطيل الاسترداد التلقائي عند الإقلاع القادم',
        '',
        '> يمكنك إعادة تشغيل الاسترداد يدوياً لاحقاً بأمر `$recover`',
      ].join('\n'))
      .setTimestamp();

    return message.channel.send({ embeds: [embed] });
  }

  await message.channel.send(`❓ أمر غير معروف. اكتب \`${OWNER_PREFIX}panel\` لتفتح البانل.\nللاسترداد اكتب \`!trackstatus\`.`);
}

async function handleOwnerInteraction(interaction, client) {
  if (!interaction.isButton() && !interaction.isModalSubmit() && !interaction.isStringSelectMenu()) return;
  if (!isOwner(interaction.user.id)) return;

  const id = interaction.customId;

  if (interaction.isButton() && id === 'owner_panel_switch_guild') {
    await interaction.deferUpdate().catch(() => {});
    return sendGuildPicker(interaction.channel, client);
  }
  if (interaction.isStringSelectMenu() && id === 'owner_panel_select_guild') {
    const chosenId = interaction.values[0];
    const chosenGuild = client.guilds.cache.get(chosenId);
    if (!chosenGuild) return interaction.update({ content: '❌ هذا السيرفر ما عاد متاح.', components: [] });
    setOwnerActiveGuild(interaction.user.id, chosenId);
    await interaction.update({ content: `✅ تم التبديل إلى **${chosenGuild.name}**.`, embeds: [], components: [] }).catch(() => {});
    return sendMainPanel(interaction.channel, client, interaction.user.id);
  }

  const guild = await resolveGuild(client, interaction.user.id);
  if (!guild) {
    if (interaction.isButton() || interaction.isStringSelectMenu()) await interaction.deferUpdate().catch(() => {});
    return sendGuildPicker(interaction.channel, client);
  }

  if (id === 'owner_panel_leaderboard') {
    await interaction.deferReply();
    return sendLeaderboard(interaction.channel, client, guild)
      .then(() => interaction.editReply({ content: '✅', embeds: [], components: [] }))
      .catch(e => interaction.editReply('❌ خطأ.'));
  }

  const modalMap = {
    'owner_panel_add':        { title: '➕ إضافة نقاط',     action: 'add',        pts: true },
    'owner_panel_remove':     { title: '➖ سحب نقاط',        action: 'remove',     pts: true },
    'owner_panel_set':        { title: '✏️ تعيين نقاط',      action: 'set',        pts: true },
    'owner_panel_reset':      { title: '🔄 إعادة تعيين',     action: 'reset',      pts: false },
    'owner_panel_profile':    { title: '👤 بروفايل العضو',   action: 'profile',    pts: false },
    'owner_panel_history':    { title: '📜 سجل النقاط',      action: 'history',    pts: false },
    'owner_panel_checkpromo': { title: '⬆️ فحص الترقية',    action: 'checkpromo', pts: false },
  };

  if (interaction.isButton() && modalMap[id]) {
    const cfg   = modalMap[id];
    const modal = new ModalBuilder().setCustomId(`modal_${cfg.action}`).setTitle(cfg.title);

    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('modal_user')
        .setLabel('ID أو mention أو اسم العضو')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('مثال: 123456789 أو @username')
        .setRequired(true)
    ));

    if (cfg.pts) {
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('modal_points')
          .setLabel('عدد النقاط')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('مثال: 10')
          .setRequired(true)
      ));
    }

    return interaction.showModal(modal);
  }

  if (interaction.isModalSubmit()) {
    const action  = id.replace('modal_', '');
    const userArg = interaction.fields.getTextInputValue('modal_user');
    const ptsStr  = interaction.fields.fields.has('modal_points')
                      ? interaction.fields.getTextInputValue('modal_points')
                      : null;

    const member = await resolveMember(client, userArg, guild);
    if (!member) return interaction.reply({ content: '❌ ما قدرت أوجد العضو.' });

    await interaction.deferReply();

    if (action === 'add' || action === 'remove') {
      if (!hasAllowedRole(member)) return interaction.editReply('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
      const pts = parseInt(ptsStr);
      if (isNaN(pts) || pts <= 0) return interaction.editReply('❌ النقاط يجب أن تكون رقم موجب.');
      const delta = action === 'add' ? pts : -pts;
      addPoints(member.id, guild.id, delta, `${action === 'add' ? 'إضافة' : 'سحب'} من بانل الأونر`, interaction.user.id);
      const updated = getUser(member.id, guild.id);
      const embed = new EmbedBuilder()
        .setColor(action === 'add' ? COLOR_SUCCESS : COLOR_ERROR)
        .setTitle(action === 'add' ? '✅ تمت الإضافة' : '✅ تم السحب')
        .addFields(
          { name: '👤 العضو', value: member.user.tag, inline: true },
          { name: action === 'add' ? '➕' : '➖', value: `**${pts}** نقطة`, inline: true },
          { name: '⭐ المجموع', value: `**${updated.points}**`, inline: true },
        ).setTimestamp();
      await interaction.editReply({ embeds: [embed] });
      if (action === 'add') await checkPromotion(client, member.id, guild.id, updated.points);
      return;
    }

    if (action === 'set') {
      if (!hasAllowedRole(member)) return interaction.editReply('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
      const pts = parseInt(ptsStr);
      if (isNaN(pts) || pts < 0) return interaction.editReply('❌ النقاط يجب أن تكون رقم صحيح.');
      setPoints(member.id, guild.id, pts, 'تعيين من بانل الأونر', interaction.user.id);
      const updated = getUser(member.id, guild.id);
      const embed = new EmbedBuilder()
        .setColor(COLOR_ORANGE)
        .setTitle('✏️ تم تعيين النقاط')
        .addFields(
          { name: '👤 العضو', value: member.user.tag, inline: true },
          { name: '⭐ النقاط الجديدة', value: `**${updated.points}**`, inline: true },
        ).setTimestamp();
      await interaction.editReply({ embeds: [embed] });
      await checkPromotion(client, member.id, guild.id, updated.points);
      return;
    }

    if (action === 'reset') {
      // تم حذف شرط الرتبة من هنا بنجاح
      const confirmEmbed = new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle('⚠️ تأكيد الريست')
        .setDescription(`هل أنت متأكد من مسح كل بيانات **${member.user.tag}**؟`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`confirm_reset_${member.id}`).setLabel('نعم، امسح').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cancel_reset').setLabel('إلغاء').setStyle(ButtonStyle.Secondary),
      );
      return interaction.editReply({ embeds: [confirmEmbed], components: [row] });
    }

    if (action === 'profile') {
      if (!hasAllowedRole(member)) return interaction.editReply('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
      await sendProfile(interaction.channel, client, member, guild);
      return interaction.editReply({ content: '✅', embeds: [], components: [] });
    }

    if (action === 'history') {
      if (!hasAllowedRole(member)) return interaction.editReply('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
      await sendHistory(interaction.channel, client, member, guild);
      return interaction.editReply({ content: '✅', embeds: [], components: [] });
    }

    if (action === 'checkpromo') {
      if (!hasAllowedRole(member)) return interaction.editReply('❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.');
      await sendPromoStatus(interaction.channel, member, guild);
      return interaction.editReply({ content: '✅', embeds: [], components: [] });
    }
  }

  if (id.startsWith('confirm_reset_')) {
    const targetId = id.replace('confirm_reset_', '');
    const member   = await guild.members.fetch(targetId).catch(() => null);
    if (!member) return interaction.update({ content: '❌ ما قدرت أوجد العضو.', components: [] });
    // تم حذف شرط الرتبة من هنا بنجاح
    resetUser(targetId, guild.id, interaction.user.id);
    const embed = new EmbedBuilder()
      .setColor(COLOR_SUCCESS)
      .setDescription(`✅ تم مسح جميع بيانات **${member.user.tag}** بالكامل.`)
      .setTimestamp();
    return interaction.update({ embeds: [embed], components: [] });
  }

  if (id === 'cancel_reset') {
    return interaction.update({ content: '❌ تم إلغاء الريست.', embeds: [], components: [] });
  }

  if (id.startsWith('quick_add_') || id.startsWith('quick_remove_')) {
    const isAdd    = id.startsWith('quick_add_');
    const targetId = id.replace('quick_add_', '').replace('quick_remove_', '');
    const action   = isAdd ? 'add' : 'remove';

    const modal = new ModalBuilder()
      .setCustomId(`modal_${action}`)
      .setTitle(isAdd ? '➕ إضافة نقاط' : '➖ سحب نقاط');

    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('modal_user').setLabel('ID العضو')
          .setStyle(TextInputStyle.Short).setValue(targetId).setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('modal_points').setLabel('عدد النقاط')
          .setStyle(TextInputStyle.Short).setPlaceholder('مثال: 10').setRequired(true)
      ),
    );
    return interaction.showModal(modal);
  }

  if (id.startsWith('quick_history_')) {
    const targetId = id.replace('quick_history_', '');
    const member   = await guild.members.fetch(targetId).catch(() => null);
    if (!member) return interaction.reply({ content: '❌ ما قدرت أوجد العضو.' });
    if (!hasAllowedRole(member)) return interaction.reply({ content: '❌ هذا العضو لا يملك الرتبة المسموح لها بالمتابعة.' });
    await interaction.deferReply();
    await sendHistory(interaction.channel, client, member, guild);
    return interaction.editReply({ content: '✅', embeds: [], components: [] });
  }
}

module.exports = { handleTextCommand, handleOwnerInteraction };
