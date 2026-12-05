const { SlashCommandBuilder, EmbedBuilder, PermissionsBitField } = require('discord.js');
const { getCommandSettings } = require('../utils/database');
const { COLOR_PRIMARY } = require('../utils/config');

const CATEGORIES = {
  points: ['points', 'leaderboard', 'profile', 'addpoints', 'removepoints', 'setpoints', 'resetpoints', 'season', 'daily', 'quests'],
  staff: ['request-promotion', 'demote', 'absence', 'achievements'],
  apply: ['setup-apply', 'result', 'apply-publish', 'apply-toggle', 'apply-blacklist'],
  bonus: ['points-bonus', 'points-bonus-status', 'points-bonus-stop'],
  islamic: ['setup-islamic', 'azkar', 'quran', 'prayer', 'play-quran', 'list-reciters', 'quran-queue', 'quran-skip', 'quran-stop', 'radio'],
  settings: ['settings', 'help'],
};

const STRINGS = {
  ar: { title: '📖 قائمة الأوامر', legend: '🔒 = معطّل مؤقتاً من لوحة التحكم (يراه الأدمن فقط)', general: '📦 عام', empty: 'لا توجد أوامر متاحة لك حالياً.',
        cats: { points: '⭐ النقاط والترتيب', staff: '🎖️ الطاقم', apply: '📋 التقديم', bonus: '🎁 البونص', islamic: '🕌 إسلامي', settings: '⚙️ إعدادات' } },
  en: { title: '📖 Command list', legend: '🔒 = temporarily disabled from the dashboard (admins only see these)', general: '📦 General', empty: 'No commands are available to you right now.',
        cats: { points: '⭐ Points & ranking', staff: '🎖️ Staff', apply: '📋 Applications', bonus: '🎁 Bonus', islamic: '🕌 Islamic', settings: '⚙️ Settings' } },
  fr: { title: '📖 Liste des commandes', legend: '🔒 = désactivée temporairement depuis le tableau de bord (visible uniquement par les admins)', general: '📦 Général', empty: 'Aucune commande disponible pour vous actuellement.',
        cats: { points: '⭐ Points et classement', staff: '🎖️ Équipe', apply: '📋 Candidatures', bonus: '🎁 Bonus', islamic: '🕌 Islamique', settings: '⚙️ Paramètres' } },
};

function pickLocale(locale) {
  const l = String(locale || '').toLowerCase();
  if (l.startsWith('ar')) return 'ar';
  if (l.startsWith('fr')) return 'fr';
  return l.startsWith('en') ? 'en' : 'ar'; // الافتراضي التاريخي للبوت: عربي
}

function usability(cmd, member, enabled) {
  const isAdmin = Boolean(member?.permissions?.has?.(PermissionsBitField.Flags.Administrator));
  if (isAdmin) return { visible: true, locked: !enabled };
  if (!enabled) return { visible: false, locked: true };
  const need = cmd.data.default_member_permissions;
  if (need != null && need !== '') {
    let bits;
    try { bits = BigInt(need); } catch { return { visible: false, locked: false }; }
    if (bits !== 0n && !member?.permissions?.has?.(bits)) return { visible: false, locked: false };
  }
  return { visible: true, locked: false };
}

function chunkLines(lines, max = 1000) {
  const chunks = []; let cur = '';
  for (const line of lines) {
    const l = line.length > max ? line.slice(0, max - 1) + '…' : line;
    if (cur && cur.length + 1 + l.length > max) { chunks.push(cur); cur = l; } else cur = cur ? `${cur}\n${l}` : l;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function buildHelp({ commands, member, guildId, locale, getSettings = getCommandSettings }) {
  const S = STRINGS[pickLocale(locale)];
  const byName = new Map(commands.map(c => [c.data.name, c]));
  const shown = new Set();
  const fields = [];
  const lineFor = (name) => {
    const cmd = byName.get(name);
    const u = usability(cmd, member, getSettings(name, guildId).enabled);
    if (!u.visible) return null;
    return `\`/${name}\`${u.locked ? ' 🔒' : ''} — ${cmd.data.description}`;
  };
  const push = (name, lines) => chunkLines(lines).forEach((v, i) => { if (fields.length < 24) fields.push({ name: i === 0 ? name : `${name} (${i + 1})`, value: v }); });

  for (const [key, names] of Object.entries(CATEGORIES)) {
    const lines = [];
    for (const n of names) { if (!byName.has(n)) continue; shown.add(n); const l = lineFor(n); if (l) lines.push(l); }
    if (lines.length) push(S.cats[key], lines);
  }
  const rest = [];
  for (const n of [...byName.keys()].sort()) { if (shown.has(n)) continue; const l = lineFor(n); if (l) rest.push(l); }
  if (rest.length) push(S.general, rest);

  return { title: S.title, legend: S.legend, fields, empty: fields.length === 0 ? S.empty : null };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('📖 قائمة بكل أوامر البوت'),

  async execute(interaction, client) {
    const h = buildHelp({ commands: [...client.commands.values()], member: interaction.member, guildId: interaction.guild.id, locale: interaction.locale });
    const embed = new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setTitle(h.title)
      .setThumbnail(client.user.displayAvatarURL())
      .setFooter({ text: 'Lyrix Bot' })
      .setTimestamp()
      .setDescription(h.empty || h.legend);
    if (h.fields.length) embed.addFields(h.fields);
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },

  _buildHelp: buildHelp, _usability: usability, _pickLocale: pickLocale,
};
