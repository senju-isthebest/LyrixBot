const {
  joinVoiceChannel, createAudioPlayer, createAudioResource,
  AudioPlayerStatus, VoiceConnectionStatus, entersState,
  NoSubscriberBehavior, StreamType,
} = require('@discordjs/voice');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require('discord.js');
const { spawn }   = require('child_process');
const ffmpegPath   = require('ffmpeg-static');

const { resolveAudioUrl, fetchAudioStream, clearCache } = require('./audioResolver');
const reciters = require('./reciters');
const surahs   = require('./surahs');
const { applyGuildBranding } = require('../guildBranding');

const playerState = new Map();

const FOOTER_TEXT   = process.env.FOOTER_TEXT || '✨ Lyrix Bot';
const SUPPORT_URL   = process.env.SUPPORT_URL || undefined;
const COLOR_PLAYING = 0x1DB954;
const COLOR_PAUSED  = 0xF39C12;
const COLOR_STOPPED = 0xED4245;

function findReciter(query) {
  if (!query) return null;
  const q = query.toLowerCase().trim();
  return reciters.find(r =>
    r.id === q ||
    r.nameAr.includes(query) ||
    r.nameEn.toLowerCase().includes(q) ||
    r.tags.some(t => t.toLowerCase().includes(q))
  ) || null;
}

function findSurah(query) {
  if (!query) return null;
  const num = parseInt(query);
  if (!isNaN(num) && num >= 1 && num <= 114) return surahs.find(s => s.number === num);
  const q = query.toLowerCase().trim();
  return surahs.find(s => s.nameAr.includes(query) || s.nameEn.toLowerCase().includes(q)) || null;
}

function formatTime(ms) {
  if (!ms || ms < 0) return '00:00';
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function progressBar(elapsed) {
  const BARS = ['▰▱▱▱▱▱▱▱▱▱','▰▰▱▱▱▱▱▱▱▱','▰▰▰▱▱▱▱▱▱▱','▰▰▰▰▱▱▱▱▱▱','▰▰▰▰▰▱▱▱▱▱','▰▰▰▰▰▰▱▱▱▱','▰▰▰▰▰▰▰▱▱▱','▰▰▰▰▰▰▰▰▱▱','▰▰▰▰▰▰▰▰▰▱','▰▰▰▰▰▰▰▰▰▰'];
  const idx = Math.floor((Date.now() / 3000) % BARS.length);
  return `\`${formatTime(elapsed)}\` ${BARS[idx]} 🔴 Live`;
}

function buildNowPlayingEmbed(client, state, guildName, guildId = null) {
  const { reciter, surahNum, paused, volume, queue, loop, source } = state;
  const surah   = surahs.find(s => s.number === surahNum);
  const elapsed = state.startedAt ? Date.now() - state.startedAt : 0;
  const status  = paused ? '⏸️ متوقف مؤقتاً' : '▶️ يعزف الآن';
  const sourceLabel = source === 'stream-live' ? '📻 بث مباشر' : `✅ ${source || 'cdn'}`;

  const queueStr = queue.length > 0
    ? queue.slice(0, 4).map((n, i) => {
        const s = surahs.find(x => x.number === n);
        return `\`${i + 1}.\` ${s?.nameAr || n}`;
      }).join('\n') + (queue.length > 4 ? `\n*+${queue.length - 4} أخرى*` : '')
    : '`فارغ`';

  const embed = new EmbedBuilder()
    .setColor(paused ? COLOR_PAUSED : COLOR_PLAYING)
    .setAuthor({ name: `📻 مشغل القرآن — ${guildName}`, iconURL: client.user.displayAvatarURL({ size: 256 }), url: SUPPORT_URL })
    .setTitle(`📖 ${surah?.nameAr || `سورة ${surahNum}`}`)
    .setDescription(
      `> **${surah?.nameEn || ''}** • ${surah?.type || ''} • ${surah?.ayahs || ''} آية\n\n` +
      `**${status}** — ${sourceLabel}\n${progressBar(elapsed)}`
    )
    .setThumbnail(reciter.photo || client.user.displayAvatarURL())
    .addFields(
      { name: '🎙️ القارئ',        value: `**${reciter.nameAr}**\n*${reciter.nameEn}*\n🔖 ${reciter.rewaya}`, inline: true },
      { name: '📊 الحالة',         value: [`🔊 الصوت: \`${Math.round((volume || 1) * 100)}%\``, `🔁 تكرار: \`${loop ? 'ON ✅' : 'OFF ❌'}\``, `⏱️ \`${formatTime(elapsed)}\``].join('\n'), inline: true },
      { name: `📋 الانتظار (${queue.length})`, value: queueStr, inline: false },
    )
    .setTimestamp();
  return guildId
    ? applyGuildBranding(embed, guildId, { skipColor: true, footer: FOOTER_TEXT })
    : embed.setFooter({ text: FOOTER_TEXT });
}

function buildControls(state) {
  const { paused, loop, queue } = state;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('quran_prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quran_pause_resume').setEmoji(paused ? '▶️' : '⏸️').setLabel(paused ? 'استئناف' : 'إيقاف مؤقت').setStyle(paused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('quran_stop').setEmoji('⏹️').setLabel('إيقاف').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('quran_next').setEmoji('⏭️').setStyle(ButtonStyle.Secondary).setDisabled(queue.length === 0),
    new ButtonBuilder().setCustomId('quran_loop').setEmoji('🔁').setLabel(loop ? 'تكرار: ON' : 'تكرار: OFF').setStyle(loop ? ButtonStyle.Success : ButtonStyle.Secondary),
  );
}

function buildVolumeRow(state) {
  const vol = Math.round((state.volume || 1) * 100);
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('quran_vol_down').setEmoji('🔉').setLabel('-10%').setStyle(ButtonStyle.Secondary).setDisabled(vol <= 10),
    new ButtonBuilder().setCustomId('quran_vol_up').setEmoji('🔊').setLabel('+10%').setStyle(ButtonStyle.Secondary).setDisabled(vol >= 200),
    new ButtonBuilder().setCustomId('quran_queue_view').setEmoji('📋').setLabel('القائمة').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quran_add_next').setEmoji('➕').setLabel('إضافة').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('quran_shuffle').setEmoji('🔀').setLabel('عشوائي').setStyle(ButtonStyle.Secondary),
  );
}

