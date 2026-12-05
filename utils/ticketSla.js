const { getTicketsBreachingSla, claimSlaBreachAlert, releaseSlaBreachAlert, getTicketDepartment, addNotification } = require('./database');
const { getConfig } = require('./configResolver');
const { logError } = require('./errorTracking');

const positiveInt = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
const isEnabled = (v) => v === true || v === 'true' || v === 1 || v === '1';
const SNOWFLAKE = /^\d{17,20}$/;
const roleOk = (id) => SNOWFLAKE.test(String(id || ''));

async function resolveChannel(guild, channelId) {
  return guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
}

function pickStaffRoleId(guildId, ticket) {
  if (ticket.department_id) {
    const dep = getTicketDepartment(ticket.department_id, guildId);
    if (roleOk(dep?.staff_role_id)) return String(dep.staff_role_id);
  }
  const general = getConfig(guildId, 'TICKET_STAFF_ROLE_ID');
  return roleOk(general) ? String(general) : null;
}

async function checkSlaBreaches(client) {
  for (const guild of client.guilds.cache.values()) {
    if (!isEnabled(getConfig(guild.id, 'TICKET_SLA_ALERT_ENABLED'))) continue;
    const slaMinutes = positiveInt(getConfig(guild.id, 'TICKET_SLA_FIRST_RESPONSE_MINUTES'));
    if (!slaMinutes) continue;
    try {
      for (const ticket of getTicketsBreachingSla(guild.id, slaMinutes)) {
        await alertOne(guild, ticket, slaMinutes);
      }
    } catch (err) {
      logError('TicketSlaGuild', err, { guildId: guild.id }); // سيرفر واحد لا يوقف البقية
    }
  }
}

async function alertOne(guild, ticket, slaMinutes) {
  try {
    const channel = await resolveChannel(guild, ticket.channel_id);
    if (!channel) return;
    if (!claimSlaBreachAlert(ticket.id)) return; // أُجيب عليها/أُغلقت/سبقنا حجز آخر
    const roleId = pickStaffRoleId(guild.id, ticket);
    try {
      await channel.send({
        content: `${roleId ? `<@&${roleId}> ` : ''}⏱️ تذكرة #${ticket.id} لصاحبها <@${ticket.user_id}> بلا رد من الطاقم منذ أكثر من ${slaMinutes} دقيقة (هدف أول رد).`,
        allowedMentions: roleId ? { roles: [roleId] } : { parse: [] },
      });
    } catch (err) {
      releaseSlaBreachAlert(ticket.id);
      throw err;
    }
    try {
      addNotification(guild.id, null, `⏱️ تجاوز هدف أول رد — تذكرة #${ticket.id}`, `لم يرد الطاقم على التذكرة #${ticket.id} خلال ${slaMinutes} دقيقة.`, 'warning');
    } catch (err) {
      logError('TicketSlaNotify', err, { guildId: guild.id, ticketId: ticket.id });
    }
  } catch (err) {
    logError('TicketSlaAlert', err, { guildId: guild.id, ticketId: ticket.id });
  }
}

module.exports = { checkSlaBreaches };
