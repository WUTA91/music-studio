/* =========================================================
   共鸣工坊 · 界面与编译流程
   ========================================================= */
(function () {
  'use strict';

  const Forge = window.RadioForge;
  const $ = function (sel) { return document.querySelector(sel); };
  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  const STORE = {
    mixes: 'gongming-forge-mixes-v1',
    current: 'gongming-forge-current-v1',
    radioUrl: 'gongming-forge-radio-url',
    playlist: 'gongming-forge-playlist',
    radioTracks: 'gongming-radio-forge-v1'
  };

  // 线上电台地址。工坊与电台不同源时，只能走 WAV / 源码两条路。
  const RADIO_HOME = 'https://music.wujingcn.top/';

  const dom = {
    app: $('#app'),
    trackList: $('#trackList'),
    trackCount: $('#trackCount'),
    cover: $('#cover'),
    coverGlyph: $('#coverGlyph'),
    coverCode: $('#coverCode'),
    trackTitle: $('#trackTitle'),
    trackMeta: $('#trackMeta'),
    trackDesc: $('#trackDesc'),
    trackStats: $('#trackStats'),
    masterVolume: $('#masterVolume'),
    masterValue: $('#masterValue'),
    abBtn: $('#abBtn'),
    abLabel: $('#abLabel'),
    resetMixBtn: $('#resetMixBtn'),
    playBtn: $('#playBtn'),
    stopBtn: $('#stopBtn'),
    timeNow: $('#timeNow'),
    timeTotal: $('#timeTotal'),
    seek: $('#seek'),
    playState: $('#playState'),
    statusPill: $('#statusPill'),
    statusText: $('#statusText'),
    timeline: $('#timeline'),
    legend: $('#legend'),
    presets: $('#presets'),
    mixer: $('#mixer'),
    outputMeta: $('#outputMeta'),
    targetPlaylist: $('#targetPlaylist'),
    radioUrl: $('#radioUrl'),
    openRadio: $('#openRadio'),
    openRadioLabel: $('#openRadioLabel'),
    remoteHandoff: $('#remoteHandoff'),
    importRadioBtn: $('#importRadioBtn'),
    importNote: $('#importNote'),
    normalize: $('#normalize'),
    downloadWavBtn: $('#downloadWavBtn'),
    wavNote: $('#wavNote'),
    downloadProjectBtn: $('#downloadProjectBtn'),
    downloadJsBtn: $('#downloadJsBtn'),
    log: $('#log'),
    clearLogBtn: $('#clearLogBtn'),
    loadMusicBtn: $('#loadMusicBtn'),
    loadProjectBtn: $('#loadProjectBtn'),
    musicInput: $('#musicInput'),
    projectInput: $('#projectInput'),
    helpBtn: $('#helpBtn'),
    helpBtn2: $('#helpBtn2'),
    helpDialog: $('#helpDialog'),
    helpClose: $('#helpClose'),
    toast: $('#toast'),
    dropOverlay: $('#dropOverlay')
  };

  const state = {
    tracks: [],
    currentId: null,
    mixes: {},
    master: 0.9,
    ab: false,
    playing: false,
    loading: false,
    rendering: false,
    seeking: false,
    timelineGeo: null,
    timelineStatic: null,
    timelineDirty: true,
    hoverX: null,
    previewToken: 0,
    logCount: 0
  };

  const engine = new window.RadioEngine();
  engine.setVolume(state.master, false);
  engine.onended = function () {
    state.playing = false;
    setStatus('ENDED');
    updateTransportUI();
    drawTimelineFrame(engine.currentTime || 0);
    log('播放结束');
  };

  /* ---------- 基础工具 ---------- */

  const pad2 = function (n) { return String(n).padStart(2, '0'); };

  function formatTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '0:00';
    const s = Math.round(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + pad2(m % 60) + ':' + pad2(r);
    return m + ':' + pad2(r);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  function setRangeFill(input, pct) {
    input.style.setProperty('--fill', clamp(pct, 0, 100).toFixed(2) + '%');
  }

  function fillRange(input) {
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const value = Number(input.value) || 0;
    setRangeFill(input, max > min ? (value - min) / (max - min) * 100 : 0);
  }

  function debounce(fn, wait) {
    let timer = null;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  function colorToRgb(color) {
    if (!color || typeof color !== 'string') return [243, 176, 106];
    const text = color.trim();
    if (text.charAt(0) === '#') {
      const hex = text.slice(1);
      const full = hex.length === 3 ? hex.split('').map(function (c) { return c + c; }).join('') : hex.slice(0, 6);
      const n = parseInt(full, 16);
      if (!isFinite(n)) return [243, 176, 106];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const m = text.match(/rgba?\(([^)]+)\)/i);
    if (m) {
      const parts = m[1].split(',').map(function (x) { return Number(x); });
      if (parts.length >= 3 && parts.slice(0, 3).every(isFinite)) return parts.slice(0, 3);
    }
    return [243, 176, 106];
  }

  function makeStat(value, label) {
    const span = document.createElement('span');
    span.className = 'stat';
    const strong = document.createElement('strong');
    strong.textContent = value;
    const text = document.createElement('span');
    text.textContent = label;
    span.append(strong, text);
    return span;
  }

  /* ---------- 存储 ---------- */

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function loadSavedMixes() {
    const raw = readJSON(STORE.mixes, {});
    if (!raw || typeof raw !== 'object') return;
    Object.keys(raw).forEach(function (id) {
      state.mixes[id] = Forge.sanitizeMix(raw[id]);
    });
  }

  const saveMixesSoon = debounce(function () {
    try {
      localStorage.setItem(STORE.mixes, JSON.stringify(state.mixes));
    } catch (e) {
      log('混音状态保存失败，可能是浏览器存储空间不足。', 'warn');
    }
  }, 260);

  /* ---------- 曲目数据 ---------- */

  const analysisCache = new Map();

  function getAnalysis(track) {
    if (!track) return null;
    if (!analysisCache.has(track.id)) analysisCache.set(track.id, Forge.analyze(track));
    return analysisCache.get(track.id);
  }

  function loadBuiltInTracks() {
    const source = window.TEAM_MUSIC && Array.isArray(window.TEAM_MUSIC.songs) ? window.TEAM_MUSIC.songs : [];
    source.forEach(function (song) {
      if (!song || !Array.isArray(song.events) || !song.events.length) return;
      state.tracks.push(Object.assign({}, song, {
        __external: false,
        __source: 'music.js'
      }));
    });
  }

  function ensureMix(track) {
    if (!track) return Forge.defaultMix();
    if (!state.mixes[track.id]) state.mixes[track.id] = Forge.defaultMix();
    return state.mixes[track.id];
  }

  function currentTrack() {
    return state.tracks.find(function (t) { return t.id === state.currentId; }) || state.tracks[0] || null;
  }

  function currentMix() {
    return ensureMix(currentTrack());
  }

  function compiledId(song) {
    const base = String(song && (song.id || song.title) || 'track').replace(/^forge-/, '');
    return 'forge-' + Forge.slugify(base);
  }

  function targetPlaylistValue() {
    const value = String(dom.targetPlaylist.value || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!value || value === '本地导入') return Forge.FORGE_PLAYLIST;
    return value;
  }

  function compiledForOutput() {
    const song = currentTrack();
    if (!song) return null;
    return Forge.buildTrack(song, currentMix(), {
      id: compiledId(song),
      playlist: targetPlaylistValue()
    });
  }

  function previewTrackFor(song) {
    if (!song) return null;
    if (state.ab) return Forge.buildOriginalTrack(song);
    return Forge.buildTrack(song, ensureMix(song), {
      id: song.id,
      playlist: targetPlaylistValue()
    });
  }

  function mixDirty(mix) {
    const m = Forge.sanitizeMix(mix);
    const instrumentsDirty = Forge.INSTRUMENTS.some(function (inst) {
      const cfg = m.instruments[inst.id];
      return !cfg.on || cfg.solo || Math.abs(cfg.gain - 1) > 0.001;
    });
    return instrumentsDirty || !m.texture.on || m.texture.solo || Math.abs(m.texture.gain - 1) > 0.001;
  }

  /* ---------- 主题与曲目信息 ---------- */

  function applyTheme(track) {
    if (!track) return;
    const palette = Array.isArray(track.palette) && track.palette.length >= 3
      ? track.palette
      : ['#241a16', '#8f5030', '#efc185'];
    const accent = track.accent || palette[2];
    const accent2 = track.accent2 || palette[2];
    const a = colorToRgb(accent);
    const b = colorToRgb(accent2);

    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--accent-2', accent2);
    document.documentElement.style.setProperty('--accent-rgb', a.join(', '));
    document.documentElement.style.setProperty('--accent2-rgb', b.join(', '));

    dom.cover.style.background = 'linear-gradient(140deg, ' + palette[0] + ', ' + palette[1] + ' 58%, ' + palette[2] + ')';
    dom.coverGlyph.textContent = String(track.title || '音').trim().charAt(0) || '音';
    const index = state.tracks.indexOf(track);
    dom.coverCode.textContent = 'FORGE—' + pad2(index >= 0 ? index + 1 : 0);
  }

  function renderHeader(track) {
    if (!track) return;
    const analysis = getAnalysis(track);
    const mix = ensureMix(track);
    const meta = [
      track.artist || '共鸣小组',
      track.genre || 'ORIGINAL',
      track.bpm ? track.bpm + ' BPM' : '',
      track.key || ''
    ].filter(Boolean);
    dom.trackTitle.textContent = track.title || '未命名';
    dom.trackMeta.textContent = meta.join(' · ');
    dom.trackDesc.textContent = track.desc || '';
    document.title = (track.title || '未命名') + ' · 共鸣工坊';

    applyTheme(track);
    updateHeaderStats();
    updateMasterUI(mix.master);

    dom.seek.value = '0';
    setRangeFill(dom.seek, 0);
    dom.timeNow.textContent = '0:00';
    dom.timeTotal.textContent = formatTime(track.duration);
    dom.playState.textContent = 'READY';
    dom.playState.classList.remove('is-playing');
    dom.abBtn.classList.toggle('is-active', state.ab);
    dom.abBtn.setAttribute('aria-pressed', String(state.ab));
    dom.abLabel.textContent = state.ab ? '回到编译' : '对比原始';
  }

  function updateHeaderStats() {
    const track = currentTrack();
    if (!track) return;
    const analysis = getAnalysis(track);
    const mix = currentMix();
    const active = state.ab ? analysis.total : Forge.activeEventCount(mix, track);
    const index = state.tracks.indexOf(track);
    dom.trackStats.innerHTML = '';
    dom.trackStats.append(
      makeStat(pad2(index >= 0 ? index + 1 : 0), 'TRACK'),
      makeStat(String(analysis.total), 'EVENTS'),
      makeStat(String(active), 'ACTIVE'),
      makeStat(formatTime(track.duration), 'LENGTH')
    );
  }

  function updateMasterUI(value) {
    const pct = Math.round(clamp(Number(value) || 0, 0, 1) * 100);
    dom.masterVolume.value = String(pct);
    dom.masterValue.textContent = String(pct);
    fillRange(dom.masterVolume);
  }

  /* ---------- 曲目列表 ---------- */

  function renderTrackList() {
    dom.trackList.innerHTML = '';
    state.tracks.forEach(function (track, index) {
      const mix = ensureMix(track);
      const dirty = mixDirty(mix);
      const palette = Array.isArray(track.palette) && track.palette.length >= 3
        ? track.palette
        : ['#241a16', '#8f5030', '#efc185'];

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'track-card' + (track.id === state.currentId ? ' is-active' : '');
      card.dataset.id = track.id;
      card.title = track.title + (dirty ? ' · 已调整混音' : '');

      const art = document.createElement('span');
      art.className = 'track-card__art';
      art.textContent = String(track.title || '音').trim().charAt(0) || '音';
      art.style.background = 'linear-gradient(135deg, ' + palette[0] + ', ' + palette[1] + ' 55%, ' + palette[2] + ')';

      const body = document.createElement('span');
      body.className = 'track-card__body';
      const title = document.createElement('span');
      title.className = 'track-card__title';
      title.textContent = track.title || '未命名';
      const meta = document.createElement('span');
      meta.className = 'track-card__meta';
      meta.textContent = (track.genre || 'ORIGINAL') + (track.bpm ? ' · ' + track.bpm + ' BPM' : '');
      body.append(title, meta);

      const badge = document.createElement('span');
      badge.className = 'track-card__badge';
      badge.textContent = track.__external ? 'LOAD' : (dirty ? 'MIX' : 'AI');

      card.append(art, body, badge);
      card.addEventListener('click', function () { selectTrack(track.id); });
      dom.trackList.appendChild(card);
    });
    dom.trackCount.textContent = state.tracks.length + ' 首';
  }

  function syncTrackCards() {
    const cards = dom.trackList.querySelectorAll('.track-card');
    cards.forEach(function (card) {
      card.classList.toggle('is-active', card.dataset.id === state.currentId);
    });
  }

  function updateTrackBadges() {
    const cards = dom.trackList.querySelectorAll('.track-card');
    cards.forEach(function (card) {
      const track = state.tracks.find(function (t) { return t.id === card.dataset.id; });
      if (!track) return;
      const dirty = mixDirty(ensureMix(track));
      const badge = card.querySelector('.track-card__badge');
      if (badge) badge.textContent = track.__external ? 'LOAD' : (dirty ? 'MIX' : 'AI');
      card.title = track.title + (dirty ? ' · 已调整混音' : '');
    });
  }

  /* ---------- 音色台 ---------- */

  function makeMixRow(id, name, en, count, cfg, color) {
    const row = document.createElement('div');
    row.className = 'mix-row' + (count ? '' : ' is-empty');
    row.dataset.inst = id;
    row.dataset.count = String(count);

    const power = document.createElement('button');
    power.type = 'button';
    power.className = 'switch';
    power.dataset.action = 'switch';
    power.setAttribute('role', 'switch');
    power.setAttribute('aria-pressed', String(!!cfg.on));
    power.setAttribute('aria-label', name + ' 开关');
    power.disabled = !count;

    const nameBox = document.createElement('span');
    nameBox.className = 'mix-row__name';
    const strong = document.createElement('strong');
    strong.textContent = name;
    const small = document.createElement('span');
    small.textContent = en + ' · ' + count + ' EV';
    if (color) small.style.color = color;
    nameBox.append(strong, small);

    const fader = document.createElement('span');
    fader.className = 'mix-row__fader';
    const gain = document.createElement('input');
    gain.type = 'range';
    gain.className = 'range';
    gain.min = '0';
    gain.max = '200';
    gain.step = '1';
    gain.value = String(Math.round(clamp(cfg.gain, 0, 2) * 100));
    gain.dataset.action = 'gain';
    gain.setAttribute('aria-label', name + ' 音量');
    gain.disabled = !count;
    fillRange(gain);
    fader.appendChild(gain);

    const gainLabel = document.createElement('span');
    gainLabel.className = 'mix-row__gain';
    gainLabel.textContent = Math.round(clamp(cfg.gain, 0, 2) * 100) + '%';

    const solo = document.createElement('button');
    solo.type = 'button';
    solo.className = 'solo-btn' + (cfg.solo ? ' is-on' : '');
    solo.dataset.action = 'solo';
    solo.setAttribute('aria-pressed', String(!!cfg.solo));
    solo.setAttribute('aria-label', name + ' 独奏');
    solo.textContent = 'S';
    solo.disabled = !count;

    row.append(power, nameBox, fader, gainLabel, solo);
    return row;
  }

  function renderMixer(track) {
    if (!track) return;
    const analysis = getAnalysis(track);
    const mix = ensureMix(track);
    dom.mixer.innerHTML = '';

    Forge.GROUPS.forEach(function (group) {
      const section = document.createElement('section');
      section.className = 'mix-group';
      section.dataset.group = group.id;

      const head = document.createElement('div');
      head.className = 'mix-group__head';

      const name = document.createElement('div');
      name.className = 'mix-group__name';
      const strong = document.createElement('strong');
      strong.textContent = group.name;
      const en = document.createElement('span');
      en.textContent = group.en;
      name.append(strong, en);

      const line = document.createElement('span');
      line.className = 'mix-group__line';

      const actions = document.createElement('div');
      actions.className = 'mix-group__actions';

      const allOn = group.instruments.every(function (inst) {
        return mix.instruments[inst.id].on;
      });
      const groupSolo = group.instruments.every(function (inst) {
        return mix.instruments[inst.id].solo;
      });

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'mini-btn';
      toggle.dataset.action = 'group-toggle';
      toggle.dataset.group = group.id;
      toggle.textContent = allOn ? '全关' : '全开';

      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = 'mini-btn' + (groupSolo ? ' is-on' : '');
      soloBtn.dataset.action = 'group-solo';
      soloBtn.dataset.group = group.id;
      soloBtn.textContent = 'SOLO';

      actions.append(toggle, soloBtn);
      head.append(name, line, actions);

      const body = document.createElement('div');
      group.instruments.forEach(function (inst) {
        body.appendChild(makeMixRow(
          inst.id,
          inst.name,
          inst.en,
          analysis.byInstrument[inst.id] || 0,
          mix.instruments[inst.id],
          group.color
        ));
      });

      section.append(head, body);
      dom.mixer.appendChild(section);
    });

    const texture = document.createElement('section');
    texture.className = 'mix-group texture-row';
    texture.dataset.group = 'texture';

    const head = document.createElement('div');
    head.className = 'mix-group__head';
    const name = document.createElement('div');
    name.className = 'mix-group__name';
    const strong = document.createElement('strong');
    strong.textContent = '环境';
    const en = document.createElement('span');
    en.textContent = 'TEXTURE';
    name.append(strong, en);
    const line = document.createElement('span');
    line.className = 'mix-group__line';
    const actions = document.createElement('div');
    actions.className = 'mix-group__actions';
    head.append(name, line, actions);

    const body = document.createElement('div');
    body.appendChild(makeMixRow(
      'texture',
      '环境底噪',
      track.texture ? String(track.texture).toUpperCase() : 'NONE',
      track.texture ? 1 : 0,
      mix.texture,
      '#a8a29a'
    ));
    texture.append(head, body);
    dom.mixer.appendChild(texture);
  }

  function updateMixerUI() {
    const track = currentTrack();
    if (!track) return;
    const mix = ensureMix(track);
    const anySolo = Forge.hasSolo(mix);

    dom.mixer.querySelectorAll('.mix-row').forEach(function (row) {
      const id = row.dataset.inst;
      const cfg = id === 'texture' ? mix.texture : mix.instruments[id];
      if (!cfg) return;
      const count = Number(row.dataset.count) || 0;

      const power = row.querySelector('[data-action="switch"]');
      if (power) {
        power.setAttribute('aria-pressed', String(!!cfg.on));
        power.disabled = !count;
      }

      const fader = row.querySelector('[data-action="gain"]');
      if (fader) {
        fader.value = String(Math.round(clamp(cfg.gain, 0, 2) * 100));
        fader.disabled = !count;
        fillRange(fader);
      }

      const gainLabel = row.querySelector('.mix-row__gain');
      if (gainLabel) gainLabel.textContent = Math.round(clamp(cfg.gain, 0, 2) * 100) + '%';

      const solo = row.querySelector('[data-action="solo"]');
      if (solo) {
        solo.classList.toggle('is-on', !!cfg.solo);
        solo.setAttribute('aria-pressed', String(!!cfg.solo));
        solo.disabled = !count;
      }

      row.classList.toggle('is-empty', !count);
      row.classList.toggle('is-muted-off', !cfg.on);
      row.classList.toggle('is-solo-muted', anySolo && !cfg.solo);
    });

    dom.mixer.querySelectorAll('.mix-group').forEach(function (section) {
      const groupId = section.dataset.group;
      if (groupId === 'texture') return;
      const group = Forge.GROUP_BY_ID[groupId];
      if (!group) return;
      const allOn = group.instruments.every(function (inst) {
        return mix.instruments[inst.id].on;
      });
      const groupSolo = group.instruments.every(function (inst) {
        return mix.instruments[inst.id].solo;
      });
      const toggle = section.querySelector('[data-action="group-toggle"]');
      if (toggle) toggle.textContent = allOn ? '全关' : '全开';
      const solo = section.querySelector('[data-action="group-solo"]');
      if (solo) solo.classList.toggle('is-on', groupSolo);
    });

    updatePresetUI();
  }

  /* ---------- 预设 ---------- */

  function buildPreset(name, base) {
    const mix = Forge.defaultMix();
    mix.master = base && isFinite(Number(base.master)) ? Number(base.master) : 0.9;
    if (name === 'original') return mix;

    Forge.INSTRUMENTS.forEach(function (inst) {
      mix.instruments[inst.id].on = false;
    });
    mix.texture.on = false;

    function turnOnRole(role) {
      Forge.INSTRUMENTS.forEach(function (inst) {
        const roles = Array.isArray(inst.roles) && inst.roles.length ? inst.roles : [inst.group];
        if (roles.indexOf(role) >= 0) mix.instruments[inst.id].on = true;
      });
    }

    if (name === 'rhythm') {
      turnOnRole('drum');
      turnOnRole('low');
      mix.texture.on = true;
    } else if (name === 'harmony') {
      turnOnRole('harmony');
      mix.texture.on = true;
    } else if (name === 'melody') {
      turnOnRole('melody');
      mix.texture.on = true;
    }
    return mix;
  }

  function mixSignature(mix) {
    const m = Forge.sanitizeMix(mix);
    const instruments = {};
    Forge.INSTRUMENTS.forEach(function (inst) {
      const cfg = m.instruments[inst.id];
      instruments[inst.id] = [cfg.on ? 1 : 0, cfg.solo ? 1 : 0, Math.round(cfg.gain * 100)];
    });
    return JSON.stringify([
      instruments,
      m.texture.on ? 1 : 0,
      m.texture.solo ? 1 : 0,
      Math.round(m.texture.gain * 100)
    ]);
  }

  function updatePresetUI() {
    const mix = currentMix();
    const signature = mixSignature(mix);
    const names = ['original', 'rhythm', 'harmony', 'melody', 'empty'];
    names.forEach(function (name) {
      const preset = buildPreset(name, mix);
      const button = dom.presets.querySelector('[data-preset="' + name + '"]');
      if (button) button.classList.toggle('is-active', mixSignature(preset) === signature);
    });
  }

  function applyPreset(name) {
    const track = currentTrack();
    if (!track) return;
    const preset = buildPreset(name, currentMix());
    state.mixes[track.id] = preset;
    state.master = preset.master;
    engine.setVolume(state.master, false);
    updateMasterUI(state.master);

    renderMixer(track);
    updateMixerUI();
    renderLegend(track);
    updateHeaderStats();
    updateOutputMetaSoon();
    updateTrackBadges();
    saveMixesSoon();
    if (!state.ab) rebuildPreview(true);
    const label = {
      original: '原始混音',
      rhythm: '只要节奏',
      harmony: '只要和声',
      melody: '只要旋律',
      empty: '全部关闭'
    }[name] || name;
    log('应用预设：' + label);
    toast('已应用：' + label);
  }

  /* ---------- 音色台交互 ---------- */

  function commitMixChange(message) {
    saveMixesSoon();
    updateMixerUI();
    renderLegend(currentTrack());
    updateHeaderStats();
    updateOutputMetaSoon();
    updateTrackBadges();
    if (!state.ab) rebuildPreview(true);
    if (message) log(message);
  }

  function instrumentLabel(id) {
    if (id === 'texture') return '环境底噪';
    const inst = Forge.INST_BY_ID[id];
    return inst ? inst.name : id;
  }

  function handleMixerClick(event) {
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'gain') return;

    const track = currentTrack();
    if (!track) return;
    const mix = ensureMix(track);

    if (action === 'group-toggle' || action === 'group-solo') {
      const group = Forge.GROUP_BY_ID[actionEl.dataset.group];
      if (!group) return;
      if (action === 'group-toggle') {
        const allOn = group.instruments.every(function (inst) {
          return mix.instruments[inst.id].on;
        });
        group.instruments.forEach(function (inst) {
          mix.instruments[inst.id].on = !allOn;
          if (allOn) mix.instruments[inst.id].solo = false;
        });
        commitMixChange(group.name + ' · ' + (allOn ? '全部关闭' : '全部开启'));
      } else {
        const allSolo = group.instruments.every(function (inst) {
          return mix.instruments[inst.id].solo;
        });
        Forge.INSTRUMENTS.forEach(function (inst) {
          mix.instruments[inst.id].solo = false;
        });
        mix.texture.solo = false;
        if (!allSolo) {
          group.instruments.forEach(function (inst) {
            mix.instruments[inst.id].solo = true;
            mix.instruments[inst.id].on = true;
          });
        }
        commitMixChange('独奏：' + group.name);
      }
      return;
    }

    const row = actionEl.closest('.mix-row');
    if (!row) return;
    const id = row.dataset.inst;
    const count = Number(row.dataset.count) || 0;
    if (!count) return;
    const cfg = id === 'texture' ? mix.texture : mix.instruments[id];
    if (!cfg) return;

    if (action === 'switch') {
      cfg.on = !cfg.on;
      if (!cfg.on) cfg.solo = false;
      commitMixChange(instrumentLabel(id) + ' · ' + (cfg.on ? '开启' : '关闭'));
    } else if (action === 'solo') {
      cfg.solo = !cfg.solo;
      if (cfg.solo) cfg.on = true;
      commitMixChange('独奏：' + instrumentLabel(id) + (cfg.solo ? ' 开' : ' 关'));
    }
  }

  function handleMixerInput(event) {
    const input = event.target.closest('[data-action="gain"]');
    if (!input) return;
    const row = input.closest('.mix-row');
    if (!row) return;
    const track = currentTrack();
    if (!track) return;
    const mix = ensureMix(track);
    const id = row.dataset.inst;
    const cfg = id === 'texture' ? mix.texture : mix.instruments[id];
    if (!cfg) return;
    cfg.gain = clamp(Number(input.value) / 100, 0, 2);
    const label = row.querySelector('.mix-row__gain');
    if (label) label.textContent = Math.round(cfg.gain * 100) + '%';
    fillRange(input);
    saveMixesSoon();
    updateOutputMetaSoon();
  }

  function handleMixerChange(event) {
    const input = event.target.closest('[data-action="gain"]');
    if (!input) return;
    const inputRow = input.closest('.mix-row');
    if (!inputRow) return;
    const id = inputRow.dataset.inst;
    const track = currentTrack();
    if (!track) return;
    const mix = ensureMix(track);
    const cfg = id === 'texture' ? mix.texture : mix.instruments[id];
    if (!cfg) return;
    cfg.gain = clamp(Number(input.value) / 100, 0, 2);
    commitMixChange('');
  }

  /* ---------- 图例 ---------- */

  function renderLegend(track) {
    if (!track) return;
    const analysis = getAnalysis(track);
    const mix = ensureMix(track);
    dom.legend.innerHTML = '';

    Forge.GROUPS.forEach(function (group) {
      const count = analysis.byGroup[group.id] || 0;
      if (!count) return;
      const active = group.instruments.filter(function (inst) {
        return Forge.isInstrumentActive(mix, inst.id);
      }).length;

      const item = document.createElement('span');
      item.className = 'legend__item' + (active ? '' : ' is-off');
      const dot = document.createElement('span');
      dot.className = 'legend__dot';
      dot.style.background = group.color;
      const text = document.createElement('span');
      text.textContent = group.name + ' · ' + count;
      item.append(dot, text);
      dom.legend.appendChild(item);
    });

    if (track.texture) {
      const active = Forge.isInstrumentActive(mix, 'texture');
      const item = document.createElement('span');
      item.className = 'legend__item' + (active ? '' : ' is-off');
      const dot = document.createElement('span');
      dot.className = 'legend__dot';
      dot.style.background = '#a8a29a';
      const text = document.createElement('span');
      text.textContent = '环境底噪';
      item.append(dot, text);
      dom.legend.appendChild(item);
    }

    if (!analysis.total) {
      const item = document.createElement('span');
      item.className = 'legend__item';
      item.textContent = '这首曲目没有事件';
      dom.legend.appendChild(item);
    }
  }

  /* ---------- 日志与提示 ---------- */

  function log(message, type) {
    if (!dom.log) return;
    const row = document.createElement('p');
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const text = document.createElement('span');
    text.textContent = message;
    if (type === 'ok') text.className = 'log-ok';
    else if (type === 'warn') text.className = 'log-warn';
    row.append(time, text);
    dom.log.appendChild(row);
    while (dom.log.children.length > 120) dom.log.removeChild(dom.log.firstChild);
    dom.log.scrollTop = dom.log.scrollHeight;
    state.logCount++;
  }

  let toastTimer = null;
  function toast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { dom.toast.classList.remove('show'); }, 2800);
  }

  function setStatus(text, mode) {
    dom.statusText.textContent = text;
    dom.statusPill.classList.toggle('is-playing', mode === 'playing');
    dom.statusPill.classList.toggle('is-rendering', mode === 'rendering');
  }

  /* ---------- 播放与预览 ---------- */

  function updateTransportUI() {
    const song = currentTrack();
    const isCurrent = song && engine.trackId === song.id;
    const pos = isCurrent ? engine.currentTime : 0;
    const dur = isCurrent ? (engine.duration || song.duration || 0) : (song ? song.duration || 0 : 0);
    const ended = dur > 0 && pos >= dur - 0.05 && !state.playing;

    const icon = state.playing ? '#i-pause' : '#i-play';
    dom.playBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="' + icon + '"></use></svg>';
    dom.playBtn.setAttribute('aria-label', state.playing ? '暂停' : '播放');
    dom.playBtn.classList.toggle('is-loading', !!state.loading);
    dom.playBtn.classList.toggle('is-playing', !!state.playing);

    let label = 'READY';
    if (state.rendering) label = 'RENDER';
    else if (state.loading) label = 'LOADING';
    else if (state.playing) label = 'PLAYING';
    else if (ended) label = 'ENDED';
    else if (pos > 0.05) label = 'PAUSED';
    dom.playState.textContent = label;
    dom.playState.classList.toggle('is-playing', !!state.playing);
    state.playing = !!engine.playing;
  }

  function updateTransportTime() {
    const song = currentTrack();
    if (!song) return;
    const isCurrent = engine.trackId === song.id;
    const dur = isCurrent ? (engine.duration || song.duration || 0) : (song.duration || 0);
    const pos = isCurrent ? (engine.currentTime || 0) : 0;
    dom.timeTotal.textContent = formatTime(dur);
    if (state.seeking) return;
    dom.timeNow.textContent = formatTime(pos);
    const pct = dur ? clamp(pos / dur, 0, 1) * 100 : 0;
    dom.seek.value = String(Math.round(pct * 10));
    setRangeFill(dom.seek, pct);
  }

  function rebuildPreview(keepPosition) {
    const song = currentTrack();
    if (!song) return;
    const token = ++state.previewToken;
    const wasPlaying = engine.playing;
    const oldPos = keepPosition && engine.trackId === song.id ? engine.currentTime : 0;
    const track = previewTrackFor(song);
    if (!track) return;

    state.loading = true;
    updateTransportUI();
    engine.load(track);
    if (oldPos > 0 && track.duration) {
      engine.seek(Math.min(oldPos, Math.max(0, track.duration - 0.03)));
    }
    state.loading = false;

    if (wasPlaying) {
      engine.play().then(function () {
        if (token !== state.previewToken) return;
        state.playing = engine.playing;
        updateTransportUI();
        updateTransportTime();
      }).catch(function () {
        if (token !== state.previewToken) return;
        state.playing = false;
        updateTransportUI();
      });
    } else {
      state.playing = false;
      updateTransportUI();
    }

    updateTransportTime();
    drawTimeline();
  }

  async function togglePlay() {
    const song = currentTrack();
    if (!song) return;
    try {
      await engine.ensure();
    } catch (e) {
      toast('当前浏览器不支持 Web Audio');
      return;
    }

    if (engine.trackId !== song.id) {
      engine.load(previewTrackFor(song));
      engine.seek(0);
    }

    if (engine.playing) {
      engine.pause();
      state.playing = false;
      setStatus('PAUSED');
      log('暂停');
    } else {
      const preview = state.ab
        ? Forge.buildOriginalTrack(song)
        : Forge.buildTrack(song, currentMix(), { id: song.id });
      const hasAudio = preview.events.length > 0 || (preview.texture && currentMix().texture.on);
      if (!hasAudio) {
        toast('先把至少一个音色打开');
        return;
      }
      if (engine.currentTime >= engine.duration - 0.05) engine.seek(0);
      try {
        await engine.play();
      } catch (e) {
        toast('播放失败，请再试一次');
        return;
      }
      state.playing = engine.playing;
      setStatus('PLAYING', 'playing');
      log(state.ab ? '播放 · 原始混音' : '播放 · 编译结果');
    }

    updateTransportUI();
    updateTransportTime();
  }

  function stopPlayback() {
    engine.stop();
    state.playing = false;
    state.seeking = false;
    setStatus('READY');
    updateTransportUI();
    updateTransportTime();
    drawTimelineFrame(0);
    log('停止');
  }

  function seekTo(time) {
    const song = currentTrack();
    if (!song) return;
    const wasPlaying = engine.playing;
    if (engine.trackId !== song.id) {
      engine.load(previewTrackFor(song));
      if (wasPlaying) engine.play().catch(function () {});
    }
    const dur = engine.duration || song.duration || 0;
    engine.seek(clamp(Number(time) || 0, 0, Math.max(0, dur - 0.02)));
    state.seeking = false;
    updateTransportTime();
    updateTransportUI();
    drawTimelineFrame(engine.currentTime);
  }

  function selectTrack(id, options) {
    const track = state.tracks.find(function (t) { return t.id === id; });
    if (!track) return;
    const opts = options || {};
    const already = state.currentId === id && engine.trackId === id;
    if (already && !opts.force) {
      syncTrackCards();
      return;
    }

    const wasPlaying = engine.playing;
    state.currentId = id;
    state.ab = false;
    state.seeking = false;
    try { localStorage.setItem(STORE.current, id); } catch (e) {}

    const mix = ensureMix(track);
    state.master = mix.master;
    engine.setVolume(state.master, false);

    renderHeader(track);
    renderMixer(track);
    updateMixerUI();
    renderLegend(track);
    updateOutputMeta();
    syncTrackCards();

    const token = ++state.previewToken;
    state.loading = true;
    engine.load(previewTrackFor(track));
    state.loading = false;

    if (wasPlaying) {
      engine.play().then(function () {
        if (token !== state.previewToken) return;
        state.playing = engine.playing;
        updateTransportUI();
      }).catch(function () {});
    } else {
      state.playing = false;
    }

    updateTransportUI();
    updateTransportTime();
    drawTimeline();
    log('选择曲目：' + track.title + (track.__external ? ' · 外部载入' : ''));
  }

  /* ---------- 总音量 / A-B / 重置 ---------- */

  function onMasterInput() {
    const value = clamp(Number(dom.masterVolume.value) / 100, 0, 1);
    state.master = value;
    const mix = currentMix();
    mix.master = value;
    engine.setVolume(value, false);
    dom.masterValue.textContent = String(Math.round(value * 100));
    fillRange(dom.masterVolume);
    saveMixesSoon();
  }

  function toggleAB() {
    state.ab = !state.ab;
    dom.abBtn.classList.toggle('is-active', state.ab);
    dom.abBtn.setAttribute('aria-pressed', String(state.ab));
    dom.abLabel.textContent = state.ab ? '回到编译' : '对比原始';
    rebuildPreview(true);
    log(state.ab ? 'A/B：原始混音' : 'A/B：编译结果');
    toast(state.ab ? '正在听原始混音' : '回到编译结果');
  }

  function resetCurrentMix() {
    const track = currentTrack();
    if (!track) return;
    const mix = Forge.defaultMix();
    mix.master = 0.9;
    state.mixes[track.id] = mix;
    state.master = 0.9;
    engine.setVolume(0.9, false);

    renderMixer(track);
    updateMixerUI();
    renderLegend(track);
    updateHeaderStats();
    updateMasterUI(0.9);
    updateOutputMeta();
    updateTrackBadges();
    saveMixesSoon();
    if (state.ab) {
      state.ab = false;
      dom.abBtn.classList.remove('is-active');
      dom.abBtn.setAttribute('aria-pressed', 'false');
      dom.abLabel.textContent = '对比原始';
    }
    rebuildPreview(true);
    log('重置本曲混音');
    toast('已重置为原始混音');
  }

  /* ---------- 编译输出信息 ---------- */

  function updateOutputMeta() {
    const compiled = compiledForOutput();
    if (!compiled) {
      dom.outputMeta.textContent = '—';
      return;
    }
    const active = compiled.events.length + (compiled.texture ? 1 : 0);
    const timbres = Forge.INSTRUMENTS.filter(function (inst) {
      return Forge.isInstrumentActive(currentMix(), inst.id);
    }).length + (Forge.isInstrumentActive(currentMix(), 'texture') ? 1 : 0);
    let bytes = 0;
    try {
      bytes = JSON.stringify(Forge.stripTrack(compiled)).length;
    } catch (e) {}
    dom.outputMeta.textContent = active + ' 事件 · ' + timbres + ' 音色 · 约 ' + formatBytes(bytes);
    dom.outputMeta.title = active
      ? '当前编译结果包含 ' + active + ' 个事件 / 底噪'
      : '所有音色已关闭';
  }

  const updateOutputMetaSoon = debounce(updateOutputMeta, 180);

  /* ---------- 时间线 ---------- */

  function rebuildTimelineStatic() {
    const track = currentTrack();
    const canvas = dom.timeline;
    if (!track || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width));
    const height = Math.max(120, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const staticCanvas = document.createElement('canvas');
    staticCanvas.width = canvas.width;
    staticCanvas.height = canvas.height;
    const ctx = staticCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const analysis = getAnalysis(track);
    const mix = currentMix();
    const rows = [];
    Forge.GROUPS.forEach(function (group) {
      if ((analysis.byGroup[group.id] || 0) > 0) {
        rows.push({
          id: group.id,
          name: group.name,
          en: group.en,
          color: group.color
        });
      }
    });
    if (track.texture) {
      rows.push({ id: 'texture', name: '环境', en: 'TEXTURE', color: '#a8a29a' });
    }

    const gutter = 64;
    const padTop = 17;
    const padRight = 8;
    const eventW = Math.max(10, width - gutter - padRight);
    const rowH = rows.length ? (height - padTop) / rows.length : height - padTop;
    const duration = Math.max(0.1, Number(track.duration) || analysis.last || 1);
    const bpm = Number(track.bpm) || 120;
    const barSec = 60 / bpm * 4;
    const barCount = Math.max(1, Math.ceil(duration / barSec));

    if (!rows.length) {
      ctx.fillStyle = 'rgba(242,238,233,.34)';
      ctx.font = '11px "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('没有可绘制的事件', width / 2, height / 2);
      state.timelineStatic = staticCanvas;
      state.timelineGeo = { width: width, height: height, dpr: dpr, gutter: gutter, padTop: padTop, padRight: padRight, eventW: eventW, duration: duration, rows: rows, rowH: rowH };
      return;
    }

    // 小节网格
    const labelEvery = Math.max(4, Math.ceil(48 / Math.max(1, eventW / barCount)));
    for (let b = 0; b <= barCount; b++) {
      const x = gutter + (b / barCount) * eventW;
      const major = b % 4 === 0;
      ctx.strokeStyle = major ? 'rgba(255,255,255,.075)' : 'rgba(255,255,255,.032)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, height);
      ctx.stroke();
      if (b % labelEvery === 0 && b < barCount) {
        ctx.fillStyle = 'rgba(242,238,233,.26)';
        ctx.font = '8px "Cascadia Mono", Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(formatTime(b * barSec), x + 3, 10);
      }
    }

    // 行背景与标签
    rows.forEach(function (row, index) {
      const top = padTop + index * rowH;
      ctx.fillStyle = index % 2 ? 'rgba(255,255,255,.018)' : 'rgba(255,255,255,.035)';
      ctx.fillRect(gutter, top, eventW, rowH);
      ctx.strokeStyle = 'rgba(255,255,255,.05)';
      ctx.beginPath();
      ctx.moveTo(gutter, top);
      ctx.lineTo(width - padRight, top);
      ctx.stroke();

      ctx.fillStyle = row.color;
      ctx.globalAlpha = 0.82;
      ctx.font = '600 9px "Segoe UI", "Microsoft YaHei UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.name, 8, top + rowH / 2 - 2);

      ctx.globalAlpha = 0.38;
      ctx.fillStyle = 'rgba(242,238,233,.8)';
      ctx.font = '7.5px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(row.en, 8, top + rowH / 2 + 9);
      ctx.globalAlpha = 1;
    });

    // 左侧分隔
    ctx.strokeStyle = 'rgba(255,255,255,.075)';
    ctx.beginPath();
    ctx.moveTo(gutter - 0.5, padTop);
    ctx.lineTo(gutter - 0.5, height);
    ctx.stroke();

    const rowIndex = {};
    rows.forEach(function (row, index) { rowIndex[row.id] = index; });
    const anySolo = Forge.hasSolo(mix);

    ctx.textBaseline = 'middle';
    track.events.forEach(function (ev) {
      const instId = Forge.KIND_TO_INST[ev.kind];
      const inst = instId ? Forge.INST_BY_ID[instId] : null;
      const groupId = inst ? inst.group : null;
      const index = groupId ? rowIndex[groupId] : undefined;
      if (index === undefined) return;

      const row = rows[index];
      const active = !instId || (mix.instruments[instId] && mix.instruments[instId].on && (!anySolo || mix.instruments[instId].solo));
      const t = clamp(Number(ev.t) || 0, 0, duration);
      const x = gutter + (t / duration) * eventW;
      const eventDuration = Number(ev.d) > 0 ? Number(ev.d) : 0.055;
      const w = Math.max(1.4, Math.min(eventW, (eventDuration / duration) * eventW));
      const top = padTop + index * rowH;
      const heightRatio = Number.isFinite(Number(ev.f))
        ? clamp((Number(ev.f) - 32) / 56, 0, 1)
        : 0.5;
      const h = active ? Math.min(7, Math.max(2.5, rowH * 0.36)) : 2;
      const y = active
        ? top + 4 + (1 - heightRatio) * Math.max(1, rowH - 8) - h / 2
        : top + rowH / 2 - 1;

      ctx.globalAlpha = active ? 0.34 + 0.66 * clamp((Number(ev.v) || 1), 0, 1) : 0.085;
      ctx.fillStyle = active ? row.color : 'rgba(255,255,255,.8)';
      ctx.fillRect(x, y, w, h);
    });
    ctx.globalAlpha = 1;

    state.timelineStatic = staticCanvas;
    state.timelineGeo = {
      width: width,
      height: height,
      dpr: dpr,
      gutter: gutter,
      padTop: padTop,
      padRight: padRight,
      eventW: eventW,
      duration: duration,
      rows: rows,
      rowH: rowH
    };
  }

  function drawTimelineFrame(playhead) {
    const geo = state.timelineGeo;
    const staticCanvas = state.timelineStatic;
    const canvas = dom.timeline;
    if (!geo || !staticCanvas || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
    ctx.clearRect(0, 0, geo.width, geo.height);
    ctx.drawImage(staticCanvas, 0, 0, geo.width, geo.height);

    const duration = geo.duration;
    const pos = clamp(Number(playhead) || 0, 0, duration);
    const x = geo.gutter + (pos / duration) * geo.eventW;

    // 悬停参考线
    if (state.hoverX != null && !state.seeking) {
      const hx = clamp(state.hoverX, geo.gutter, geo.gutter + geo.eventW);
      const ht = (hx - geo.gutter) / geo.eventW * duration;
      ctx.strokeStyle = 'rgba(255,255,255,.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, geo.padTop);
      ctx.lineTo(hx, geo.height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(242,238,233,.62)';
      ctx.font = '8px "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = hx > geo.width - 48 ? 'right' : 'left';
      ctx.fillText(formatTime(ht), hx + (hx > geo.width - 48 ? -4 : 4), geo.height - 4);
    }

    // 播放头
    ctx.strokeStyle = 'rgba(var(--accent-rgb), .92)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, geo.padTop);
    ctx.lineTo(x, geo.height);
    ctx.stroke();

    ctx.fillStyle = 'rgba(var(--accent-rgb), .95)';
    ctx.beginPath();
    ctx.moveTo(x - 3.5, geo.padTop);
    ctx.lineTo(x + 3.5, geo.padTop);
    ctx.lineTo(x, geo.padTop + 6);
    ctx.closePath();
    ctx.fill();
  }

  function drawTimeline() {
    rebuildTimelineStatic();
    const song = currentTrack();
    const pos = song && engine.trackId === song.id ? engine.currentTime : 0;
    drawTimelineFrame(pos);
  }

  function timelineTimeAt(clientX) {
    const geo = state.timelineGeo;
    if (!geo) return 0;
    const rect = dom.timeline.getBoundingClientRect();
    const x = clamp(clientX - rect.left, geo.gutter, geo.gutter + geo.eventW);
    return (x - geo.gutter) / geo.eventW * geo.duration;
  }

  let timelineDragging = false;

  function onTimelinePointerDown(event) {
    if (event.button != null && event.button !== 0) return;
    timelineDragging = true;
    state.hoverX = event.clientX - dom.timeline.getBoundingClientRect().left;
    try { dom.timeline.setPointerCapture(event.pointerId); } catch (e) {}
    seekTo(timelineTimeAt(event.clientX));
  }

  function onTimelinePointerMove(event) {
    const rect = dom.timeline.getBoundingClientRect();
    state.hoverX = event.clientX - rect.left;
    if (timelineDragging) seekTo(timelineTimeAt(event.clientX));
    else drawTimelineFrame(engine.currentTime || 0);
  }

  function onTimelinePointerUp(event) {
    timelineDragging = false;
    try { dom.timeline.releasePointerCapture(event.pointerId); } catch (e) {}
    drawTimelineFrame(engine.currentTime || 0);
  }

  function onTimelinePointerLeave() {
    if (timelineDragging) return;
    state.hoverX = null;
    drawTimelineFrame(engine.currentTime || 0);
  }

  /* ---------- 帧循环 ---------- */

  let lastUiStamp = 0;
  function tick(ts) {
    if (ts - lastUiStamp > 110) {
      lastUiStamp = ts;
      updateTransportTime();
    }
    const song = currentTrack();
    const pos = song && engine.trackId === song.id ? engine.currentTime : 0;
    drawTimelineFrame(pos);
    requestAnimationFrame(tick);
  }

  /* ---------- 导入电台 ---------- */

  function parseRadioTarget() {
    const raw = dom.radioUrl ? dom.radioUrl.value.trim() : '';
    if (!raw) return null;
    try {
      return new URL(raw, location.href);
    } catch (e) {
      return null;
    }
  }

  function isSameOrigin(target) {
    if (!target || location.protocol === 'file:') return false;
    return target.origin === location.origin;
  }

  // 同源才显示「写入本机」按钮；跨站点部署时换成 WAV / 源码两条带走方式。
  function applyOutputMode(sameOrigin) {
    if (dom.importRadioBtn) dom.importRadioBtn.hidden = !sameOrigin;
    if (dom.openRadioLabel) dom.openRadioLabel.hidden = !sameOrigin;
    if (dom.remoteHandoff) dom.remoteHandoff.hidden = sameOrigin;
  }

  function updateImportNote() {
    const target = parseRadioTarget();
    const sameOrigin = isSameOrigin(target);
    applyOutputMode(sameOrigin);
    if (!dom.importNote) return;

    if (location.protocol === 'file:') {
      dom.importNote.textContent = '当前是本机文件（file://）打开。直接写入电台不可用，请下载 WAV 或 .forge.json，再到电台手动导入。';
      return;
    }
    if (!target) {
      dom.importNote.textContent = '填上电台页面地址；只下载 WAV 或工程文件也可以。';
      return;
    }
    if (sameOrigin) {
      dom.importNote.textContent = '同源，可直接写入。电台刷新后会出现「' + targetPlaylistValue() + '」歌单。';
    } else {
      dom.importNote.textContent = '两边分别是 ' + location.host + ' 和 ' + target.host + '；想留下音色状态就下载 .forge.json，下次拖回工坊继续调。';
    }
  }

  function importToRadio() {
    const compiled = compiledForOutput();
    if (!compiled) return;

    if (!isSameOrigin(parseRadioTarget())) {
      log('跨站点部署，无法直接写入电台，已改为下载工程文件。', 'warn');
      toast('不同站点不能直接写入，已为你下载工程文件');
      downloadProject();
      return;
    }

    if (!compiled.events.length && !compiled.texture) {
      toast('先把至少一个音色打开');
      return;
    }

    const track = Object.assign({
      kind: 'synth',
      forge: true
    }, Forge.stripTrack(compiled));

    let list = readJSON(STORE.radioTracks, []);
    if (!Array.isArray(list)) list = [];
    const replaced = list.some(function (item) { return item && item.id === track.id; });
    list = list.filter(function (item) { return !item || item.id !== track.id; });
    list.unshift(track);

    try {
      localStorage.setItem(STORE.radioTracks, JSON.stringify(list));
    } catch (e) {
      log('写入电台失败：浏览器本地存储空间不足。', 'warn');
      toast('写入失败，请改用“下载 .forge.json”');
      return;
    }

    log('写入电台：' + track.title + ' · ' + track.playlist + (replaced ? ' · 替换旧版本' : ''), 'ok');
    toast(replaced ? '已更新电台里的「' + track.title + '」' : '已导入电台：' + track.title);

    if (dom.openRadio.checked) {
      const url = dom.radioUrl.value.trim();
      if (url) {
        try {
          window.open(new URL(url, location.href).href, '_blank', 'noopener');
        } catch (e) {
          window.open(url, '_blank', 'noopener');
        }
      }
    }
  }

  /* ---------- 下载 ---------- */

  async function downloadWav() {
    if (state.rendering) return;
    const compiled = compiledForOutput();
    if (!compiled) return;
    if (!compiled.events.length && !compiled.texture) {
      toast('先把至少一个音色打开');
      return;
    }

    state.rendering = true;
    setStatus('RENDERING', 'rendering');
    updateTransportUI();
    dom.downloadWavBtn.disabled = true;
    const previousNote = dom.wavNote.textContent;
    dom.wavNote.textContent = '正在离线渲染…';
    await new Promise(function (resolve) { setTimeout(resolve, 30); });

    try {
      const buffer = await Forge.renderTrack(compiled, function (value) {
        dom.wavNote.textContent = '正在离线渲染… ' + Math.round(value * 100) + '%';
      });
      const wav = Forge.encodeWav(buffer, dom.normalize.checked);
      const filename = Forge.safeFilename(compiled.title) + '.wav';
      Forge.downloadBlob(wav.blob, filename);
      dom.wavNote.textContent = '已生成 ' + filename + ' · ' + formatTime(wav.duration) + ' · ' + formatBytes(wav.blob.size);
      log('WAV 渲染完成：' + filename + ' · ' + formatBytes(wav.blob.size), 'ok');
      toast('WAV 已开始下载');
    } catch (e) {
      dom.wavNote.textContent = previousNote;
      log('WAV 渲染失败：' + (e && e.message ? e.message : String(e)), 'warn');
      toast('渲染失败，请换一个浏览器再试');
    } finally {
      state.rendering = false;
      updateTransportUI();
      dom.downloadWavBtn.disabled = false;
      syncStatus();
    }
  }

  function downloadProject() {
    const song = currentTrack();
    const compiled = compiledForOutput();
    if (!song || !compiled) return;
    const project = Forge.projectFile(song, currentMix(), compiled, {
      trackId: song.id,
      title: song.title,
      bpm: song.bpm,
      key: song.key,
      genre: song.genre
    });
    const filename = Forge.safeFilename(song.title) + '.forge.json';
    Forge.downloadBlob(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), filename);
    log('下载工程：' + filename, 'ok');
    toast('工程文件已开始下载');
  }

  function downloadJs() {
    const compiled = compiledForOutput();
    if (!compiled) return;
    const filename = Forge.safeFilename(compiled.title) + '.compiled.js';
    Forge.downloadBlob(new Blob([Forge.buildJsFile(compiled)], { type: 'text/javascript' }), filename);
    log('下载源码：' + filename, 'ok');
    toast('compiled-tracks.js 已开始下载');
  }

  /* ---------- 载入外部曲目 / 工程 ---------- */

  function normalizeExternalTrack(raw, index, fileName) {
    if (!raw || typeof raw !== 'object') return null;
    const clone = Object.assign({}, raw);
    if (!Array.isArray(clone.events) || !clone.events.length) return null;

    if (!(Number(clone.duration) > 0)) {
      let last = 0;
      clone.events.forEach(function (ev) {
        if (!ev) return;
        const end = (Number(ev.t) || 0) + (Number(ev.d) || 0.4);
        if (end > last) last = end;
      });
      clone.duration = last + (Number(clone.tail) || 2);
    }
    if (!clone.title) {
      clone.title = String(fileName || '外部曲目').replace(/\.[^.]+$/, '') + ' ' + (index + 1);
    }
    clone.id = 'forge-ext-' + Forge.slugify(clone.id || clone.title) + '-' + (index + 1);

    const track = Forge.normalizeTrack(clone, index);
    if (!track) return null;
    let id = track.id;
    let suffix = 2;
    while (state.tracks.some(function (t) {
      return t.id === id && !(t.__external && t.__source === fileName);
    })) {
      id = track.id + '-' + suffix;
      suffix++;
    }
    track.id = id;
    track.__external = true;
    track.__source = fileName;
    return track;
  }

  async function loadMusicFile(file) {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast('music.js 太大了，请确认文件是否正确');
      return;
    }

    let text = '';
    try {
      text = await file.text();
    } catch (e) {
      toast('无法读取这个文件');
      return;
    }
    if (!/\bTEAM_MUSIC\b/.test(text)) {
      toast('文件里没有找到 window.TEAM_MUSIC');
      return;
    }

    const previous = window.TEAM_MUSIC;
    window.TEAM_MUSIC = undefined;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    const script = document.createElement('script');
    script.src = url;

    let loaded = null;
    try {
      loaded = await new Promise(function (resolve, reject) {
        const timer = setTimeout(function () { reject(new Error('载入超时')); }, 12000);
        script.onload = function () {
          clearTimeout(timer);
          resolve(window.TEAM_MUSIC);
        };
        script.onerror = function () {
          clearTimeout(timer);
          reject(new Error('脚本执行失败'));
        };
        document.head.appendChild(script);
      });
    } catch (e) {
      log('载入 music.js 失败：' + (e && e.message ? e.message : String(e)), 'warn');
      toast('载入失败，请检查文件');
      return;
    } finally {
      try { script.remove(); } catch (e) {}
      URL.revokeObjectURL(url);
      window.TEAM_MUSIC = previous;
    }

    if (!loaded || !Array.isArray(loaded.songs) || !loaded.songs.length) {
      toast('文件里没有找到可用的曲目');
      return;
    }

    const added = [];
    loaded.songs.forEach(function (song, index) {
      const track = normalizeExternalTrack(song, index, file.name);
      if (!track) return;
      const existing = state.tracks.find(function (item) {
        return item.__external && item.id === track.id;
      });
      if (existing) {
        Object.assign(existing, track);
        analysisCache.delete(track.id);
        added.push(existing);
      } else {
        state.tracks.push(track);
        state.mixes[track.id] = Forge.defaultMix();
        added.push(track);
      }
    });

    if (!added.length) {
      toast('没有载入到可用的曲目');
      return;
    }

    renderTrackList();
    selectTrack(added[0].id, { force: true });
    log('载入 music.js：' + file.name + ' · ' + added.length + ' 首外部曲目', 'ok');
    toast('已载入 ' + added.length + ' 首外部曲目');
  }

  async function loadProjectFile(file) {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) {
      toast('工程文件太大');
      return;
    }

    let raw = null;
    try {
      raw = JSON.parse(await file.text());
    } catch (e) {
      toast('无法解析这个 JSON 文件');
      return;
    }

    const parsed = Forge.parseProject(raw);
    if (!parsed) {
      toast('这不是有效的工坊工程文件');
      return;
    }

    const sourceId = parsed.source && parsed.source.trackId;
    const source = sourceId ? state.tracks.find(function (t) { return t.id === sourceId; }) : null;
    if (source) {
      state.mixes[source.id] = parsed.mix;
      renderTrackList();
      selectTrack(source.id, { force: true });
      log('恢复工程：' + parsed.track.title + ' → ' + source.title, 'ok');
      toast('已恢复「' + source.title + '」的音色状态');
      return;
    }

    let track = Object.assign({}, parsed.track, {
      __external: true,
      __source: file.name
    });
    const existingIndex = state.tracks.findIndex(function (t) {
      return t.__external && t.id === track.id;
    });
    if (existingIndex >= 0) {
      state.tracks[existingIndex] = track;
      analysisCache.delete(track.id);
    } else {
      let id = track.id;
      let suffix = 2;
      while (state.tracks.some(function (t) { return t.id === id; })) {
        id = track.id + '-' + suffix;
        suffix++;
      }
      track.id = id;
      state.tracks.push(track);
    }
    state.mixes[track.id] = Forge.defaultMix();
    state.mixes[track.id].master = parsed.mix.master;
    renderTrackList();
    selectTrack(track.id);
    log('载入编译曲目：' + track.title + '（音色已烘焙，原始曲目不在库中）', 'ok');
    toast('已载入编译曲目');
  }

  function handleFile(file) {
    if (!file) return;
    const name = String(file.name || '').toLowerCase();
    if (name.endsWith('.json')) return loadProjectFile(file);
    if (name.endsWith('.js') || name.endsWith('.mjs')) return loadMusicFile(file);
    toast('只支持 music.js 或 .forge.json 工程文件');
  }

  /* ---------- 状态 / 帮助 ---------- */

  function syncStatus() {
    if (state.rendering) {
      setStatus('RENDERING', 'rendering');
      return;
    }
    if (state.loading) {
      setStatus('LOADING');
      return;
    }
    if (state.playing) {
      setStatus('PLAYING', 'playing');
      return;
    }
    if (state.ab) {
      setStatus('A/B · ORIGINAL');
      return;
    }
    setStatus('READY');
  }

  function openHelp() {
    if (!dom.helpDialog) return;
    if (typeof dom.helpDialog.showModal === 'function') {
      if (!dom.helpDialog.open) dom.helpDialog.showModal();
    } else {
      dom.helpDialog.setAttribute('open', '');
    }
  }

  function closeHelp() {
    if (!dom.helpDialog) return;
    if (typeof dom.helpDialog.close === 'function') {
      if (dom.helpDialog.open) dom.helpDialog.close();
    } else {
      dom.helpDialog.removeAttribute('open');
    }
  }

  /* ---------- 拖拽文件 ---------- */

  let dragDepth = 0;

  function isFileDrag(event) {
    const dt = event.dataTransfer;
    if (!dt || !dt.types) return false;
    for (let i = 0; i < dt.types.length; i++) {
      if (dt.types[i] === 'Files') return true;
    }
    return false;
  }

  function showDrop(show) {
    if (!dom.dropOverlay) return;
    dom.dropOverlay.classList.toggle('show', !!show);
    dom.dropOverlay.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  function onDragEnter(event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth += 1;
    showDrop(true);
  }

  function onDragOver(event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    showDrop(true);
  }

  function onDragLeave(event) {
    if (!isFileDrag(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) showDrop(false);
  }

  function onDrop(event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    showDrop(false);
    const files = event.dataTransfer && event.dataTransfer.files;
    if (!files || !files.length) return;

    const supported = Array.prototype.slice.call(files).filter(function (file) {
      const name = String(file.name || '').toLowerCase();
      return name.endsWith('.js') || name.endsWith('.mjs') || name.endsWith('.json');
    });

    if (!supported.length) {
      toast('只支持 music.js 或 .forge.json 工程文件');
      return;
    }
    if (supported.length > 1) {
      log('一次放下 ' + supported.length + ' 个文件，先载入 ' + supported[0].name);
    }
    handleFile(supported[0]);
  }

  /* ---------- 键盘 ---------- */

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return !!target.isContentEditable;
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      if (dom.helpDialog && dom.helpDialog.open) {
        closeHelp();
        return;
      }
    }
    if (isTypingTarget(event.target)) return;

    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      togglePlay();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      seekTo(Math.max(0, (engine.currentTime || 0) - 5));
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      seekTo(Math.min(engine.duration || 0, (engine.currentTime || 0) + 5));
      return;
    }
    if (event.key === '?' || event.key === '/') {
      event.preventDefault();
      openHelp();
      return;
    }
    if (event.key === 'b' || event.key === 'B') {
      event.preventDefault();
      toggleAB();
    }
  }

  /* ---------- 进度条 ---------- */

  function seekValueToTime() {
    const song = currentTrack();
    if (!song) return 0;
    const dur = engine.trackId === song.id
      ? (engine.duration || song.duration || 0)
      : (song.duration || 0);
    return (Number(dom.seek.value) || 0) / 1000 * dur;
  }

  function onSeekInput() {
    state.seeking = true;
    const time = seekValueToTime();
    dom.timeNow.textContent = formatTime(time);
    setRangeFill(dom.seek, (Number(dom.seek.value) || 0) / 10);
    drawTimelineFrame(time);
  }

  function onSeekChange() {
    const time = seekValueToTime();
    state.seeking = false;
    seekTo(time);
  }

  /* ---------- 事件绑定 ---------- */

  const redrawTimeline = debounce(function () {
    if (currentTrack()) drawTimeline();
  }, 120);

  function bindEvents() {
    dom.playBtn.addEventListener('click', togglePlay);
    dom.stopBtn.addEventListener('click', stopPlayback);
    dom.abBtn.addEventListener('click', toggleAB);
    dom.resetMixBtn.addEventListener('click', resetCurrentMix);
    dom.masterVolume.addEventListener('input', onMasterInput);

    dom.seek.addEventListener('pointerdown', function () { state.seeking = true; });
    dom.seek.addEventListener('input', onSeekInput);
    dom.seek.addEventListener('change', onSeekChange);

    dom.presets.addEventListener('click', function (event) {
      const button = event.target.closest('[data-preset]');
      if (!button) return;
      applyPreset(button.dataset.preset);
    });

    dom.mixer.addEventListener('click', handleMixerClick);
    dom.mixer.addEventListener('input', handleMixerInput);
    dom.mixer.addEventListener('change', handleMixerChange);

    dom.timeline.addEventListener('pointerdown', onTimelinePointerDown);
    dom.timeline.addEventListener('pointermove', onTimelinePointerMove);
    dom.timeline.addEventListener('pointerup', onTimelinePointerUp);
    dom.timeline.addEventListener('pointercancel', onTimelinePointerUp);
    dom.timeline.addEventListener('pointerleave', onTimelinePointerLeave);

    dom.importRadioBtn.addEventListener('click', importToRadio);
    dom.downloadWavBtn.addEventListener('click', downloadWav);
    dom.downloadProjectBtn.addEventListener('click', downloadProject);
    dom.downloadJsBtn.addEventListener('click', downloadJs);

    dom.targetPlaylist.addEventListener('input', function () {
      try { localStorage.setItem(STORE.playlist, targetPlaylistValue()); } catch (e) {}
      updateImportNote();
    });
    dom.targetPlaylist.addEventListener('change', updateImportNote);

    dom.radioUrl.addEventListener('input', function () {
      try { localStorage.setItem(STORE.radioUrl, dom.radioUrl.value.trim()); } catch (e) {}
      updateImportNote();
    });
    dom.radioUrl.addEventListener('change', updateImportNote);

    dom.loadMusicBtn.addEventListener('click', function () { dom.musicInput.click(); });
    dom.loadProjectBtn.addEventListener('click', function () { dom.projectInput.click(); });

    dom.musicInput.addEventListener('change', function () {
      const file = dom.musicInput.files && dom.musicInput.files[0];
      dom.musicInput.value = '';
      if (file) loadMusicFile(file);
    });
    dom.projectInput.addEventListener('change', function () {
      const file = dom.projectInput.files && dom.projectInput.files[0];
      dom.projectInput.value = '';
      if (file) loadProjectFile(file);
    });

    [dom.helpBtn, dom.helpBtn2].forEach(function (button) {
      if (button) button.addEventListener('click', openHelp);
    });
    if (dom.helpClose) dom.helpClose.addEventListener('click', closeHelp);
    if (dom.helpDialog) {
      dom.helpDialog.addEventListener('click', function (event) {
        if (event.target === dom.helpDialog) closeHelp();
      });
    }

    if (dom.clearLogBtn) {
      dom.clearLogBtn.addEventListener('click', function () {
        dom.log.innerHTML = '';
        state.logCount = 0;
        log('日志已清空');
      });
    }

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', redrawTimeline);

    if (window.ResizeObserver && dom.timeline) {
      const observer = new ResizeObserver(redrawTimeline);
      observer.observe(dom.timeline);
    }
  }

  /* ---------- 偏好与初始化 ---------- */

  function loadPreferences() {
    let playlist = '';
    let radioUrl = '';
    try {
      playlist = localStorage.getItem(STORE.playlist) || '';
      radioUrl = localStorage.getItem(STORE.radioUrl) || '';
    } catch (e) {}

    dom.targetPlaylist.value = playlist && playlist !== '本地导入' ? playlist : Forge.FORGE_PLAYLIST;
    dom.radioUrl.value = radioUrl || RADIO_HOME;
    updateImportNote();
  }

  function flushMixes() {
    try { localStorage.setItem(STORE.mixes, JSON.stringify(state.mixes)); } catch (e) {}
    try {
      if (state.currentId) localStorage.setItem(STORE.current, state.currentId);
    } catch (e) {}
  }

  function init() {
    loadSavedMixes();
    loadBuiltInTracks();
    loadPreferences();

    state.tracks.forEach(function (track) { ensureMix(track); });

    let currentId = '';
    try { currentId = localStorage.getItem(STORE.current) || ''; } catch (e) {}
    if (!state.tracks.some(function (track) { return track.id === currentId; })) {
      currentId = state.tracks.length ? state.tracks[0].id : '';
    }

    const track = state.tracks.find(function (item) { return item.id === currentId; });
    if (track) {
      state.master = ensureMix(track).master;
      engine.setVolume(state.master, false);
    }

    bindEvents();
    renderTrackList();

    if (track) {
      selectTrack(track.id, { force: true });
      log('共鸣工坊已就绪 · ' + state.tracks.length + ' 首曲目 · ' + Forge.INSTRUMENTS.length + ' 种音色 + 环境底噪', 'ok');
      if (location.protocol === 'file:') {
        log('当前以 file:// 打开；直接导入电台不可用，建议下载 WAV 或 .forge.json 后手动导入。', 'warn');
      }
    } else {
      log('没有找到可用曲目，请载入 music.js。', 'warn');
      toast('没有找到曲目，请载入 music.js');
      setStatus('EMPTY');
    }

    requestAnimationFrame(tick);
  }

  window.addEventListener('pagehide', flushMixes);
  window.addEventListener('beforeunload', flushMixes);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
