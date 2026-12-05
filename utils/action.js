const ms = require('ms');
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { COLOR_ERROR, COLOR_SUCCESS } = require('./config');

module.exports = {
  async execute(args, message, client, guild) {
    if (!guild) {
      return message.reply('❌ ما قدرت أوصل للسيرفر — استخدم `!servers` لاختيار سيرفر أولاً.');
    }

    const subCommand = args[0]?.toLowerCase();
    const validCommands = ['timeout', 'mutechannel', 'hidechannel', 'untimeout', 'unmutechannel', 'unhidechannel', 'addrole', 'removerole'];

    if (!subCommand || !validCommands.includes(subCommand)) {
      return sendHelpEmbed(message, subCommand);
    }

    try {
      switch (subCommand) {
        case 'timeout':       return await handleTimeout(args, message, client, guild);
        case 'mutechannel':   return await handleMuteChannel(args, message, client, guild);
        case 'hidechannel':   return await handleHideChannel(args, message, client, guild);
        case 'untimeout':     return await handleUntimeout(args, message, client, guild);
        case 'unmutechannel': return await handleUnmuteChannel(args, message, client, guild);
        case 'unhidechannel': return await handleUnhideChannel(args, message, client, guild);
        case 'addrole':       return await handleAddRole(args, message, client, guild);
        case 'removerole':    return await handleRemoveRole(args, message, client, guild);
      }
    } catch (err) {
      console.error(`[$action:${subCommand}]`, err);
      return message.reply({
        embeds: [new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle('❌ خطأ في التنفيذ')
          .setDescription(`\`\`\`${err.message}\`\`\``)
          .setTimestamp(),
        ],
      });
    }
  },
};

function successEmbed(title, desc) {
  return new EmbedBuilder().setColor(COLOR_SUCCESS).setTitle(title).setDescription(desc).setTimestamp();
}

function errorEmbed(title, desc) {
  return new EmbedBuilder().setColor(COLOR_ERROR).setTitle(title).setDescription(desc).setTimestamp();
}

async function sendHelpEmbed(message, invalidArg) {
  const header = invalidArg
    ? `❌ **Invalid sub-command:** \`${invalidArg}\`\n⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯\n`
    : '';

  const embed = new EmbedBuilder()
    .setColor(0x1A1A2E)
    .setTitle('🛡️ $action — Executive Command Interface')
    .setDescription(
      header +
      '**Advanced Moderation & Server Utility System**\n' +
      '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯'
    )
    .addFields(
      {
        name: '⏱️ Timeout Management',
        value:
          '```prolog\n' +
          `$action timeout <userId> [duration]\n` +
          `$action untimeout <userId>\n` +
          '```\n' +
          '`timeout` — Restrict member from all channels\n' +
          '`untimeout` — Lift active timeout (skips if not timed out)\n' +
          '> Default: `2h` • Requires `ModerateMembers`',
        inline: false,
      },
      {
        name: '🔇 Channel Mute / Unmute',
        value:
          '```prolog\n' +
          `$action mutechannel <userId> <duration> <channelId>\n` +
          `$action unmutechannel <userId> <channelId>\n` +
          '```\n' +
          '`mutechannel` — Deny SendMessages/AddReactions for member\n' +
          '`unmutechannel` — Remove member\'s custom SendMessages override\n' +
          '> Default duration: `1h` • Requires `ManageChannels`',
        inline: false,
      },
      {
        name: '👻 Channel Hide / Unhide',
        value:
          '```prolog\n' +
          `$action hidechannel <userId> <duration> <channelId>\n` +
          `$action unhidechannel <userId> <channelId>\n` +
          '```\n' +
          '`hidechannel` — Deny ViewChannel for member\n' +
          '`unhidechannel` — Remove member\'s custom ViewChannel override\n' +
          '> Default duration: `1h` • Requires `ManageChannels`',
        inline: false,
      },
      {
        name: '🎖️ Role Management (Hierarchy-Aware)',
        value:
          '```prolog\n' +
          `$action addrole <userId> <roleId>\n` +
          `$action removerole <userId> <roleId>\n` +
          '```\n' +
          '`addrole` — Assign role with hierarchy enforcement\n' +
          '`removerole` — Strip role with hierarchy enforcement\n' +
          '> ⚠️ Bot must be hierarchically above the target role\n' +
          '> Requires `ManageRoles`',
        inline: false,
      },
    )
    .setFooter({
      text: 'System Architecture • Lyrix Bot',
      iconURL: message.author.displayAvatarURL(),
    })
    .setTimestamp();

  return message.reply({ embeds: [embed] });
}

async function botHasPermission(guild, perm) {
  return guild.members.me.permissions.has(perm);
}

