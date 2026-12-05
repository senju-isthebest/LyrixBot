'use strict';
const { PermissionFlagsBits } = require('discord.js');
const db = require('./database');
const { getConfig } = require('./configResolver');

const MAX_LINES = 8;

function isDashboardAdminMember(guild, member) {
  if (!guild || !member) return false;
  if (guild.ownerId && guild.ownerId === member.id) return true;
  if (member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  const reviewer = getConfig(guild.id, 'APPLICATION_REVIEWER_ROLE_ID');
  if (reviewer && member.roles?.cache?.has(reviewer)) return true;
  const adminRoles = getConfig(guild.id, 'ALLOWED_ADMIN_ROLE_IDS') || [];
  return adminRoles.some(r => member.roles?.cache?.has(r));
}

const ICON = { error: '🔴', warning: '🟠', success: '🟢', info: '🔵' };
const clip = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function buildDigestText(guildName, items, total) {
  const lines = items.slice(0, MAX_LINES).map(n => `${ICON[n.level] || '🔵'} ${clip(n.title, 80)}${n.body ? ` — ${clip(n.body, 100)}` : ''}`);
  const more = total > lines.length ? `\n… +${total - lines.length}` : '';
  return `🔔 **${clip(guildName, 60)}** — ${total}\n${lines.join('\n')}${more}`.slice(0, 1900);
}

async function runNotificationDigests(client, now = Date.now()) {
  const out = { sent: 0, skipped: 0, failed: 0 };
  try {
    for (const { guild_id: guildId, user_id: userId } of db.getNotificationDigestDue(now)) {
      try {
        const guild = client.guilds.cache.get(guildId);
        if (!guild) { out.skipped++; continue; } // سيرفر غير متاح الآن: لا حجز، تُعاد المحاولة لاحقاً
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member || !isDashboardAdminMember(guild, member)) { out.skipped++; continue; }
        if (!db.claimNotificationDigest(userId, guildId, now)) { out.skipped++; continue; }
        const prefs = db.getNotificationPrefs(userId, guildId, now);
        if (prefs.muted) { out.skipped++; continue; }
        const total = db.getUnreadNotificationCount(userId, guildId, { minLevel: prefs.min_level });
        if (!total) { out.skipped++; continue; }
        const items = db.getNotifications(userId, guildId, MAX_LINES, { unreadOnly: true, minLevel: prefs.min_level });
        await member.send({ content: buildDigestText(guild.name, items, total), allowedMentions: { parse: [] } });
        out.sent++;
      } catch { out.failed++; }
    }
  } catch (err) { console.error('[NotificationDigest]', err.message); }
  return out;
}

module.exports = { runNotificationDigests, isDashboardAdminMember, buildDigestText };