function makeResource(url, headers = {}) {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) {
    throw new Error(`makeResource: invalid url — "${url}"`);
  }

  console.log(`[Player] 🎵 Spawning ffmpeg for: ${url.slice(0, 80)}`);

  // بناء -headers string لـ ffmpeg
  const headerLines = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n');

  const ffmpegArgs = [
    '-loglevel',             'quiet',
    '-nostats',
    '-reconnect',            '1',
    '-reconnect_streamed',   '1',
    '-reconnect_delay_max',  '5',
    '-reconnect_at_eof',     '0',
    // تقليل وقت البداية
    '-analyzeduration',      '0',
    '-probesize',            '32',
    '-headers',              (headerLines || '') + 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36\r\n',
    // المدخل
    '-i',                    url,
    // الإخراج: Opus داخل OGG
    '-c:a',    'libopus',
    '-b:a',    '128k',
    '-ar',     '48000',
    '-ac',     '2',
    '-f',      'ogg',
    'pipe:1',
  ];

  const ffmpeg = spawn(ffmpegPath, ffmpegArgs, {
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  ffmpeg.on('close', (code) => {
    if (code !== 0 && code !== null) {
      console.log(`[Player] ffmpeg exited code=${code} for: ${url.slice(0, 60)}`);
    }
  });

  ffmpeg.on('error', (err) => {
    console.error(`[Player] ffmpeg spawn error: ${err.message}`);
  });

  const resource = createAudioResource(ffmpeg.stdout, {
    inputType:    StreamType.OggOpus,
    inlineVolume: true,
  });

  resource._ffmpeg = ffmpeg;

  console.log(`[Player] ✅ ffmpeg started (OggOpus), resource ready`);
  return resource;
}

async function advanceQueue(client, guildId, reason = 'idle') {
  const st = playerState.get(guildId);
  if (!st) {
    console.log(`[Player] advanceQueue(${guildId}): no state found, skipping`);
    return;
  }

  const elapsed = Date.now() - (st.startedAt || 0);

  if (elapsed < 10000 && reason === 'idle') {
    console.log(`[Player] ⚠️ False Idle ignored (elapsed=${elapsed}ms < 10000ms)`);
    // أعِد تشغيل resource إذا كان ffmpeg لا يزال يعمل
    const st2 = playerState.get(guildId);
    if (st2 && st2.player === st.player) {
      const ffmpegProc = st2.player.state?.resource?._ffmpeg;
      if (ffmpegProc && !ffmpegProc.killed) {
        console.log(`[Player] 🔄 ffmpeg still running — waiting for audio...`);
        return; // ffmpeg لا يزال يعمل، انتظر
      }
    }
    return;
  }

  if (st.source === 'stream-live' && elapsed < 60000 && reason === 'idle') {
    console.log(`[Player] ⚠️ Live stream dropped early (elapsed=${elapsed}ms) — reconnecting...`);
    try {
      const resource = makeResource(st.resolvedUrl, {});
      resource.volume?.setVolume(st.volume || 1);
      st.player.play(resource);
      st.startedAt = Date.now();
      console.log(`[Player] ✅ Live stream reconnected`);
    } catch (err) {
      console.error(`[Player] ❌ Live stream reconnect failed: ${err.message}`);
      await _sendStopped(client, st, '❌ انقطع البث المباشر.');
      _cleanupState(guildId, st);
    }
    return;
  }

  if (st.paused) {
    console.log(`[Player] advanceQueue: player is paused, skipping advance`);
    return;
  }

  console.log(`[Player] advanceQueue triggered (reason=${reason}, queue=${st.queue.length})`);

  if (st.loop) {
    console.log(`[Player] 🔁 Loop mode — replaying surah ${st.surahNum}`);
    clearCache(st.reciter.id, st.surahNum);

    try {
      const resolved = await resolveAudioUrl(st.reciter, st.surahNum, true);
      if (!resolved || !resolved.url) {
        console.error(`[Player] ❌ Loop: failed to resolve URL for surah ${st.surahNum}`);
        await _sendStopped(client, st, `❌ فشل إعادة تحميل السورة ${st.surahNum}`);
        _cleanupState(guildId, st);
        return;
      }

      const resource = makeResource(resolved.url, resolved.headers);
      resource.volume?.setVolume(st.volume || 1);

      // قتل ffmpeg القديم إذا كان لا يزال يعمل
      try { st.player.state?.resource?._ffmpeg?.kill('SIGKILL'); } catch (_) {}

      st.player.play(resource);
      st.startedAt = Date.now();
      st.source    = resolved.label;

      console.log(`[Player] ✅ Loop replay started — ${resolved.label}`);
      await _updatePanel(client, st);
    } catch (err) {
      console.error(`[Player] ❌ Loop replay error: ${err.message}`);
      await _sendStopped(client, st, `❌ انقطع الصوت أثناء التكرار: ${err.message}`);
      _cleanupState(guildId, st);
    }
    return;
  }

  if (st.queue.length > 0) {
    const nextNum = st.queue.shift();
    console.log(`[Player] ⏭️ Advancing to surah ${nextNum} (${st.queue.length} remaining in queue)`);

    try {
      const resolved = await resolveAudioUrl(st.reciter, nextNum);
      if (!resolved || !resolved.url) {
        console.error(`[Player] ❌ Failed to resolve URL for next surah ${nextNum}`);
        await _sendStopped(client, st, `❌ فشل تحميل السورة ${nextNum}`);
        _cleanupState(guildId, st);
        return;
      }

      const resource = makeResource(resolved.url, resolved.headers);
      resource.volume?.setVolume(st.volume || 1);

      // قتل ffmpeg القديم إذا كان لا يزال يعمل
      try { st.player.state?.resource?._ffmpeg?.kill('SIGKILL'); } catch (_) {}

      st.surahNum  = nextNum;
      st.startedAt = Date.now();
      st.source    = resolved.label;
      st.paused    = false;

      st.player.play(resource);

      console.log(`[Player] ✅ Now playing surah ${nextNum} — ${resolved.label}`);
      await _updatePanel(client, st);
    } catch (err) {
      console.error(`[Player] ❌ Queue advance error: ${err.message}`);
      await _sendStopped(client, st, `❌ فشل تشغيل السورة ${nextNum}: ${err.message}`);
      _cleanupState(guildId, st);
    }
    return;
  }

  console.log(`[Player] ✅ Queue finished for guild ${guildId}`);
  await _sendStopped(client, st, null);
  _cleanupState(guildId, st);
}

function _cleanupState(guildId, st) {
  playerState.delete(guildId);
  try { st?.player?.state?.resource?._ffmpeg?.kill('SIGKILL'); } catch (_) {}
  try { st?.player?.stop(true); } catch (_) {}
  try { st?.connection?.destroy(); } catch (_) {}
  console.log(`[Player] 🧹 State cleaned for guild ${guildId}`);
}

async function playSurah(client, voiceChannel, reciter, surahNumber, opts = {}) {
  const guildId = voiceChannel.guild.id;

  console.log(`[Player] ▶️ playSurah called — guild=${guildId} reciter=${reciter.id} surah=${surahNumber}`);

  const perms = voiceChannel.permissionsFor(voiceChannel.guild.members.me);
  if (!perms?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) {
    return { success: false, error: '❌ لا أملك صلاحية الدخول أو الكلام في هذه القناة.' };
  }

  const existingState = playerState.get(guildId);
  if (existingState) {
    const isSameSurah = existingState.surahNum === surahNumber && existingState.reciter.id === reciter.id;
    if (isSameSurah && !opts._forceNew) {
      console.log(`[Player] ⚠️ playSurah called for same surah that's already playing — ignoring`);
      return { success: true, state: existingState, resolved: null };
    }
    // إيقاف الـ player القديم أولاً
    console.log(`[Player] 🔄 Stopping existing player before new playSurah`);
    try { existingState.player.stop(true); } catch (_) {}
    try { existingState.connection.destroy(); } catch (_) {}
    playerState.delete(guildId);
    // انتظر قليلاً لضمان تنظيف الـ connection
    await new Promise(r => setTimeout(r, 300));
  }

  console.log(`[Player] 🔎 Resolving audio URL for ${reciter.id} surah ${surahNumber}...`);
  const resolved = await resolveAudioUrl(reciter, surahNumber);

  if (!resolved) {
    console.error(`[Player] ❌ No audio URL resolved for ${reciter.id} surah ${surahNumber}`);
    return { success: false, error: `❌ لم أجد رابط صوت يعمل للقارئ **${reciter.nameAr}** — السورة ${surahNumber}.` };
  }

  if (!resolved.url || typeof resolved.url !== 'string') {
    console.error(`[Player] ❌ resolved object has no valid url:`, resolved);
    return { success: false, error: '❌ الرابط الصوتي غير صالح.' };
  }

  console.log(`[Player] ✅ Resolved: ${resolved.label} — ${resolved.url.slice(0, 80)}`);

  console.log(`[Player] 🔌 Joining voice channel ${voiceChannel.id}...`);
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: true,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    console.log(`[Player] ✅ Voice connection ready`);
  } catch (err) {
    connection.destroy();
    console.error(`[Player] ❌ Voice connection failed: ${err.message}`);
    return { success: false, error: '❌ تعذّر الاتصال بالقناة الصوتية.' };
  }

  let resource;
  try {
    resource = makeResource(resolved.url, resolved.headers);
  } catch (err) {
    connection.destroy();
    console.error(`[Player] ❌ makeResource failed: ${err.message}`);
    return { success: false, error: `❌ فشل تحميل الصوت: ${err.message}` };
  }

  resource.volume?.setVolume(opts.volume || 1);

  const player = createAudioPlayer({
    behaviors: { noSubscriber: NoSubscriberBehavior.Play },
  });

  player.play(resource);
  connection.subscribe(player);
  console.log(`[Player] ✅ Player started for guild ${guildId}`);

  const state = {
    connection,
    player,
    reciter,
    surahNum:       surahNumber,
    queue:          opts.queue  || [],
    loop:           opts.loop   || false,
    volume:         opts.volume || 1,
    textChannelId:  opts.textChannelId || null,
    messageId:      opts.messageId     || null,
    startedAt:      Date.now(),
    paused:         false,
    guildId,
    source:         resolved.label,
    resolvedUrl:    resolved.url,    // نحفظه لإعادة الاتصال بالـ live stream
    voiceChannelId: voiceChannel.id,
  };
  playerState.set(guildId, state);

  player.on(AudioPlayerStatus.Idle, async () => {
    const st = playerState.get(guildId);
    if (!st || st.player !== player) {
      console.log(`[Player] Idle from stale player — ignored`);
      return;
    }
    if (st.paused) {
      console.log(`[Player] Idle while paused — ignored`);
      return;
    }

    await advanceQueue(client, guildId, 'idle');
  });

  player.on('error', async (err) => {
    console.error(`[Player] 🔴 Player error in ${voiceChannel.guild.name}: ${err.message}`);
    const st = playerState.get(guildId);
    if (!st || st.player !== player) return;

    // حاول retry بمصدر بديل
    clearCache(reciter.id, state.surahNum);
    const retry = await resolveAudioUrl(reciter, state.surahNum, true);

    if (retry && retry.url && retry.url !== resolved.url) {
      try {
        const retryResource = makeResource(retry.url, retry.headers);
        retryResource.volume?.setVolume(state.volume || 1);
        player.play(retryResource);
        state.source = retry.label;
        state.startedAt = Date.now();
        console.log(`[Player] ✅ Error retry succeeded with ${retry.label}`);
        return;
      } catch (retryErr) {
        console.error(`[Player] ❌ Retry also failed: ${retryErr.message}`);
      }
    }

    await _sendStopped(client, st, `❌ انقطع الصوت ولم أستطع إعادة الاتصال.`);
    _cleanupState(guildId, st);
  });

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    console.log(`[Player] ⚠️ Voice disconnected for guild ${guildId} — attempting reconnect...`);
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
      console.log(`[Player] ✅ Reconnected successfully`);
    } catch (_) {
      console.log(`[Player] ❌ Reconnect failed — cleaning up`);
      const st = playerState.get(guildId);
      _cleanupState(guildId, st);
    }
  });

  return { success: true, state, resolved };
}