async function validateRoleHierarchy(guild, targetRole, executorId) {
  const botMember = await guild.members.fetch(guild.client.user.id);
  if (botMember.roles.highest.position <= targetRole.position) {
    return { ok: false, reason: '❌ رتبة البوت أقل من رتبة الهدف — لا يمكن التعامل مع هذه الرتبة.' };
  }
  if (executorId) {
    try {
      const executor = await guild.members.fetch(executorId);
      if (executor.roles.highest.position <= targetRole.position) {
        return { ok: false, reason: '❌ رتبتك أقل من رتبة الهدف — لا يمكنك التعامل مع هذه الرتبة.' };
      }
    } catch {}
  }
  return { ok: true };
}

async function handleTimeout(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ModerateMembers))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ModerateMembers`.')] });
  }

  const userId = args[1];
  const durationRaw = args[2] || '2h';
  const reason = args.slice(3).join(' ') || 'بدون سبب';

  if (!userId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action timeout <userId> [duration]`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  if (!member.moderatable) {
    return message.reply({ embeds: [errorEmbed('❌ لا يمكن التقييد', 'رتبة العضو أعلى من رتبة البوت أو لا يمكن تقييده.')] });
  }

  const durationMs = ms(durationRaw);
  if (!durationMs || durationMs < 5000 || durationMs > 2419200000) {
    return message.reply({ embeds: [errorEmbed('❌ مدة غير صالحة', 'المدة يجب أن تكون بين 5 ثوان و 28 يوماً.\nمثال: `1m`, `30m`, `2h`, `7d`')] });
  }

  await member.timeout(durationMs, reason);
  return message.reply({
    embeds: [successEmbed('⏱️ تم التقييد', `${member.user.tag} — \`${durationRaw}\`\nالسبب: ${reason}`)],
  });
}

async function handleUntimeout(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ModerateMembers))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ModerateMembers`.')] });
  }

  const userId = args[1];
  if (!userId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action untimeout <userId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  if (!member.communicationDisabledUntilTimestamp || member.communicationDisabledUntilTimestamp < Date.now()) {
    return message.reply({
      embeds: [errorEmbed('⏭️ لا يوجد تقييد نشط', `${member.user.tag} ليس مقيداً حالياً.`)],
    });
  }

  await member.timeout(null);
  return message.reply({
    embeds: [successEmbed('✅ تم فك التقييد', `تم رفع التقييد عن ${member.user.tag} بنجاح.`)],
  });
}

async function handleMuteChannel(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageChannels))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageChannels`.')] });
  }

  const userId = args[1];
  const durationRaw = args[2] || '1h';
  const channelId = args[3];

  if (!userId || !channelId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action mutechannel <userId> <duration> <channelId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return message.reply({ embeds: [errorEmbed('❌ قناة غير صالحة', 'يرجى تحديد ID قناة نصية صحيح.')] });
  }

  const durationMs = ms(durationRaw);
  if (!durationMs) {
    return message.reply({ embeds: [errorEmbed('❌ مدة غير صالحة', 'مثال: `1m`, `30m`, `1h`, `1d`')] });
  }

  await channel.permissionOverwrites.edit(member, {
    SendMessages: false,
    AddReactions: false,
  });

  message.reply({
    embeds: [successEmbed('🚫 تم التقييد', `تم تقييد ${member.user.tag} في <#${channel.id}> لمدة \`${durationRaw}\``)],
  });

  setTimeout(async () => {
    await channel.permissionOverwrites.delete(member.id).catch(() => {});
  }, durationMs);
}

async function handleUnmuteChannel(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageChannels))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageChannels`.')] });
  }

  const userId = args[1];
  const channelId = args[2];

  if (!userId || !channelId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action unmutechannel <userId> <channelId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return message.reply({ embeds: [errorEmbed('❌ قناة غير صالحة', 'يرجى تحديد ID قناة نصية صحيح.')] });
  }

  const overwrites = channel.permissionOverwrites.cache.get(member.id);
  if (!overwrites) {
    return message.reply({
      embeds: [errorEmbed('⏭️ لا يوجد override', `${member.user.tag} ليس لديه صلاحيات مخصصة في <#${channel.id}>.`)],
    });
  }

  await channel.permissionOverwrites.delete(member.id);
  return message.reply({
    embeds: [successEmbed('🔊 تم فك الكتم', `تمت إزالة صلاحيات ${member.user.tag} المخصصة في <#${channel.id}> بنجاح.`)],
  });
}

