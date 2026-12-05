const { getSlowmodeAutomation } = require('./database');

// Map<channelId, timestamp[]>
const channelActivity = new Map();
// Map<channelId, { active: bool, revertTimeout }>
const activeSlowmodes = new Map();

async function checkSlowmodeSpam(message) {
  if (!message.guild || message.author.bot) return;

  const settings = getSlowmodeAutomation(message.guild.id);
  if (!settings.enabled) return;

  const channelId = message.channel.id;
  const now = Date.now();

  let timestamps = channelActivity.get(channelId) || [];
  timestamps = timestamps.filter(ts => now - ts < settings.window_seconds * 1000);
  timestamps.push(now);
  channelActivity.set(channelId, timestamps);

  if (timestamps.length < settings.msg_threshold) return;
  if (activeSlowmodes.has(channelId)) return;

  channelActivity.set(channelId, []); // ريست بعد التفعيل

  try {
    await message.channel.setRateLimitPerUser(settings.slowmode_seconds, 'Slowmode Automation: سرعة رسائل غير طبيعية');
    activeSlowmodes.set(channelId, true);

    message.channel.send({
      content: `🐢 تم تفعيل سلو مود تلقائي (${settings.slowmode_seconds} ثانية) بسبب سرعة الرسائل — راح يرجع طبيعي بعد شوي.`,
    }).then(m => setTimeout(() => m.delete().catch(() => {}), 8000)).catch(() => {});

    setTimeout(async () => {
      activeSlowmodes.delete(channelId);
      const ch = message.guild.channels.cache.get(channelId);
      if (ch) await ch.setRateLimitPerUser(0, 'Slowmode Automation: رجوع للوضع الطبيعي').catch(() => {});
    }, settings.revert_after_seconds * 1000);
  } catch (err) {
    console.error('[SlowmodeAutomation]', err.message);
    activeSlowmodes.delete(channelId);
  }
}

module.exports = { checkSlowmodeSpam };