async function _updatePanel(client, state) {
  if (!state?.textChannelId || !state?.messageId) return;
  try {
    const fresh = playerState.get(state.guildId);
    if (!fresh) return;
    const guild = client.guilds.cache.get(state.guildId);
    if (!guild) return;
    const ch  = guild.channels.cache.get(fresh.textChannelId);
    const msg = await ch?.messages.fetch(fresh.messageId).catch(() => null);
    if (msg) {
      await msg.edit({
        embeds:     [buildNowPlayingEmbed(client, fresh, guild.name, guild.id)],
        components: [buildControls(fresh), buildVolumeRow(fresh)],
      });
    }
  } catch (_) {}
}

async function _sendStopped(client, state, errorMsg) {
  if (!state?.textChannelId || !state?.messageId) return;
  try {
    const guild = client.guilds.cache.get(state.guildId);
    if (!guild) return;
    const ch  = guild.channels.cache.get(state.textChannelId);
    const msg = await ch?.messages.fetch(state.messageId).catch(() => null);
    if (!msg) return;
    const surah = surahs.find(s => s.number === state.surahNum);
    const embed = new EmbedBuilder()
      .setColor(errorMsg ? 0xED4245 : 0x2C3E50)
      .setTitle(errorMsg ? '❌ حدث خطأ' : '✅ اكتملت التلاوة')
      .setDescription(
        errorMsg ||
        `> انتهت تلاوة **${surah?.nameAr || state.surahNum}**\n> بصوت **${state.reciter?.nameAr}**\n\nاستخدم \`/play-quran\` لتلاوة جديدة.`
      )
      .setFooter({ text: FOOTER_TEXT })
      .setTimestamp();
    await msg.edit({ embeds: [embed], components: [] });
  } catch (_) {}
}