async function handleHideChannel(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageChannels))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageChannels`.')] });
  }

  const userId = args[1];
  const durationRaw = args[2] || '1h';
  const channelId = args[3];

  if (!userId || !channelId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action hidechannel <userId> <duration> <channelId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel) {
    return message.reply({ embeds: [errorEmbed('❌ قناة غير صالحة', 'يرجى تحديد ID قناة صحيح.')] });
  }

  const durationMs = ms(durationRaw);
  if (!durationMs) {
    return message.reply({ embeds: [errorEmbed('❌ مدة غير صالحة', 'مثال: `1m`, `30m`, `1h`, `1d`')] });
  }

  await channel.permissionOverwrites.edit(member, { ViewChannel: false });

  message.reply({
    embeds: [successEmbed('👻 تم الإخفاء', `تم إخفاء <#${channel.id}> عن ${member.user.tag} لمدة \`${durationRaw}\``)],
  });

  setTimeout(async () => {
    await channel.permissionOverwrites.delete(member.id).catch(() => {});
  }, durationMs);
}

async function handleUnhideChannel(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageChannels))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageChannels`.')] });
  }

  const userId = args[1];
  const channelId = args[2];

  if (!userId || !channelId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action unhidechannel <userId> <channelId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel) {
    return message.reply({ embeds: [errorEmbed('❌ قناة غير صالحة', 'يرجى تحديد ID قناة صحيح.')] });
  }

  const overwrites = channel.permissionOverwrites.cache.get(member.id);
  if (!overwrites) {
    return message.reply({
      embeds: [errorEmbed('⏭️ لا يوجد override', `${member.user.tag} ليس لديه صلاحيات مخصصة في <#${channel.id}>.`)],
    });
  }

  await channel.permissionOverwrites.delete(member.id);
  return message.reply({
    embeds: [successEmbed('👁️ تم إظهار القناة', `تمت إزالة صلاحيات ${member.user.tag} المخصصة في <#${channel.id}> بنجاح.`)],
  });
}

async function handleAddRole(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageRoles))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageRoles`.')] });
  }

  const userId = args[1];
  const roleId = args[2];

  if (!userId || !roleId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action addrole <userId> <roleId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const role = guild.roles.cache.get(roleId);
  if (!role) {
    return message.reply({ embeds: [errorEmbed('❌ رتبة غير موجودة', 'لم يتم العثور على الرتبة. تأكد من صحة الـ ID.')] });
  }

  const hierarchy = await validateRoleHierarchy(guild, role, message.author.id);
  if (!hierarchy.ok) {
    return message.reply({ embeds: [errorEmbed('❌ تسلسل الرتب', hierarchy.reason)] });
  }

  if (member.roles.cache.has(roleId)) {
    return message.reply({ embeds: [errorEmbed('⚠️ الرتبة موجودة مسبقاً', `${member.user.tag} يمتلك هذه الرتبة بالفعل.`)] });
  }

  await member.roles.add(role, `تمت الإضافة بواسطة ${message.author.tag}`);
  return message.reply({
    embeds: [successEmbed('✅ تمت الإضافة', `تم إضافة رتبة <@&${roleId}> إلى ${member.user.tag}`)],
  });
}

async function handleRemoveRole(args, message, client, guild) {
  if (!(await botHasPermission(guild, PermissionFlagsBits.ManageRoles))) {
    return message.reply({ embeds: [errorEmbed('❌ صلاحية مفقودة', 'البوت لا يملك صلاحية `ManageRoles`.')] });
  }

  const userId = args[1];
  const roleId = args[2];

  if (!userId || !roleId) {
    return message.reply({ embeds: [errorEmbed('❌ خطأ في الإدخال', '`$action removerole <userId> <roleId>`')] });
  }

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return message.reply({ embeds: [errorEmbed('❌ عضو غير موجود', 'لم يتم العثور على العضو في السيرفر.')] });
  }

  const role = guild.roles.cache.get(roleId);
  if (!role) {
    return message.reply({ embeds: [errorEmbed('❌ رتبة غير موجودة', 'لم يتم العثور على الرتبة. تأكد من صحة الـ ID.')] });
  }

  const hierarchy = await validateRoleHierarchy(guild, role, message.author.id);
  if (!hierarchy.ok) {
    return message.reply({ embeds: [errorEmbed('❌ تسلسل الرتب', hierarchy.reason)] });
  }

  if (!member.roles.cache.has(roleId)) {
    return message.reply({ embeds: [errorEmbed('⚠️ الرتبة غير موجودة', `${member.user.tag} لا يمتلك هذه الرتبة.`)] });
  }

  await member.roles.remove(role, `تمت الإزالة بواسطة ${message.author.tag}`);
  return message.reply({
    embeds: [successEmbed('✅ تمت الإزالة', `تمت إزالة رتبة <@&${roleId}> من ${member.user.tag}`)],
  });
}
