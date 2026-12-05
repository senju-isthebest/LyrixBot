'use strict';
const { logError } = require('./errorTracking');
const applyTypes = require('../../utils/applyTypes');

async function decideApplication({ db, discordApi, guildId, applicationId, decision, reason, actorId }) {
  const status = decision === 'accept' ? 'accepted' : 'rejected';
  const application = db.getApplicationById(applicationId, guildId);
  if (!application) return { ok: false, code: 'not_found' };

  const claimed = db.resolveApplication(applicationId, status, actorId, reason || null, guildId);
  if (!claimed) return { ok: false, code: 'already_decided' };

  // نوع محذوف/مجهول من الإعداد: لا ننهار بعد حجز القرار
  const type = applyTypes.resolveType(guildId, application.type) || { label: application.type };
  const accepted = status === 'accepted';

  let roleAssigned = false;
  if (accepted) {
    for (const roleId of applyTypes.getApprovedRoleIds(guildId, application.type)) {
      try { await discordApi.addGuildMemberRole(guildId, application.user_id, roleId); roleAssigned = true; }
      catch (err) { logError('AdminDecideRoleAssign', err, { guildId, applicationId: application.id, roleId }); }
    }
  }

  if (application.log_channel_id && application.log_message_id) {
    try {
      await discordApi.editChannelMessage(application.log_channel_id, application.log_message_id, {
        components: [{ type: 1, components: [
          { type: 2, style: 3, custom_id: `apply_accept_${applicationId}`, label: '✅ قبول', disabled: true },
          { type: 2, style: 4, custom_id: `apply_reject_${applicationId}`, label: '❌ رفض', disabled: true },
        ] }],
      });
    } catch { /* رسالة قد تكون حُذفت يدوياً */ }
  }

  if (db.getDmPreference(application.user_id, guildId)) {
    try {
      await discordApi.sendDM(application.user_id, { embeds: [{
        title: accepted ? `✅ تم قبولك كـ${type.label}` : `❌ تم رفض طلبك كـ${type.label}`,
        description: reason ? `**السبب:** ${reason}` : undefined,
        color: accepted ? 0x57F287 : 0xED4245,
      }] });
    } catch { /* الخاص مقفول */ }
  }

  db.addNotification(guildId, application.user_id,
    accepted ? `تم قبولك — ${type.label}` : `تم رفض طلبك — ${type.label}`, reason, accepted ? 'success' : 'error');

  return { ok: true, accepted, roleAssigned, application };
}

module.exports = { decideApplication };