function pausePlayer(guildId) {
  const st = playerState.get(guildId);
  if (!st || st.paused) return false;
  st.player.pause();
  st.paused = true;
  st.pausedAt = Date.now();
  return true;
}

function resumePlayer(guildId) {
  const st = playerState.get(guildId);
  if (!st || !st.paused) return false;
  st.player.unpause();
  st.paused = false;
  if (st.pausedAt) { st.startedAt += (Date.now() - st.pausedAt); delete st.pausedAt; }
  return true;
}

function stopPlayer(guildId) {
  const st = playerState.get(guildId);
  if (!st) return false;
  try { st.player.stop(true); } catch (_) {}
  _cleanupState(guildId, st);
  return true;
}

function setVolume(guildId, pct) {
  const st = playerState.get(guildId);
  if (!st) return false;
  const v = Math.max(0.1, Math.min(2.0, pct / 100));
  st.volume = v;
  try { st.player.state?.resource?.volume?.setVolume(v); } catch (_) {}
  return true;
}

function toggleLoop(guildId)       { const st = playerState.get(guildId); if (!st) return null; st.loop = !st.loop; return st.loop; }
function getState(guildId)         { return playerState.get(guildId) || null; }
function addToQueue(guildId, nums) { const st = playerState.get(guildId); if (!st) return false; st.queue.push(...nums); return true; }
function shuffleQueue(guildId)     {
  const st = playerState.get(guildId);
  if (!st || !st.queue.length) return false;
  for (let i = st.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [st.queue[i], st.queue[j]] = [st.queue[j], st.queue[i]];
  }
  return true;
}

module.exports = {
  playSurah, pausePlayer, resumePlayer, stopPlayer,
  setVolume, toggleLoop, addToQueue, shuffleQueue,
  getState, findReciter, findSurah,
  buildNowPlayingEmbed, buildControls, buildVolumeRow,
  reciters, surahs, _updatePanel,
};