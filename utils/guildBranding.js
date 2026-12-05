const { getGuildBotProfile } = require('./database');

function parseColor(value, fallback = null) {
  if (!/^#[0-9a-f]{6}$/i.test(value || '')) return fallback;
  return parseInt(value.slice(1), 16);
}

function getGuildBranding(guildId) {
  const profile = getGuildBotProfile(guildId) || {};
  return {
    displayName: profile.display_name || 'Lyrix',
    avatar: profile.avatar_data || null,
    banner: profile.banner_data || null,
    color: parseColor(profile.accent_color, null),
    footer: profile.embed_footer || null,
    welcomeStyle: profile.welcome_style || 'classic',
  };
}

function applyGuildBranding(embed, guildId, { fallbackColor, footer, skipColor = false } = {}) {
  const brand = getGuildBranding(guildId);
  if (!skipColor) embed.setColor(brand.color ?? fallbackColor ?? 0x7f5af0);
  if (brand.footer || footer) embed.setFooter({ text: brand.footer || footer, iconURL: brand.avatar || undefined });
  if (brand.avatar && !embed.data.author) embed.setAuthor({ name: brand.displayName, iconURL: brand.avatar });
  return embed;
}

module.exports = { getGuildBranding, applyGuildBranding };
