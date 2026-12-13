/* =========================================================
   共鸣工坊 · 编译核心
   ---------------------------------------------------------
   把 music.js 里的音符事件，按“音色开关”重新编译成：
   - 可试听的曲目
   - 可导入电台的曲目包
   - 可下载的 WAV / 工程 JSON / JS 源文件
   ========================================================= */
(function (global) {
  'use strict';

  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  const FORGE_PLAYLIST = '工坊曲目';

  const GROUPS = [
    {
      id: 'drums', name: '鼓组', en: 'DRUMS', color: '#f3b06a',
      instruments: [
        { id: 'kick', name: '底鼓', en: 'KICK', kinds: ['kick'], roles: ['drum'] },
        { id: 'snare', name: '军鼓', en: 'SNARE', kinds: ['snare'], roles: ['drum'] },
        { id: 'hat', name: '踩镲', en: 'HAT', kinds: ['hat', 'openhat'], roles: ['drum'] },
        { id: 'clap', name: '拍手', en: 'CLAP', kinds: ['clap'], roles: ['drum'] },
        { id: 'shaker', name: '沙锤', en: 'SHAKER', kinds: ['shaker'], roles: ['drum'] },
        { id: 'rim', name: '边击', en: 'RIM', kinds: ['rim'], roles: ['drum'] }
      ]
    },
    {
      id: 'bass', name: '低频', en: 'LOW END', color: '#7db9ff',
      instruments: [
        { id: 'bass', name: '贝斯', en: 'BASS', kinds: ['bass'], roles: ['low'] },
        { id: 'sub', name: '超低音', en: 'SUB', kinds: ['sub'], roles: ['low'] }
      ]
    },
    {
      id: 'harmony', name: '和声', en: 'HARMONY', color: '#82e6bd',
      instruments: [
        { id: 'keys', name: '电钢琴', en: 'KEYS', kinds: ['keys'], roles: ['harmony'] },
        { id: 'piano', name: '钢琴', en: 'PIANO', kinds: ['piano'], roles: ['harmony'] },
        { id: 'pad', name: '铺底', en: 'PAD', kinds: ['pad'], roles: ['harmony'] },
        { id: 'stab', name: '和弦短音', en: 'STAB', kinds: ['stab'], roles: ['harmony'] }
      ]
    },
    {
      id: 'melody', name: '旋律', en: 'MELODY', color: '#caa8ff',
      instruments: [
        { id: 'lead', name: '主音', en: 'LEAD', kinds: ['lead'], roles: ['melody'] },
        { id: 'pluck', name: '拨弦', en: 'PLUCK', kinds: ['pluck'], roles: ['melody'] },
        { id: 'bell', name: '铃声', en: 'BELL', kinds: ['bell'], roles: ['melody'] }
      ]
    },
    {
      id: 'electro', name: '电音', en: 'ELECTRO', color: '#5ee6ff',
      instruments: [
        { id: 'supersaw', name: '超级锯齿', en: 'SUPERSAW', kinds: ['supersaw'], roles: ['melody'] },
        { id: 'fm', name: 'FM 主音', en: 'FM LEAD', kinds: ['fm'], roles: ['melody'] },
        { id: 'chip', name: '芯片音', en: 'CHIP', kinds: ['chip'], roles: ['melody'] },
        { id: 'wobble', name: '摇摆贝斯', en: 'WOBBLE', kinds: ['wobble'], roles: ['low'] },
        { id: 'gate', name: '门限铺底', en: 'GATE PAD', kinds: ['gate'], roles: ['harmony'] }
      ]
    },
    {
      id: 'rock', name: '摇滚', en: 'ROCK', color: '#ff6f5e',
      instruments: [
        { id: 'gtr', name: '失真吉他', en: 'GUITAR', kinds: ['gtr'], roles: ['harmony'] },
        { id: 'distbass', name: '失真贝斯', en: 'DRIVE BASS', kinds: ['distbass'], roles: ['low'] },
        { id: 'tom', name: '通通鼓', en: 'TOM', kinds: ['tom'], roles: ['drum'] },
        { id: 'crash', name: '镲片', en: 'CYMBAL', kinds: ['crash'], roles: ['drum'] }
      ]
    },
    {
      id: 'classic', name: '古典', en: 'CLASSIC', color: '#e8d3a9',
      instruments: [
        { id: 'strings', name: '弦乐组', en: 'STRINGS', kinds: ['strings'], roles: ['harmony'] },
        { id: 'cello', name: '大提琴', en: 'CELLO', kinds: ['cello'], roles: ['harmony'] },
        { id: 'violin', name: '小提琴', en: 'VIOLIN', kinds: ['violin'], roles: ['melody'] },
        { id: 'flute', name: '长笛', en: 'FLUTE', kinds: ['flute'], roles: ['melody'] },
        { id: 'choir', name: '人声合唱', en: 'CHOIR', kinds: ['choir'], roles: ['harmony'] },
        { id: 'organ', name: '管风琴', en: 'ORGAN', kinds: ['organ'], roles: ['harmony'] },
        { id: 'harp', name: '竖琴', en: 'HARP', kinds: ['harp'], roles: ['melody'] },
        { id: 'timpani', name: '定音鼓', en: 'TIMPANI', kinds: ['timpani'], roles: ['drum'] },
        { id: 'brass', name: '铜管', en: 'BRASS', kinds: ['brass'], roles: ['melody'] }
      ]
    },
    {
      id: 'fx', name: '效果', en: 'FX', color: '#ff8e8e',
      instruments: [
        { id: 'riser', name: '上升音', en: 'RISER', kinds: ['riser'], roles: ['fx'] }
      ]
    }
  ];

  const TEXTURE = {
    id: 'texture', name: '环境底噪', en: 'TEXTURE', group: 'texture', color: '#a8a29a'
  };

  const INSTRUMENTS = [];
  const KIND_TO_INST = {};
  const INST_BY_ID = {};
  const GROUP_BY_ID = {};

  GROUPS.forEach(function (group) {
    GROUP_BY_ID[group.id] = group;
    group.instruments.forEach(function (inst) {
      const item = Object.assign({}, inst, {
        group: group.id,
        groupName: group.name,
        color: group.color
      });
      INSTRUMENTS.push(item);
      INST_BY_ID[item.id] = item;
      item.kinds.forEach(function (kind) { KIND_TO_INST[kind] = item.id; });
    });
  });

  /* ---------- 混音状态 ---------- */

  function defaultMix() {
    const instruments = {};
    INSTRUMENTS.forEach(function (inst) {
      instruments[inst.id] = { on: true, gain: 1, solo: false };
    });
    return {
      instruments: instruments,
      texture: { on: true, gain: 1, solo: false },
      master: 0.9
    };
  }

  function sanitizeMix(raw) {
    const out = defaultMix();
    if (!raw || typeof raw !== 'object') return out;

    const srcInstruments = raw.instruments && typeof raw.instruments === 'object' ? raw.instruments : {};
    INSTRUMENTS.forEach(function (inst) {
      const src = srcInstruments[inst.id];
      if (!src || typeof src !== 'object') return;
      if (typeof src.on === 'boolean') out.instruments[inst.id].on = src.on;
      if (typeof src.solo === 'boolean') out.instruments[inst.id].solo = src.solo;
      if (isFinite(Number(src.gain))) out.instruments[inst.id].gain = clamp(Number(src.gain), 0, 2);
    });

    const tex = raw.texture && typeof raw.texture === 'object' ? raw.texture : {};
    if (typeof tex.on === 'boolean') out.texture.on = tex.on;
    if (typeof tex.solo === 'boolean') out.texture.solo = tex.solo;
    if (isFinite(Number(tex.gain))) out.texture.gain = clamp(Number(tex.gain), 0, 2);

    if (isFinite(Number(raw.master))) out.master = clamp(Number(raw.master), 0, 1);
    return out;
  }

  function cloneMix(mix) {
    return JSON.parse(JSON.stringify(sanitizeMix(mix)));
  }

  function hasSolo(mix) {
    const m = sanitizeMix(mix);
    return INSTRUMENTS.some(function (inst) { return m.instruments[inst.id].solo; }) || m.texture.solo;
  }

  function isInstrumentActive(mix, id) {
    const m = sanitizeMix(mix);
    const anySolo = hasSolo(m);
    if (id === 'texture') return m.texture.on && (!anySolo || m.texture.solo);
    const cfg = m.instruments[id];
    if (!cfg) return true;
    return cfg.on && (!anySolo || cfg.solo);
  }

  /* ---------- 分析 ---------- */

  function analyze(song) {
    const byInstrument = {};
    const byGroup = {};
    const byKind = {};
    INSTRUMENTS.forEach(function (inst) { byInstrument[inst.id] = 0; });
    GROUPS.forEach(function (group) { byGroup[group.id] = 0; });
    let total = 0;
    let first = Infinity;
    let last = 0;

    const events = song && Array.isArray(song.events) ? song.events : [];
    events.forEach(function (ev) {
      if (!ev) return;
      const kind = String(ev.kind || '');
      byKind[kind] = (byKind[kind] || 0) + 1;
      const id = KIND_TO_INST[kind];
      if (id) {
        byInstrument[id]++;
        const inst = INST_BY_ID[id];
        if (inst) byGroup[inst.group]++;
      }
      total++;
      const t = Number(ev.t) || 0;
      if (t < first) first = t;
      const end = t + (Number(ev.d) || 0.1);
      if (end > last) last = end;
    });

    return {
      total: total,
      byInstrument: byInstrument,
      byGroup: byGroup,
      byKind: byKind,
      first: isFinite(first) ? first : 0,
      last: last,
      texture: song && song.texture ? 1 : 0
    };
  }

  function activeEventCount(mix, song) {
    const m = sanitizeMix(mix);
    const anySolo = hasSolo(m);
    const events = song && Array.isArray(song.events) ? song.events : [];
    let count = 0;
    events.forEach(function (ev) {
      const id = KIND_TO_INST[ev.kind];
      if (!id) { count++; return; }
      const cfg = m.instruments[id];
      if (cfg && cfg.on && (!anySolo || cfg.solo)) count++;
    });
    return count;
  }

  /* ---------- 编译 ---------- */

  function buildTrack(song, mix, options) {
    if (!song) return null;
    const opts = options || {};
    const m = sanitizeMix(mix);
    const anySolo = hasSolo(m);
    const events = [];

    (song.events || []).forEach(function (ev) {
      const id = KIND_TO_INST[ev.kind];
      if (!id) {
        events.push(ev);
        return;
      }
      const cfg = m.instruments[id];
      if (!cfg || !cfg.on || (anySolo && !cfg.solo)) return;
      if (cfg.gain === 1) {
        events.push(ev);
      } else {
        const base = ev.v == null ? 1 : Number(ev.v);
        events.push(Object.assign({}, ev, { v: clamp((isFinite(base) ? base : 1) * cfg.gain, 0, 4) }));
      }
    });

    const textureOn = !!song.texture && m.texture.on && (!anySolo || m.texture.solo);
    const out = {
      id: opts.id || song.id,
      title: song.title || '未命名',
      en: song.en || song.title || 'UNTITLED',
      artist: song.artist || '共鸣小组',
      genre: song.genre || 'COMPILED',
      desc: song.desc || '',
      bpm: song.bpm || null,
      key: song.key || '',
      kind: 'synth',
      playlist: opts.playlist || song.playlist || FORGE_PLAYLIST,
      events: events,
      duration: Number(song.duration) || 0,
      gain: Number(song.gain) || 1,
      palette: Array.isArray(song.palette) ? song.palette.slice(0, 3) : null,
      accent: song.accent || null,
      accent2: song.accent2 || null,
      seed: Number(song.seed) || 1,
      texture: textureOn ? song.texture : null,
      textureGain: m.texture.gain,
      forge: true
    };
    return out;
  }

  function buildOriginalTrack(song) {
    if (!song) return null;
    return Object.assign({}, song, {
      id: song.id,
      events: song.events || [],
      textureGain: 1,
      forge: true
    });
  }

  /* ---------- 工程文件 ---------- */

  function projectFile(song, mix, compiled, source) {
    return {
      format: 'gongming-forge-track',
      version: 1,
      exportedAt: new Date().toISOString(),
      generator: '共鸣工坊 · RADIO FORGE',
      source: {
        trackId: source && source.trackId ? source.trackId : (song ? song.id : ''),
        title: source && source.title ? source.title : (song ? song.title : ''),
        bpm: source && source.bpm ? source.bpm : (song ? song.bpm : null),
        key: source && source.key ? source.key : (song ? song.key : ''),
        genre: source && source.genre ? source.genre : (song ? song.genre : '')
      },
      mix: cloneMix(mix),
      track: compiled
    };
  }

  function stripTrack(track) {
    if (!track) return null;
    return {
      id: track.id,
      title: track.title,
      en: track.en,
      artist: track.artist,
      genre: track.genre,
      desc: track.desc,
      bpm: track.bpm,
      key: track.key,
      playlist: track.playlist,
      duration: track.duration,
      gain: track.gain,
      palette: track.palette,
      accent: track.accent,
      accent2: track.accent2,
      seed: track.seed,
      texture: track.texture,
      textureGain: track.textureGain,
      forge: true,
      events: track.events
    };
  }

  /* ---------- 工具 ---------- */

  function hashString(str) {
    let h = 2166136261;
    const text = String(str);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function hslToHex(h, s, l) {
    const a = s / 100 * Math.min(l / 100, 1 - l / 100);
    const f = function (n) {
      const k = (n + h / 30) % 12;
      const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }

  function makePalette(seedText) {
    const h = hashString(seedText || 'forge');
    const hue = h % 360;
    const hue2 = (hue + 48 + (h >> 8) % 70) % 360;
    return {
      palette: [hslToHex(hue, 42, 12), hslToHex(hue, 58, 34), hslToHex(hue2, 72, 66)],
      accent: hslToHex(hue2, 78, 71),
      accent2: hslToHex((hue2 + 28) % 360, 82, 80),
      seed: h % 100000
    };
  }

  function slugify(value) {
    const text = String(value == null ? '' : value)
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return text || 'track';
  }

  function safeFilename(value) {
    return String(value == null ? '' : value)
      .replace(/[\\/:*?"<>|\r\n]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'track';
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '0:00';
    const s = Math.round(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    return m + ':' + String(r).padStart(2, '0');
  }

  function isColor(value) {
    return typeof value === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(value.trim());
  }

  function sanitizeEvents(raw) {
    if (!Array.isArray(raw) || !raw.length || raw.length > 200000) return null;
    const events = [];
    for (let i = 0; i < raw.length; i++) {
      const ev = raw[i];
      if (!ev || typeof ev !== 'object') continue;
      const t = Number(ev.t);
      const kind = String(ev.kind == null ? '' : ev.kind).trim();
      if (!isFinite(t) || t < 0 || !kind) continue;
      const out = Object.assign({}, ev, { t: t, kind: kind.slice(0, 24) });
      if ('v' in out) {
        const v = Number(out.v);
        out.v = isFinite(v) ? clamp(v, 0, 4) : 1;
      }
      if ('d' in out) {
        const d = Number(out.d);
        if (isFinite(d) && d >= 0) out.d = d;
        else delete out.d;
      }
      if ('f' in out) {
        const f = Number(out.f);
        if (isFinite(f)) out.f = f;
        else delete out.f;
      }
      if ('pan' in out) {
        const p = Number(out.pan);
        if (isFinite(p)) out.pan = clamp(p, -1, 1);
        else delete out.pan;
      }
      events.push(out);
    }
    if (!events.length) return null;
    events.sort(function (a, b) { return a.t - b.t; });
    return events;
  }

  function normalizeTrack(raw, index) {
    if (!raw || typeof raw !== 'object') return null;
    const events = sanitizeEvents(raw.events);
    if (!events) return null;
    const duration = Number(raw.duration);
    if (!isFinite(duration) || duration <= 0 || duration > 7200) return null;

    const title = String(raw.title == null ? '' : raw.title).trim().slice(0, 120) || '未命名';
    let id = String(raw.id == null ? '' : raw.id).trim().toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    if (!id) id = slugify(title) + (typeof index === 'number' ? '-' + (index + 1) : '');
    if (!/^forge-/.test(id)) id = 'forge-' + id;

    const pal = makePalette(id + ':' + title);
    const palette = Array.isArray(raw.palette) && raw.palette.length >= 3 && raw.palette.slice(0, 3).every(isColor)
      ? raw.palette.slice(0, 3)
      : pal.palette;

    const bpm = Number(raw.bpm);
    const gain = Number(raw.gain);
    const seed = Number(raw.seed);
    const texture = raw.texture === 'vinyl' || raw.texture === 'air' ? raw.texture : null;
    const textureGain = Number(raw.textureGain);

    return {
      id: id,
      title: title,
      en: String(raw.en == null ? title : raw.en).trim().slice(0, 120) || title,
      artist: String(raw.artist == null ? '编译工坊' : raw.artist).trim().slice(0, 120) || '编译工坊',
      genre: String(raw.genre == null ? 'COMPILED' : raw.genre).trim().slice(0, 40) || 'COMPILED',
      desc: String(raw.desc == null ? '' : raw.desc).trim().slice(0, 500),
      bpm: isFinite(bpm) && bpm > 0 && bpm < 400 ? bpm : null,
      key: String(raw.key == null ? '' : raw.key).trim().slice(0, 40),
      kind: 'synth',
      forge: true,
      playlist: String(raw.playlist == null ? FORGE_PLAYLIST : raw.playlist).trim().slice(0, 24) || FORGE_PLAYLIST,
      events: events,
      duration: duration,
      gain: isFinite(gain) && gain > 0 ? clamp(gain, 0.2, 2) : 1,
      palette: palette,
      accent: isColor(raw.accent) ? raw.accent : (isColor(palette[2]) ? palette[2] : pal.accent),
      accent2: isColor(raw.accent2) ? raw.accent2 : pal.accent2,
      seed: isFinite(seed) && seed > 0 ? Math.round(seed) : pal.seed,
      texture: texture,
      textureGain: isFinite(textureGain) ? clamp(textureGain, 0, 3) : 1,
      artistShort: String(raw.artist || '编译工坊').slice(0, 12)
    };
  }

  function parseProject(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const wrapped = raw.format === 'gongming-forge-track' && raw.track && typeof raw.track === 'object';
    const sourceTrack = wrapped ? raw.track : raw;
    const track = normalizeTrack(sourceTrack, 0);
    if (!track) return null;
    return {
      format: wrapped ? raw.format : 'bare-track',
      version: wrapped ? Number(raw.version) || 1 : 1,
      source: wrapped && raw.source && typeof raw.source === 'object' ? raw.source : null,
      mix: wrapped && raw.mix ? sanitizeMix(raw.mix) : defaultMix(),
      track: track
    };
  }

  function buildJsFile(track) {
    const payload = JSON.stringify(stripTrack(track), null, 2);
    return '/* =========================================================\n' +
      '   共鸣工坊 · 导出的编译曲目\n' +
      '   曲目：' + (track.title || '未命名') + '\n' +
      '   导出时间：' + new Date().toLocaleString('zh-CN') + '\n' +
      '   ---------------------------------------------------------\n' +
      '   用法：把本文件放在 music.js 之后、app.js 之前加载。\n' +
      '   例如在 index.html 中加入：\n' +
      '   <script src="compiled-tracks.js"></script>\n' +
      '   ========================================================= */\n' +
      '(function () {\n' +
      '  if (!window.TEAM_MUSIC || !Array.isArray(window.TEAM_MUSIC.songs)) {\n' +
      '    window.TEAM_MUSIC = { songs: [] };\n' +
      '  }\n' +
      '  window.TEAM_MUSIC.songs.push(' + payload + ');\n' +
      '})();\n';
  }

  /* ---------- 离线渲染 ---------- */

  async function renderTrack(track, onProgress) {
    const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OAC) throw new Error('当前浏览器不支持 OfflineAudioContext');
    const sr = 44100;
    const duration = Math.max(1, Number(track.duration) || 60) + 0.65;
    const frames = Math.ceil(duration * sr);
    const off = new OAC(2, frames, sr);
    const eng = new global.RadioEngine();
    eng._setup(off);
    eng.mix.gain.value = 0.9 * (Number(track.gain) || 1);
    eng.volumeGain.gain.value = 1;
    eng.track = track;
    eng._events = track.events || [];
    eng._bpm = Number(track.bpm) || 120;
    eng._updateDelay();

    if (track.texture) eng._ensureTexture();

    const events = (track.events || []).slice().sort(function (a, b) {
      return (Number(a && a.t) || 0) - (Number(b && b.t) || 0);
    });
    const progress = typeof onProgress === 'function' ? onProgress : null;
    let next = 0;

    function scheduleUntil(limit) {
      while (next < events.length) {
        const ev = events[next];
        const t = Number(ev && ev.t);
        if (!isFinite(t) || t >= limit) break;
        next++;
        try {
          eng._playEvent(ev, t + 0.03);
        } catch (e) {
          /* 单个异常事件不应中断整首曲子的渲染 */
        }
      }
    }

    // 一次性把上千个音符排进 OfflineAudioContext，会让音频图巨大，
    // 渲染两分钟的曲子可能卡住好几分钟。按 4 秒一段“边渲染边排程”，
    // 只保留未来 8 秒内的事件，速度和内存都会稳定很多。
    const CHUNK = 4;
    const LOOKAHEAD = 8;
    scheduleUntil(LOOKAHEAD);
    if (progress) progress(0);

    if (typeof off.suspend === 'function' && typeof off.resume === 'function') {
      for (let boundary = CHUNK; boundary < duration; boundary += CHUNK) {
        const at = boundary;
        off.suspend(at).then(function () {
          scheduleUntil(at + LOOKAHEAD);
          if (progress) progress(Math.min(1, at / duration));
          return off.resume();
        }).catch(function () {
          /* 个别浏览器 suspend 失败时保持已排程部分，尽量完成渲染 */
        });
      }
    } else {
      scheduleUntil(Infinity);
    }

    const buffer = await off.startRendering();
    if (progress) progress(1);
    return buffer;
  }

  function encodeWav(buffer, normalize) {
    const channels = Math.min(2, buffer.numberOfChannels);
    const frames = buffer.length;
    const sr = buffer.sampleRate;
    const dataSize = frames * channels * 2;
    const out = new ArrayBuffer(44 + dataSize);
    const view = new DataView(out);
    const bytes = new Uint8Array(out);

    function writeAscii(offset, text) {
      for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
    }

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);

    const data = [];
    let peak = 0;
    for (let ch = 0; ch < channels; ch++) {
      const channel = buffer.getChannelData(ch);
      data.push(channel);
      for (let i = 0; i < frames; i++) {
        const a = Math.abs(channel[i]);
        if (a > peak) peak = a;
      }
    }

    const scale = normalize && peak > 0 ? 0.95 / peak : 1;
    let offset = 44;
    for (let i = 0; i < frames; i++) {
      for (let ch = 0; ch < channels; ch++) {
        let s = data[ch][i] * scale;
        s = clamp(s, -1, 1);
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }

    return {
      blob: new Blob([out], { type: 'audio/wav' }),
      peak: peak,
      scale: scale,
      duration: frames / sr
    };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  global.RadioForge = {
    FORGE_PLAYLIST: FORGE_PLAYLIST,
    GROUPS: GROUPS,
    INSTRUMENTS: INSTRUMENTS,
    INST_BY_ID: INST_BY_ID,
    GROUP_BY_ID: GROUP_BY_ID,
    KIND_TO_INST: KIND_TO_INST,
    TEXTURE: TEXTURE,
    defaultMix: defaultMix,
    sanitizeMix: sanitizeMix,
    cloneMix: cloneMix,
    hasSolo: hasSolo,
    isInstrumentActive: isInstrumentActive,
    analyze: analyze,
    activeEventCount: activeEventCount,
    buildTrack: buildTrack,
    buildOriginalTrack: buildOriginalTrack,
    projectFile: projectFile,
    stripTrack: stripTrack,
    normalizeTrack: normalizeTrack,
    parseProject: parseProject,
    buildJsFile: buildJsFile,
    renderTrack: renderTrack,
    encodeWav: encodeWav,
    downloadBlob: downloadBlob,
    makePalette: makePalette,
    slugify: slugify,
    safeFilename: safeFilename,
    formatTime: formatTime,
    hashString: hashString
  };
})(window);
