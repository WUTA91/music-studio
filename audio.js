/* =========================================================
   共鸣电台 · 音频引擎
   一个极小的 Web Audio 合成器 + 播放调度器。
   内置曲目是“音符事件”，本地文件则走 AudioBuffer。
   ========================================================= */
(function () {
  'use strict';

  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  const hz = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };

  class RadioEngine {
    constructor() {
      this.ctx = null;
      this.track = null;
      this.trackId = null;
      this.duration = 0;
      this.offset = 0;
      this.startedAt = 0;
      this.playing = false;
      this.volume = 0.8;
      this.muted = false;
      this.onended = null;
      this.onstate = null;

      this._voices = new Set();
      this._timer = null;
      this._events = null;
      this._nextEvent = 0;
      this._buffer = null;
      this._bufferSource = null;
      this._bufferGain = null;
      this._texture = null;
      this._textureKind = null;
      this._endFired = false;
      this._noiseBuffer = null;
      this._bpm = 120;
      this._delayTime = 0.36;
      this._delay = null;
      this._volumeGain = null;
      this._analyser = null;
    }

    /* ---------- 生命周期 ---------- */

    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return Promise.reject(new Error('当前浏览器不支持 Web Audio'));
        this._setup(new AC({ latencyHint: 'interactive' }));
      }
      if (this.ctx.state === 'suspended') return this.ctx.resume().catch(function () {});
      return Promise.resolve();
    }

    _setup(ctx) {
      this.ctx = ctx;

      const mix = ctx.createGain();
      mix.gain.value = 0.9;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;

      const vol = ctx.createGain();
      vol.gain.value = this._volumeValue();

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.82;
      analyser.minDecibels = -72;
      analyser.maxDecibels = -12;

      mix.connect(comp);
      comp.connect(vol);
      vol.connect(analyser);
      analyser.connect(ctx.destination);

      this.mix = mix;
      this.comp = comp;
      this.volumeGain = vol;
      this._volumeGain = vol;
      this.analyser = analyser;
      this._analyser = analyser;

      // 混响
      const conv = ctx.createConvolver();
      conv.buffer = this._makeImpulse(2.7, 3.1);
      const revIn = ctx.createGain();
      const revWet = ctx.createGain();
      revIn.gain.value = 1;
      revWet.gain.value = 0.5;
      revIn.connect(conv);
      conv.connect(revWet);
      revWet.connect(mix);
      this.revIn = revIn;

      // 附点八分延迟
      const delay = ctx.createDelay(2);
      delay.delayTime.value = this._delayTime;
      const fb = ctx.createGain();
      fb.gain.value = 0.33;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2400;
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.55;
      delay.connect(damp);
      damp.connect(fb);
      fb.connect(delay);
      damp.connect(delayWet);
      delayWet.connect(mix);
      this.delayIn = delay;
      this._delay = delay;
      this._updateDelay();
    }

    _volumeValue() {
      if (this.muted) return 0;
      return Math.pow(clamp(this.volume, 0, 1), 1.5) * 0.9;
    }

    setVolume(v, muted) {
      this.volume = clamp(v, 0, 1);
      if (typeof muted === 'boolean') this.muted = muted;
      if (this._volumeGain && this.ctx) {
        this._volumeGain.gain.setTargetAtTime(this._volumeValue(), this.ctx.currentTime, 0.02);
      }
    }

    _updateDelay() {
      this._delayTime = clamp((60 / (this._bpm || 120)) * 0.75, 0.14, 1.2);
      if (this._delay && this.ctx) {
        this._delay.delayTime.setTargetAtTime(this._delayTime, this.ctx.currentTime, 0.08);
      }
    }

    load(track) {
      this._silence();
      this.track = track;
      this.trackId = track.id;
      this.duration = track.duration || 0;
      this.offset = 0;
      this.playing = false;
      this._events = track.events || null;
      this._buffer = track.buffer || null;
      this._bpm = track.bpm || 120;
      this._nextEvent = 0;
      this._endFired = false;
      if (this.mix) this.mix.gain.value = 0.9 * (track.gain || 1);
      this._updateDelay();
    }

    async play() {
      if (!this.track) return;
      if (this.playing) return;
      await this.ensure();
      if (this.playing) return;

      if (this.offset >= this.duration - 0.05) {
        this.offset = 0;
        this._nextEvent = 0;
        this._endFired = false;
      }

      this.startedAt = this.ctx.currentTime - this.offset;
      this.playing = true;

      if (this._buffer) {
        if (!this._bufferSource) this._startBuffer(this.offset);
      } else if (this._events) {
        this._pump();
      }

      this._ensureTexture();
      this._startTimer();
      this._emit();
    }

    pause() {
      if (!this.playing) return;
      this.offset = this.currentTime;
      this.playing = false;
      this._stopTimer();
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(function () {});
      }
      this._emit();
    }

    stop() {
      this._silence();
      this.offset = 0;
      this._nextEvent = 0;
      this._endFired = false;
      this._emit();
    }

    seek(t) {
      if (!this.track) return;
      const target = clamp(Number(t) || 0, 0, Math.max(0, this.duration - 0.02));
      this._stopBuffer();
      this._panic();
      this.offset = target;
      this._endFired = false;
      if (this._events) this._nextEvent = this._findEvent(target);

      if (this.playing && this.ctx) {
        this.startedAt = this.ctx.currentTime - target;
        if (this._buffer) this._startBuffer(target);
        else if (this._events) this._pump();
      }
      this._emit();
    }

    get currentTime() {
      if (!this.playing || !this.ctx) return this.offset;
      return clamp(this.ctx.currentTime - this.startedAt, 0, this.duration || 0);
    }

    _emit() {
      if (typeof this.onstate === 'function') this.onstate(this);
    }

    _startTimer() {
      this._stopTimer();
      const self = this;
      this._timer = setInterval(function () { self._tick(); }, 150);
    }

    _stopTimer() {
      if (this._timer) {
        clearInterval(this._timer);
        this._timer = null;
      }
    }

    _tick() {
      if (!this.playing || !this.ctx) return;
      if (this._events) this._pump();
      if (!this.duration) return;
      const pos = this.ctx.currentTime - this.startedAt;
      if (pos >= this.duration - 0.02) this._finish();
    }

    _finish() {
      if (this._endFired) return;
      this._endFired = true;
      this.playing = false;
      this.offset = this.duration;
      this._stopTimer();
      this._stopBuffer();
      this._stopTexture();
      this._emit();
      if (typeof this.onended === 'function') this.onended();
    }

    _silence() {
      this._stopTimer();
      this._panic();
      this._stopBuffer();
      this._stopTexture();
      this.playing = false;
    }

    _pump() {
      if (!this.playing || !this.ctx || !this._events) return;
      const now = this.ctx.currentTime;
      const horizon = (now - this.startedAt) + 1.4;
      while (this._nextEvent < this._events.length) {
        const ev = this._events[this._nextEvent];
        if (ev.t > horizon) break;
        let when = this.startedAt + ev.t;
        if (when < now - 0.06) {
          this._nextEvent++;
          continue;
        }
        if (when < now + 0.004) when = now + 0.004;
        this._playEvent(ev, when);
        this._nextEvent++;
      }
    }

    _findEvent(t) {
      const list = this._events;
      if (!list) return 0;
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].t < t) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }

    _startBuffer(t) {
      if (!this.ctx || !this._buffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this._buffer;
      const g = this.ctx.createGain();
      g.gain.value = 1;
      src.connect(g);
      g.connect(this.mix);
      const offset = clamp(t, 0, Math.max(0, this._buffer.duration - 0.02));
      try {
        src.start(0, offset);
      } catch (e) {
        return;
      }
      const self = this;
      src.onended = function () {
        if (self._bufferSource === src) self._bufferSource = null;
      };
      this._bufferSource = src;
      this._bufferGain = g;
    }

    _stopBuffer() {
      if (this._bufferSource) {
        try { this._bufferSource.stop(); } catch (e) {}
        try { this._bufferSource.disconnect(); } catch (e) {}
        this._bufferSource = null;
      }
      if (this._bufferGain) {
        try { this._bufferGain.disconnect(); } catch (e) {}
        this._bufferGain = null;
      }
    }

    /* ---------- 声部管理 ---------- */

    _voice(pan, sends) {
      const c = this.ctx;
      const gain = c.createGain();
      gain.gain.value = 0;
      const outs = [gain];

      if (pan && Math.abs(pan) > 0.01) {
        const p = c.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        gain.connect(p);
        p.connect(this.mix);
        outs.push(p);
      } else {
        gain.connect(this.mix);
      }

      const s = sends || {};
      if (s.rev) {
        const r = c.createGain();
        r.gain.value = s.rev;
        gain.connect(r);
        r.connect(this.revIn);
        outs.push(r);
      }
      if (s.delay) {
        const d = c.createGain();
        d.gain.value = s.delay;
        gain.connect(d);
        d.connect(this.delayIn);
        outs.push(d);
      }

      const voice = { gain: gain, outs: outs, live: 0, sources: [] };
      this._voices.add(voice);
      return voice;
    }

    _track(voice, node) {
      const self = this;
      voice.live++;
      voice.sources.push(node);
      node.onended = function () {
        voice.live--;
        if (voice.live <= 0) {
          voice.outs.forEach(function (n) {
            try { n.disconnect(); } catch (e) {}
          });
          self._voices.delete(voice);
        }
      };
    }

    _panic() {
      if (!this.ctx) return;
      const self = this;
      const now = this.ctx.currentTime;
      this._voices.forEach(function (voice) {
        try {
          const g = voice.gain.gain;
          if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(now);
          else {
            g.cancelScheduledValues(now);
            g.setValueAtTime(g.value, now);
          }
          g.linearRampToValueAtTime(0.0001, now + 0.03);
        } catch (e) {}
        voice.sources.forEach(function (s) {
          try { s.stop(now + 0.045); } catch (e) {}
        });
        voice.outs.forEach(function (n) {
          setTimeout(function () { try { n.disconnect(); } catch (e) {} }, 100);
        });
      });
      this._voices.clear();
    }

    _noiseSource(when, dur) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      src.loop = true;
      src.start(when);
      src.stop(when + Math.max(0.02, dur));
      return src;
    }

    _noise() {
      if (this._noiseBuffer) return this._noiseBuffer;
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * 2);
      const buf = this.ctx.createBuffer(1, len, rate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
      return buf;
    }

    _makeImpulse(seconds, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let last = 0;
        for (let i = 0; i < len; i++) {
          const n = Math.random() * 2 - 1;
          last = last * 0.68 + n * 0.32;
          const env = Math.pow(1 - i / len, decay);
          data[i] = last * env;
        }
      }
      return buf;
    }

    async decode(arrayBuffer) {
      await this.ensure();
      return this.ctx.decodeAudioData(arrayBuffer);
    }

    /* ---------- 乐器 ---------- */

    _playEvent(ev, when) {
      switch (ev.kind) {
        case 'kick': this._kick(ev, when); break;
        case 'snare': this._snare(ev, when); break;
        case 'hat':
        case 'openhat': this._hat(ev, when); break;
        case 'clap': this._clap(ev, when); break;
        case 'shaker': this._shaker(ev, when); break;
        case 'rim': this._rim(ev, when); break;
        case 'bass': this._bass(ev, when); break;
        case 'sub': this._sub(ev, when); break;
        case 'keys': this._keys(ev, when); break;
        case 'piano': this._piano(ev, when); break;
        case 'pad': this._pad(ev, when); break;
        case 'pluck': this._pluck(ev, when); break;
        case 'lead': this._lead(ev, when); break;
        case 'bell': this._bell(ev, when); break;
        case 'stab': this._stab(ev, when); break;
        case 'riser': this._riser(ev, when); break;
        /* 电音 */
        case 'supersaw': this._supersaw(ev, when); break;
        case 'fm': this._fm(ev, when); break;
        case 'chip': this._chip(ev, when); break;
        case 'wobble': this._wobble(ev, when); break;
        case 'gate': this._gate(ev, when); break;
        /* 摇滚 */
        case 'gtr': this._gtr(ev, when); break;
        case 'distbass': this._distbass(ev, when); break;
        case 'tom': this._tom(ev, when); break;
        case 'crash': this._crash(ev, when); break;
        /* 古典 */
        case 'strings': this._strings(ev, when); break;
        case 'cello': this._cello(ev, when); break;
        case 'violin': this._violin(ev, when); break;
        case 'flute': this._flute(ev, when); break;
        case 'choir': this._choir(ev, when); break;
        case 'organ': this._organ(ev, when); break;
        case 'harp': this._harp(ev, when); break;
        case 'timpani': this._timpani(ev, when); break;
        case 'brass': this._brass(ev, when); break;
        default: break;
      }
    }

    _kick(ev, when) {
      const c = this.ctx;
      const v = this._voice(0, {});
      const level = 0.92 * (ev.v == null ? 1 : ev.v);
      const g = v.gain.gain;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.004);
      g.exponentialRampToValueAtTime(0.0001, when + 0.4);

      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(158, when);
      osc.frequency.exponentialRampToValueAtTime(45, when + 0.12);
      osc.connect(v.gain);
      osc.start(when);
      osc.stop(when + 0.44);
      this._track(v, osc);

      const click = this._noiseSource(when, 0.03);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1500;
      const cg = c.createGain();
      cg.gain.setValueAtTime(0.1 * (ev.v || 1), when);
      cg.gain.exponentialRampToValueAtTime(0.0001, when + 0.025);
      click.connect(hp);
      hp.connect(cg);
      cg.connect(v.gain);
      this._track(v, click);
    }

    _snare(ev, when) {
      const c = this.ctx;
      const v = this._voice(ev.pan, { rev: 0.07 });
      const level = 0.4 * (ev.v == null ? 1 : ev.v);
      const g = v.gain.gain;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.003);
      g.exponentialRampToValueAtTime(0.0001, when + 0.22);

      const noise = this._noiseSource(when, 0.24);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 420;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 0.85;
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);

      const body = c.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(188, when);
      body.frequency.exponentialRampToValueAtTime(145, when + 0.08);
      const bg = c.createGain();
      bg.gain.value = 0.42;
      body.connect(bg);
      bg.connect(v.gain);
      body.start(when);
      body.stop(when + 0.18);
      this._track(v, body);
    }

    _hat(ev, when) {
      const c = this.ctx;
      const open = ev.kind === 'openhat' || ev.open;
      const decay = open ? 0.28 : 0.045;
      const v = this._voice(ev.pan, {});
      const level = (open ? 0.13 : 0.15) * (ev.v == null ? 1 : ev.v);
      const g = v.gain.gain;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.002);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const noise = this._noiseSource(when, decay + 0.02);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6800;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 10800;
      bp.Q.value = 0.7;
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);
    }

    _clap(ev, when) {
      const c = this.ctx;
      const v = this._voice(ev.pan, { rev: 0.1 });
      const g = v.gain.gain;
      const lvl = (ev.v == null ? 1 : ev.v) * 0.34;
      g.setValueAtTime(0.0001, when);
      for (let i = 0; i < 3; i++) {
        const t = when + i * 0.011;
        g.setValueAtTime(lvl * (1 - i * 0.18), t);
        g.exponentialRampToValueAtTime(0.02, t + 0.009);
      }
      g.setValueAtTime(lvl * 0.55, when + 0.038);
      g.exponentialRampToValueAtTime(0.0001, when + 0.24);

      const noise = this._noiseSource(when, 0.26);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 500;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 1.1;
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);
    }

    _shaker(ev, when) {
      const c = this.ctx;
      const v = this._voice(ev.pan, {});
      const g = v.gain.gain;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(0.09 * (ev.v || 1), when + 0.012);
      g.exponentialRampToValueAtTime(0.0001, when + 0.08);

      const noise = this._noiseSource(when, 0.1);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5200;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 7800;
      bp.Q.value = 1.4;
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);
    }

    _rim(ev, when) {
      const c = this.ctx;
      const v = this._voice(ev.pan, { rev: 0.08 });
      const g = v.gain.gain;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(0.1 * (ev.v || 1), when + 0.002);
      g.exponentialRampToValueAtTime(0.0001, when + 0.035);

      const osc = c.createOscillator();
      osc.type = 'square';
      osc.frequency.value = 1720;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 2.5;
      osc.connect(bp);
      bp.connect(v.gain);
      osc.start(when);
      osc.stop(when + 0.05);
      this._track(v, osc);
    }

    _bass(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.08, ev.d || 0.25);
      const acid = ev.tone === 'acid';
      const v = this._voice(ev.pan, { rev: 0.02 });
      const g = v.gain.gain;
      const level = (acid ? 0.3 : 0.29) * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.008);
      g.setValueAtTime(level, when + Math.max(0.03, dur * 0.72));
      g.exponentialRampToValueAtTime(0.0001, when + dur + 0.07);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = acid ? 6.5 : 2;
      const startCut = acid ? 1500 : 620;
      const endCut = acid ? 260 : 420;
      filter.frequency.setValueAtTime(startCut, when);
      filter.frequency.exponentialRampToValueAtTime(endCut, when + Math.min(0.22, dur));
      filter.connect(v.gain);

      const saw = c.createOscillator();
      saw.type = acid ? 'sawtooth' : 'triangle';
      saw.frequency.value = f;
      const sawGain = c.createGain();
      sawGain.gain.value = 0.85;
      saw.connect(sawGain);
      sawGain.connect(filter);
      saw.start(when);
      saw.stop(when + dur + 0.09);
      this._track(v, saw);

      const sub = c.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const subGain = c.createGain();
      subGain.gain.value = 0.65;
      sub.connect(subGain);
      subGain.connect(filter);
      sub.start(when);
      sub.stop(when + dur + 0.09);
      this._track(v, sub);
    }

    _sub(ev, when) {
      const c = this.ctx;
      const dur = Math.max(0.2, ev.d || 1);
      const v = this._voice(0, {});
      const g = v.gain.gain;
      const level = 0.3 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.04);
      g.setValueAtTime(level, when + Math.max(0.1, dur * 0.8));
      g.exponentialRampToValueAtTime(0.0001, when + dur + 0.35);

      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz(ev.f);
      osc.connect(v.gain);
      osc.start(when);
      osc.stop(when + dur + 0.4);
      this._track(v, osc);
    }

    _keys(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.15, ev.d || 0.3);
      const v = this._voice(ev.pan, { rev: 0.3 });
      const g = v.gain.gain;
      const level = 0.075 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.55;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.006);
      g.exponentialRampToValueAtTime(level * 0.48, when + Math.min(0.24, dur + 0.08));
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3200;
      filter.connect(v.gain);

      const o1 = c.createOscillator();
      o1.type = 'sine';
      o1.frequency.value = f;
      o1.connect(filter);
      o1.start(when);
      o1.stop(end + 0.02);
      this._track(v, o1);

      const o2 = c.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = f;
      o2.detune.value = 5;
      const g2 = c.createGain();
      g2.gain.value = 0.42;
      o2.connect(g2);
      g2.connect(filter);
      o2.start(when);
      o2.stop(end + 0.02);
      this._track(v, o2);

      const o3 = c.createOscillator();
      o3.type = 'sine';
      o3.frequency.value = f * 2;
      const g3 = c.createGain();
      g3.gain.value = 0.15;
      o3.connect(g3);
      g3.connect(filter);
      o3.start(when);
      o3.stop(end + 0.02);
      this._track(v, o3);
    }

    _piano(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.2, ev.d || 0.5);
      const v = this._voice(ev.pan, { rev: 0.38 });
      const g = v.gain.gain;
      const level = 0.095 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.9;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.004);
      g.exponentialRampToValueAtTime(level * 0.35, when + 0.42);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 4600;
      filter.connect(v.gain);

      const o1 = c.createOscillator();
      o1.type = 'triangle';
      o1.frequency.value = f;
      o1.connect(filter);
      o1.start(when);
      o1.stop(end + 0.02);
      this._track(v, o1);

      const o2 = c.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = f * 2;
      const g2 = c.createGain();
      g2.gain.value = 0.22;
      o2.connect(g2);
      g2.connect(filter);
      o2.start(when);
      o2.stop(end + 0.02);
      this._track(v, o2);
    }

    _pad(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.8, ev.d || 1);
      const v = this._voice(ev.pan, { rev: 0.55 });
      const g = v.gain.gain;
      const level = 0.034 * (ev.v == null ? 1 : ev.v);
      const hold = when + Math.max(0.85, dur);
      const end = hold + 1.9;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.6);
      g.setValueAtTime(level, hold);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;
      filter.Q.value = 0.5;
      filter.connect(v.gain);

      const a = c.createOscillator();
      a.type = 'sawtooth';
      a.frequency.value = f;
      a.detune.value = -7;
      const ag = c.createGain();
      ag.gain.value = 0.5;
      a.connect(ag);
      ag.connect(filter);
      a.start(when);
      a.stop(end + 0.05);
      this._track(v, a);

      const b = c.createOscillator();
      b.type = 'sawtooth';
      b.frequency.value = f;
      b.detune.value = 7;
      const bg = c.createGain();
      bg.gain.value = 0.5;
      b.connect(bg);
      bg.connect(filter);
      b.start(when);
      b.stop(end + 0.05);
      this._track(v, b);

      const s = c.createOscillator();
      s.type = 'sine';
      s.frequency.value = f / 2;
      const sg = c.createGain();
      sg.gain.value = 0.18;
      s.connect(sg);
      sg.connect(filter);
      s.start(when);
      s.stop(end + 0.05);
      this._track(v, s);
    }

    _pluck(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const decay = clamp((ev.d || 0.2) + 0.2, 0.2, 0.65);
      const v = this._voice(ev.pan, { rev: 0.14, delay: 0.26 });
      const g = v.gain.gain;
      const level = 0.125 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.003);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(4800, when);
      filter.frequency.exponentialRampToValueAtTime(800, when + decay);
      filter.connect(v.gain);

      const o1 = c.createOscillator();
      o1.type = 'triangle';
      o1.frequency.value = f;
      o1.connect(filter);
      o1.start(when);
      o1.stop(when + decay + 0.03);
      this._track(v, o1);

      const o2 = c.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.value = f;
      o2.detune.value = 5;
      const og = c.createGain();
      og.gain.value = 0.22;
      o2.connect(og);
      og.connect(filter);
      o2.start(when);
      o2.stop(when + decay + 0.03);
      this._track(v, o2);
    }

    _lead(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.18, ev.d || 0.4);
      const end = when + dur + 0.3;
      const v = this._voice(ev.pan, { rev: 0.25, delay: 0.2 });
      const g = v.gain.gain;
      const level = 0.105 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.02);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2200;
      filter.Q.value = 0.8;
      filter.connect(v.gain);

      const o1 = c.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = f;
      const g1 = c.createGain();
      g1.gain.value = 0.5;
      o1.connect(g1);
      g1.connect(filter);
      o1.start(when);
      o1.stop(end + 0.03);
      this._track(v, o1);

      const o2 = c.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = f;
      o2.detune.value = -6;
      const g2 = c.createGain();
      g2.gain.value = 0.55;
      o2.connect(g2);
      g2.connect(filter);
      o2.start(when);
      o2.stop(end + 0.03);
      this._track(v, o2);

      const o3 = c.createOscillator();
      o3.type = 'sine';
      o3.frequency.value = f * 2;
      const g3 = c.createGain();
      g3.gain.value = 0.1;
      o3.connect(g3);
      g3.connect(filter);
      o3.start(when);
      o3.stop(end + 0.03);
      this._track(v, o3);

      const lfo = c.createOscillator();
      lfo.frequency.value = 5.2;
      const lg = c.createGain();
      lg.gain.value = 3.5;
      lfo.connect(lg);
      lg.connect(o1.detune);
      lg.connect(o2.detune);
      lfo.start(when);
      lfo.stop(end + 0.03);
      this._track(v, lfo);
    }

    _bell(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const v = this._voice(ev.pan, { rev: 0.36, delay: 0.3 });
      const level = 0.145 * (ev.v == null ? 1 : ev.v);
      v.gain.gain.setValueAtTime(1, when);

      const partials = [
        [1, 0.55, 1.5],
        [2.76, 0.2, 0.85],
        [5.4, 0.07, 0.45]
      ];
      partials.forEach(function (p) {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f * p[0];
        const g = c.createGain();
        const peak = level * p[1];
        g.gain.setValueAtTime(0.0001, when);
        g.gain.linearRampToValueAtTime(peak, when + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, when + p[2]);
        osc.connect(g);
        g.connect(v.gain);
        osc.start(when);
        osc.stop(when + p[2] + 0.03);
        this._track(v, osc);
      }, this);
    }

    _stab(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.1, ev.d || 0.2);
      const v = this._voice(ev.pan, { rev: 0.16 });
      const g = v.gain.gain;
      const level = 0.058 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.004);
      g.exponentialRampToValueAtTime(0.0001, when + dur + 0.12);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1900;
      filter.Q.value = 1;
      filter.connect(v.gain);

      [-8, 0, 8].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        const og = c.createGain();
        og.gain.value = 0.33;
        osc.connect(og);
        og.connect(filter);
        osc.start(when);
        osc.stop(when + dur + 0.15);
        this._track(v, osc);
      }, this);
    }

    _riser(ev, when) {
      const c = this.ctx;
      const dur = Math.max(0.4, ev.d || 2);
      const v = this._voice(0, { rev: 0.25 });
      const g = v.gain.gain;
      const level = 0.12 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + dur * 0.82);
      g.exponentialRampToValueAtTime(0.0001, when + dur);

      const noise = this._noiseSource(when, dur + 0.05);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.7;
      bp.frequency.setValueAtTime(380, when);
      bp.frequency.exponentialRampToValueAtTime(9000, when + dur * 0.95);
      noise.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);
    }

    /* ---------- 扩展音色：电音 ---------- */

    /* 失真曲线：tanh 软削波，全引擎共用一份 */
    _driveCurve() {
      if (this._driveCache) return this._driveCache;
      const n = 2048;
      const k = 3.1;
      const curve = new Float32Array(n);
      const norm = Math.tanh(k);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * k) / norm;
      }
      this._driveCache = curve;
      return curve;
    }

    _driver() {
      const node = this.ctx.createWaveShaper();
      node.curve = this._driveCurve();
      node.oversample = '2x';
      return node;
    }

    /* 超级锯齿：7 支锯齿堆叠，trance / EDM 主音 */
    _supersaw(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.12, ev.d || 0.4);
      const v = this._voice(ev.pan, { rev: 0.18, delay: 0.18 });
      const g = v.gain.gain;
      const level = 0.125 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.14;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.012);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.1;
      filter.frequency.setValueAtTime(3800, when);
      filter.frequency.exponentialRampToValueAtTime(2400, when + dur + 0.1);
      filter.connect(v.gain);

      [-19, -12, -6, 0, 6, 12, 19].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        const og = c.createGain();
        og.gain.value = 0.16;
        osc.connect(og);
        og.connect(filter);
        osc.start(when);
        osc.stop(end + 0.02);
        this._track(v, osc);
      }, this);
    }

    /* FM 主音：正弦载波 + 正弦调频，数字感的金属音 */
    _fm(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.16, ev.d || 0.4);
      const ratio = isFinite(Number(ev.ratio)) ? clamp(Number(ev.ratio), 0.5, 8) : 2;
      const v = this._voice(ev.pan, { rev: 0.16, delay: 0.16 });
      const g = v.gain.gain;
      const level = 0.092 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.2;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.018);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const carrier = c.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = f;
      carrier.connect(v.gain);
      carrier.start(when);
      carrier.stop(end + 0.02);
      this._track(v, carrier);

      const mod = c.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = f * ratio;
      const modGain = c.createGain();
      modGain.gain.setValueAtTime(f * 1.6, when);
      modGain.gain.exponentialRampToValueAtTime(f * 0.22, when + Math.min(0.32, dur));
      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      mod.start(when);
      mod.stop(end + 0.02);
      this._track(v, mod);
    }

    /* 芯片音：短方波，8-bit 那种直愣愣的亮 */
    _chip(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = clamp(ev.d || 0.12, 0.05, 0.5);
      const v = this._voice(ev.pan, {});
      const g = v.gain.gain;
      const level = 0.088 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.02;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.002);
      g.setValueAtTime(level, when + dur * 0.72);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 7200;
      filter.connect(v.gain);

      const osc = c.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f;
      osc.connect(filter);
      osc.start(when);
      osc.stop(end + 0.01);
      this._track(v, osc);
    }

    /* 摇摆贝斯：锯齿压在滤波器上，LFO 扫出 wobble */
    _wobble(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.12, ev.d || 0.3);
      const rate = isFinite(Number(ev.rate)) ? clamp(Number(ev.rate), 0.5, 16) : 4.2;
      const v = this._voice(ev.pan, { rev: 0.04 });
      const g = v.gain.gain;
      const level = 0.235 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.1;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.006);
      g.setValueAtTime(level, when + Math.max(0.06, dur * 0.7));
      g.exponentialRampToValueAtTime(0.0001, when + dur + 0.08);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 5.5;
      filter.frequency.value = 520;
      filter.connect(v.gain);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = rate;
      const lfoGain = c.createGain();
      lfoGain.gain.value = 380;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);

      const saw = c.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = f;
      const sawGain = c.createGain();
      sawGain.gain.value = 0.8;
      saw.connect(sawGain);
      sawGain.connect(filter);
      saw.start(when);
      saw.stop(end + 0.02);
      this._track(v, saw);

      const sub = c.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const subGain = c.createGain();
      subGain.gain.value = 0.5;
      sub.connect(subGain);
      subGain.connect(filter);
      sub.start(when);
      sub.stop(end + 0.02);
      this._track(v, sub);
    }

    /* 门限铺底：铺底被 LFO 切成一个个十六分，trance gate */
    _gate(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.8, ev.d || 2);
      const rate = isFinite(Number(ev.rate)) ? clamp(Number(ev.rate), 1, 16) : 8;
      const v = this._voice(ev.pan, { rev: 0.45 });
      const g = v.gain.gain;
      const level = 0.05 * (ev.v == null ? 1 : ev.v);
      const hold = when + dur;
      const end = hold + 0.9;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.18);
      g.setValueAtTime(level, hold);
      g.exponentialRampToValueAtTime(0.0001, end);

      const trem = c.createGain();
      trem.gain.value = 0.55;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.6;
      trem.connect(filter);
      filter.connect(v.gain);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = rate;
      const lfoGain = c.createGain();
      lfoGain.gain.value = 0.45;
      lfo.connect(lfoGain);
      lfoGain.connect(trem.gain);
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);

      const voiceGain = c.createGain();
      voiceGain.gain.value = 0.5;
      voiceGain.connect(trem);

      [-7, 7].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        osc.connect(voiceGain);
        osc.start(when);
        osc.stop(end + 0.02);
        this._track(v, osc);
      }, this);

      const sub = c.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f / 2;
      const subGain = c.createGain();
      subGain.gain.value = 0.18;
      sub.connect(subGain);
      subGain.connect(voiceGain);
      sub.start(when);
      sub.stop(end + 0.02);
      this._track(v, sub);
    }

    /* ---------- 扩展音色：摇滚 ---------- */

    /* 失真吉他：双锯齿过软削波，tone:'mute' 是闷音 */
    _gtr(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const mute = ev.tone === 'mute';
      const dur = Math.max(0.1, ev.d || 0.35);
      const v = this._voice(ev.pan, { rev: mute ? 0.06 : 0.14 });
      const g = v.gain.gain;
      const level = (mute ? 0.05 : 0.062) * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.1;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.003);
      if (mute) g.exponentialRampToValueAtTime(level * 0.35, when + Math.min(0.14, dur + 0.02));
      else g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = mute ? 0.7 : 0.9;
      filter.frequency.value = mute ? 1500 : 3400;
      filter.connect(v.gain);

      const shaper = this._driver();
      shaper.connect(filter);

      const pre = c.createGain();
      pre.gain.value = mute ? 1.3 : 0.95;
      pre.connect(shaper);

      [-8, 8].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        const og = c.createGain();
        og.gain.value = 0.5;
        osc.connect(og);
        og.connect(pre);
        osc.start(when);
        osc.stop(end + 0.02);
        this._track(v, osc);
      }, this);
    }

    /* 失真贝斯：锯齿压进更重的削波，摇滚的低频骨架 */
    _distbass(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.1, ev.d || 0.3);
      const v = this._voice(ev.pan, { rev: 0.02 });
      const g = v.gain.gain;
      const level = 0.235 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.006);
      g.setValueAtTime(level, when + Math.max(0.05, dur * 0.75));
      g.exponentialRampToValueAtTime(0.0001, when + dur + 0.08);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.2;
      filter.frequency.value = 480;
      filter.connect(v.gain);

      const shaper = this._driver();
      shaper.connect(filter);

      const pre = c.createGain();
      pre.gain.value = 1.5;
      pre.connect(shaper);

      const saw = c.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = f;
      const sawGain = c.createGain();
      sawGain.gain.value = 0.75;
      saw.connect(sawGain);
      sawGain.connect(pre);
      saw.start(when);
      saw.stop(when + dur + 0.1);
      this._track(v, saw);

      const sub = c.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const subGain = c.createGain();
      subGain.gain.value = 0.45;
      sub.connect(subGain);
      subGain.connect(filter);
      sub.start(when);
      sub.stop(when + dur + 0.1);
      this._track(v, sub);
    }

    /* 通通鼓：音高下坠的低鼓，f 决定鼓的音高 */
    _tom(ev, when) {
      const c = this.ctx;
      const f = isFinite(Number(ev.f)) ? hz(ev.f) : 120;
      const decay = clamp(ev.d || 0.34, 0.15, 1.2);
      const v = this._voice(ev.pan, { rev: 0.05 });
      const g = v.gain.gain;
      const level = 0.34 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.003);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 1.55, when);
      osc.frequency.exponentialRampToValueAtTime(f, when + 0.07);
      osc.connect(v.gain);
      osc.start(when);
      osc.stop(when + decay + 0.04);
      this._track(v, osc);

      const thud = this._noiseSource(when, 0.12);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      const tg = c.createGain();
      tg.gain.setValueAtTime(0.12 * (ev.v == null ? 1 : ev.v), when);
      tg.gain.exponentialRampToValueAtTime(0.0001, when + 0.1);
      thud.connect(lp);
      lp.connect(tg);
      tg.connect(v.gain);
      this._track(v, thud);
    }

    /* 镲片：长尾高频噪声，副歌和转场的开合 */
    _crash(ev, when) {
      const c = this.ctx;
      const decay = clamp(ev.d || 1.2, 0.4, 3);
      const v = this._voice(ev.pan, { rev: 0.22 });
      const g = v.gain.gain;
      const level = 0.14 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.006);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const noise = this._noiseSource(when, decay + 0.04);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2800;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 5200;
      bp.Q.value = 0.45;
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(v.gain);
      this._track(v, noise);
    }

    /* ---------- 扩展音色：古典 ---------- */

    /* 弦乐组：双锯齿 + 揉弦，做弦乐垫 */
    _strings(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.5, ev.d || 1);
      const v = this._voice(ev.pan, { rev: 0.42 });
      const g = v.gain.gain;
      const level = 0.048 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.35;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.16);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2300;
      filter.Q.value = 0.7;
      filter.connect(v.gain);

      const oscs = [];
      [-6, 6].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(when);
        osc.stop(end + 0.02);
        oscs.push(osc);
        this._track(v, osc);
      }, this);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 4.6;
      const lg = c.createGain();
      lg.gain.value = 4;
      lfo.connect(lg);
      oscs.forEach(function (osc) { lg.connect(osc.detune); });
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);
    }

    /* 大提琴：暗一点、身体共鸣更重的中低弦 */
    _cello(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.4, ev.d || 1);
      const v = this._voice(ev.pan, { rev: 0.3 });
      const g = v.gain.gain;
      const level = 0.075 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.3;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.09);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      filter.Q.value = 1.6;
      filter.connect(v.gain);

      const body = c.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = 260;
      body.Q.value = 2.2;
      body.gain.value = 4;
      body.connect(filter);

      const oscs = [];
      const saw = c.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = f;
      saw.connect(body);
      saw.start(when);
      saw.stop(end + 0.02);
      oscs.push(saw);
      this._track(v, saw);

      const tri = c.createOscillator();
      tri.type = 'triangle';
      tri.frequency.value = f;
      tri.detune.value = -4;
      const tg = c.createGain();
      tg.gain.value = 0.35;
      tri.connect(tg);
      tg.connect(body);
      tri.start(when);
      tri.stop(end + 0.02);
      oscs.push(tri);
      this._track(v, tri);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 4.2;
      const lg = c.createGain();
      lg.gain.value = 3;
      lfo.connect(lg);
      oscs.forEach(function (osc) { lg.connect(osc.detune); });
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);
    }

    /* 小提琴：亮、带弓噪、揉弦更明显 */
    _violin(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.3, ev.d || 0.8);
      const v = this._voice(ev.pan, { rev: 0.3 });
      const g = v.gain.gain;
      const level = 0.072 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.25;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.07);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 4800;
      filter.Q.value = 0.8;
      filter.connect(v.gain);

      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(filter);
      osc.start(when);
      osc.stop(end + 0.02);
      this._track(v, osc);

      const bow = this._noiseSource(when, dur + 0.25);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(f * 3.2, 1200, 8000);
      bp.Q.value = 1.4;
      const bg = c.createGain();
      bg.gain.setValueAtTime(0.0001, when);
      bg.gain.linearRampToValueAtTime(0.04 * (ev.v == null ? 1 : ev.v), when + 0.1);
      bg.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.2);
      bow.connect(bp);
      bp.connect(bg);
      bg.connect(v.gain);
      this._track(v, bow);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.8;
      const lg = c.createGain();
      lg.gain.value = 6;
      lfo.connect(lg);
      lg.connect(osc.detune);
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);
    }

    /* 长笛：正弦 + 气声，吹出来的空洞感 */
    _flute(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.25, ev.d || 0.6);
      const v = this._voice(ev.pan, { rev: 0.26 });
      const g = v.gain.gain;
      const level = 0.078 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.2;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.07);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      osc.connect(v.gain);
      osc.start(when);
      osc.stop(end + 0.02);
      this._track(v, osc);

      const breath = this._noiseSource(when, dur + 0.2);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(f * 2.1, 600, 9000);
      bp.Q.value = 0.9;
      const bg = c.createGain();
      bg.gain.setValueAtTime(0.0001, when);
      bg.gain.linearRampToValueAtTime(0.022 * (ev.v == null ? 1 : ev.v), when + 0.12);
      bg.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.18);
      breath.connect(bp);
      bp.connect(bg);
      bg.connect(v.gain);
      this._track(v, breath);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.4;
      const lg = c.createGain();
      lg.gain.value = 3;
      lfo.connect(lg);
      lg.connect(osc.detune);
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);
    }

    /* 人声合唱：两个共振峰做母音，慢起音 */
    _choir(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.6, ev.d || 1.5);
      const v = this._voice(ev.pan, { rev: 0.5 });
      const g = v.gain.gain;
      const level = 0.09 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.5;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.28);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      // 气息源：两支略微失谐的锯齿，谐波足够多才喂得动固定共振峰
      const source = c.createBiquadFilter();
      source.type = 'lowpass';
      source.frequency.value = 3200;
      source.Q.value = 0.6;

      const mixBus = c.createGain();
      mixBus.gain.value = 1;
      mixBus.connect(v.gain);

      const f1 = c.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.value = 720;
      f1.Q.value = 4.5;
      const f1g = c.createGain();
      f1g.gain.value = 1.9;
      source.connect(f1);
      f1.connect(f1g);
      f1g.connect(mixBus);

      const f2 = c.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.value = 1150;
      f2.Q.value = 3.6;
      const f2g = c.createGain();
      f2g.gain.value = 1.15;
      source.connect(f2);
      f2.connect(f2g);
      f2g.connect(mixBus);

      const body = c.createGain();
      body.gain.value = 0.18;
      source.connect(body);
      body.connect(mixBus);

      const oscs = [];
      [-9, 9].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        const og = c.createGain();
        og.gain.value = 0.5;
        osc.connect(og);
        og.connect(source);
        osc.start(when);
        osc.stop(end + 0.02);
        oscs.push(osc);
        this._track(v, osc);
      }, this);

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5;
      const lg = c.createGain();
      lg.gain.value = 5;
      lfo.connect(lg);
      oscs.forEach(function (osc) { lg.connect(osc.detune); });
      lfo.start(when);
      lfo.stop(end + 0.02);
      this._track(v, lfo);
    }

    /* 管风琴：一串整数泛音堆着按，教堂那种持续墙 */
    _organ(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.3, ev.d || 1);
      const v = this._voice(ev.pan, { rev: 0.32 });
      const g = v.gain.gain;
      const level = 0.052 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.4;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.05);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 6500;
      filter.connect(v.gain);

      [[1, 0.5], [2, 0.3], [3, 0.18], [4, 0.1]].forEach(function (p) {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f * p[0];
        osc.detune.value = p[0] % 2 ? -2 : 2;
        const og = c.createGain();
        og.gain.value = p[1];
        osc.connect(og);
        og.connect(filter);
        osc.start(when);
        osc.stop(end + 0.02);
        this._track(v, osc);
      }, this);
    }

    /* 竖琴：比钢琴更软、更长的拨弦 */
    _harp(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.3, ev.d || 0.6);
      const decay = clamp(dur + 0.55, 0.5, 1.8);
      const v = this._voice(ev.pan, { rev: 0.34, delay: 0.12 });
      const g = v.gain.gain;
      const level = 0.085 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.004);
      g.exponentialRampToValueAtTime(level * 0.42, when + 0.3);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 5200;
      filter.connect(v.gain);

      [[1, 1], [2, 0.24], [3, 0.09]].forEach(function (p) {
        const osc = c.createOscillator();
        osc.type = p[0] === 1 ? 'triangle' : 'sine';
        osc.frequency.value = f * p[0];
        const og = c.createGain();
        og.gain.value = p[1];
        osc.connect(og);
        og.connect(filter);
        osc.start(when);
        osc.stop(when + decay + 0.02);
        this._track(v, osc);
      }, this);
    }

    /* 定音鼓：低频冲击 + 鼓皮噪声 */
    _timpani(ev, when) {
      const c = this.ctx;
      const f = isFinite(Number(ev.f)) ? hz(ev.f) : 98;
      const decay = clamp(ev.d || 0.7, 0.3, 2);
      const v = this._voice(0, { rev: 0.12 });
      const g = v.gain.gain;
      const level = 0.3 * (ev.v == null ? 1 : ev.v);
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.006);
      g.exponentialRampToValueAtTime(0.0001, when + decay);

      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 1.08, when);
      osc.frequency.exponentialRampToValueAtTime(f, when + 0.12);
      osc.connect(v.gain);
      osc.start(when);
      osc.stop(when + decay + 0.04);
      this._track(v, osc);

      const skin = this._noiseSource(when, 0.16);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const ng = c.createGain();
      ng.gain.setValueAtTime(0.14 * (ev.v == null ? 1 : ev.v), when);
      ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.15);
      skin.connect(lp);
      lp.connect(ng);
      ng.connect(v.gain);
      this._track(v, skin);
    }

    /* 铜管：滤波器先开再合，吹出来的 blatt */
    _brass(ev, when) {
      const c = this.ctx;
      const f = hz(ev.f);
      const dur = Math.max(0.18, ev.d || 0.4);
      const v = this._voice(ev.pan, { rev: 0.22 });
      const g = v.gain.gain;
      const level = 0.07 * (ev.v == null ? 1 : ev.v);
      const end = when + dur + 0.18;
      g.setValueAtTime(0.0001, when);
      g.linearRampToValueAtTime(level, when + 0.025);
      g.setValueAtTime(level, when + dur);
      g.exponentialRampToValueAtTime(0.0001, end);

      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(420, when);
      filter.frequency.exponentialRampToValueAtTime(2400, when + 0.12);
      filter.frequency.exponentialRampToValueAtTime(1400, when + dur + 0.1);
      filter.connect(v.gain);

      [-5, 5].forEach(function (cents) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = cents;
        const og = c.createGain();
        og.gain.value = 0.5;
        osc.connect(og);
        og.connect(filter);
        osc.start(when);
        osc.stop(end + 0.02);
        this._track(v, osc);
      }, this);
    }

    /* ---------- 环境声 ---------- */

    _ensureTexture() {
      if (!this.track || !this.track.texture || this._texture || !this.ctx) return;
      const c = this.ctx;
      const kind = this.track.texture;
      const now = c.currentTime;

      const src = c.createBufferSource();
      src.buffer = this._noise();
      src.loop = true;

      const gain = c.createGain();
      const lfo = c.createOscillator();
      const lfoGain = c.createGain();
      const nodes = [gain, lfoGain];
      const rawTextureGain = Number(this.track.textureGain);
      const textureGain = clamp(isFinite(rawTextureGain) ? rawTextureGain : 1, 0, 3);

      if (kind === 'vinyl') {
        const hp = c.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 320;
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1250;
        bp.Q.value = 0.7;
        src.connect(hp);
        hp.connect(bp);
        bp.connect(gain);
        nodes.push(hp, bp);
        gain.gain.value = 0.022 * textureGain;
        lfo.frequency.value = 0.09;
        lfoGain.gain.value = 0.006 * textureGain;
      } else {
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 340;
        src.connect(lp);
        lp.connect(gain);
        nodes.push(lp);
        gain.gain.value = 0.017 * textureGain;
        lfo.frequency.value = 0.05;
        lfoGain.gain.value = 0.004 * textureGain;
      }

      gain.connect(this.mix);
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      src.start(now);
      lfo.start(now);
      this._texture = { src: src, gain: gain, lfo: lfo, nodes: nodes };
    }

    _stopTexture() {
      if (!this._texture) return;
      const tex = this._texture;
      this._texture = null;
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      try {
        tex.gain.gain.cancelScheduledValues(now);
        tex.gain.gain.setTargetAtTime(0.0001, now, 0.05);
      } catch (e) {}
      try { tex.src.stop(now + 0.3); } catch (e) {}
      try { tex.lfo.stop(now + 0.3); } catch (e) {}
      setTimeout(function () {
        tex.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) {} });
      }, 400);
    }
  }

  /* 质量检查：离屏渲染一首歌，返回峰值 / RMS 等数据 */
  RadioEngine.renderOffline = async function (track) {
    const sr = 44100;
    const dur = (track.duration || 60) + 0.6;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new OAC(2, Math.ceil(dur * sr), sr);
    const eng = new RadioEngine();
    eng._setup(off);
    eng.mix.gain.value = 0.9 * (track.gain || 1);
    eng.volumeGain.gain.value = 1;
    eng.track = track;
    eng._events = track.events || null;
    eng._bpm = track.bpm || 120;
    eng._updateDelay();
    if (track.events) {
      track.events.forEach(function (ev) { eng._playEvent(ev, ev.t + 0.03); });
    }
    if (track.texture) eng._ensureTexture();
    const buffer = await off.startRendering();
    let peak = 0;
    let sum = 0;
    let count = 0;
    let bad = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const s = data[i];
        if (!isFinite(s)) bad++;
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sum += s * s;
        count++;
      }
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    return {
      peak: peak,
      rms: rms,
      peakDb: 20 * Math.log10(peak || 1e-9),
      rmsDb: 20 * Math.log10(rms || 1e-9),
      bad: bad,
      duration: buffer.duration
    };
  };

  window.RadioEngine = RadioEngine;
})();
