const { getApplySettings, setApplyPanelRef } = require('./database');
const { buildApplyPanel } = require('./applyPanel');

const THROTTLE_MS = 8000;
const lastRepost = new Map();

async function maybeRepostStickyPanel(message, client) {
  if (!message.guild) return;
  if (message.author.bot) return;

  const settings = getApplySettings(message.guild.id);
  if (!settings.panel_channel_id || !settings.panel_message_id) return;
  if (message.channel.id !== settings.panel_channel_id) return;

  // لو الرسالة الجديدة هي نفسها البانل (نادر) تجاهل
  if (message.id === settings.panel_message_id) return;

  const now = Date.now();
  const last = lastRepost.get(message.guild.id) || 0;
  if (now - last < THROTTLE_MS) return;
  lastRepost.set(message.guild.id, now);

  try {
    const channel = message.channel;
    const oldMsg = await channel.messages.fetch(settings.panel_message_id).catch(() => null);
    if (oldMsg) await oldMsg.delete().catch(() => {});

    const payload = buildApplyPanel(!!settings.is_open, message.guild.id);
    const newMsg = await channel.send(payload);
    setApplyPanelRef(message.guild.id, channel.id, newMsg.id);
  } catch (err) {
    console.error('[StickyPanel] فشل إعادة النشر:', err);
  }
}

module.exports = { maybeRepostStickyPanel };
