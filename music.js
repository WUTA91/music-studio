/* =========================================================
   共鸣电台 · 内置曲目
   所有曲目均由 Web Audio 实时合成，项目内不含音频文件，
   也不依赖网络。每首歌是一串“音符事件”，由 audio.js 演奏。
   ========================================================= */
(function () {
  'use strict';

  const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  function midi(name) {
    if (typeof name === 'number') return name;
    const m = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(String(name).trim());
    if (!m) throw new Error('无法识别的音名: ' + name);
    let n = NOTE_INDEX[m[1].toUpperCase()] + 12 * (parseInt(m[3], 10) + 1);
    if (m[2] === '#') n += 1;
    if (m[2] === 'b') n -= 1;
    return n;
  }

  class Composer {
    constructor(bpm, bars, swing) {
      this.bpm = bpm;
      this.bars = bars;
      this.spb = 60 / bpm;          // 每拍秒数
      this.step = this.spb / 4;     // 十六分音符
      this.bar = this.spb * 4;
      this.swing = swing || 0;      // 反拍微延迟（占十六分音符的比例）
      this.events = [];
    }

    at(bar, step) {
      const s = step || 0;
      return bar * this.bar + s * this.step + (this.swing && s % 2 === 1 ? this.step * this.swing : 0);
    }

    hit(kind, bar, step, v, extra) {
      const ev = Object.assign({ t: this.at(bar, step), kind: kind }, extra || {}, { v: v == null ? 1 : v });
      this.events.push(ev);
      return ev;
    }

    /* 16 步鼓组：X 重音 / x 常规 / o 轻 / g 幽灵音 */
    pattern(kind, startBar, bars, seq, opts) {
      const o = opts || {};
      const vel = { X: 1, x: 0.78, o: 0.45, g: 0.24 };
      const base = o.v == null ? 1 : o.v;
      for (let b = 0; b < bars; b++) {
        for (let s = 0; s < 16; s++) {
          const ch = seq[s % seq.length];
          if (!ch || ch === '.') continue;
          this.hit(kind, startBar + b, s, (vel[ch] || 0.7) * base, o);
        }
      }
    }

    note(kind, bar, step, name, durSteps, v, opts) {
      const o = opts || {};
      const ev = Object.assign({ t: this.at(bar, step), kind: kind, f: midi(name) }, o, {
        d: Math.max(0.25, durSteps) * this.step,
        v: v == null ? 1 : v
      });
      this.events.push(ev);
      return ev;
    }

    chord(kind, bar, step, names, durSteps, v, opts) {
      const o = opts || {};
      const spread = o.spread || 0;
      const t = this.at(bar, step);
      const d = Math.max(0.25, durSteps) * this.step;
      names.forEach((name, i) => {
        const pan = spread ? ((names.length === 1 ? 0 : i / (names.length - 1) - 0.5) * spread) : (o.pan || 0);
        const ev = Object.assign({}, o, { t: t, kind: kind, f: midi(name), d: d, v: v == null ? 1 : v, pan: pan });
        delete ev.spread;
        this.events.push(ev);
      });
    }

    /* [小节偏移, 十六分位置, 音名, 时值(十六分), 力度] */
    melody(kind, startBar, notes, opts) {
      const o = opts || {};
      notes.forEach(function (n) {
        this.note(kind, startBar + n[0], n[1], n[2], n[3], n[4] == null ? 0.85 : n[4], o);
      }, this);
    }
  }

  const songs = [];

  function define(def) { songs.push(def); }

  /* ---------------------------------------------------------
     01 · 晨光  ——  暖色 lo-fi，像上午十点靠窗的位置
     --------------------------------------------------------- */
  define({
    id: 'morning',
    title: '晨光',
    en: 'MORNING LIGHT',
    artist: '共鸣小组',
    genre: 'LO-FI',
    desc: '为上午十点写的歌。电钢琴、轻微的磁带底噪，和一杯放到温掉的手冲。',
    bpm: 82,
    gain: 1.0,
    bars: 48,
    swing: 0.14,
    tail: 2.5,
    key: 'F MAJOR',
    palette: ['#3a2016', '#c96a3a', '#f3c68b'],
    accent: '#f3b06a',
    accent2: '#ffd7a3',
    seed: 11,
    texture: 'vinyl',
    build: function (c) {
      const prog = [
        ['F3', 'A3', 'C4', 'E4', 'G4'],
        ['E3', 'G3', 'B3', 'D4'],
        ['D3', 'F3', 'A3', 'C4', 'E4'],
        ['C3', 'E3', 'G3', 'B3', 'D4']
      ];
      const roots = ['F2', 'E2', 'D2', 'C2'];
      const fifths = ['C3', 'B2', 'A2', 'G2'];

      const phraseA = [
        [0, 6, 'A4', 4, 0.9], [0, 10, 'C5', 4, 0.8],
        [1, 0, 'D5', 3, 0.9], [1, 4, 'C5', 2, 0.72], [1, 7, 'A4', 5, 0.8],
        [2, 2, 'G4', 3, 0.75], [2, 6, 'A4', 2, 0.78], [2, 8, 'C5', 6, 0.9],
        [3, 0, 'A4', 8, 0.85],
        [4, 4, 'C5', 3, 0.85], [4, 8, 'D5', 2, 0.78], [4, 10, 'E5', 5, 0.9],
        [5, 2, 'D5', 3, 0.85], [5, 6, 'C5', 2, 0.72], [5, 8, 'A4', 6, 0.8],
        [6, 0, 'G4', 2, 0.7], [6, 3, 'A4', 2, 0.74], [6, 6, 'C5', 2, 0.8], [6, 8, 'D5', 6, 0.9],
        [7, 2, 'C5', 10, 0.82]
      ];

      const phraseB = [
        [0, 2, 'C5', 3, 0.85], [0, 6, 'D5', 3, 0.8], [0, 10, 'F5', 5, 0.9],
        [1, 0, 'E5', 4, 0.85], [1, 4, 'D5', 2, 0.78], [1, 6, 'C5', 6, 0.85],
        [2, 0, 'A4', 3, 0.8], [2, 4, 'C5', 3, 0.85], [2, 8, 'D5', 6, 0.9],
        [3, 0, 'C5', 8, 0.85],
        [4, 2, 'D5', 3, 0.85], [4, 6, 'E5', 2, 0.78], [4, 8, 'G5', 5, 0.9],
        [5, 0, 'F5', 6, 0.85], [5, 6, 'E5', 2, 0.78], [5, 8, 'D5', 6, 0.85],
        [6, 0, 'C5', 3, 0.8], [6, 4, 'A4', 3, 0.78], [6, 8, 'G4', 6, 0.8],
        [7, 0, 'A4', 10, 0.85]
      ];

      // C 段：原来是空的 28–35 小节，补一条新旋律，别让旋律断掉
      const phraseC = [
        [0, 4, 'C5', 4, 0.85], [0, 9, 'A4', 3, 0.75],
        [1, 2, 'B4', 4, 0.8], [1, 8, 'G4', 4, 0.7],
        [2, 2, 'A4', 4, 0.8], [2, 7, 'C5', 5, 0.85],
        [3, 0, 'E4', 4, 0.62], [3, 6, 'G4', 6, 0.8],
        [4, 2, 'C5', 3, 0.82], [4, 6, 'E5', 5, 0.88],
        [5, 0, 'D5', 4, 0.8], [5, 6, 'B4', 5, 0.78],
        [6, 2, 'A4', 3, 0.75], [6, 6, 'F5', 6, 0.85],
        [7, 0, 'C5', 8, 0.8]
      ];

      // A 段的变体：第三次出现时把后半段挑高，不再一模一样
      const phraseA2 = [
        [0, 6, 'A4', 4, 0.9], [0, 10, 'C5', 4, 0.8],
        [1, 0, 'D5', 3, 0.9], [1, 4, 'C5', 2, 0.72], [1, 7, 'A4', 5, 0.8],
        [2, 2, 'G4', 3, 0.75], [2, 6, 'A4', 2, 0.78], [2, 8, 'C5', 6, 0.9],
        [3, 0, 'A4', 8, 0.85],
        [4, 4, 'C5', 3, 0.85], [4, 8, 'D5', 2, 0.78], [4, 10, 'F5', 5, 0.9],
        [5, 2, 'E5', 3, 0.85], [5, 6, 'C5', 2, 0.72], [5, 8, 'A4', 6, 0.8],
        [6, 0, 'G4', 2, 0.7], [6, 3, 'A4', 2, 0.74], [6, 6, 'C5', 2, 0.8], [6, 8, 'D5', 6, 0.9],
        [7, 2, 'A4', 4, 0.8], [7, 8, 'F5', 6, 0.82]
      ];

      // 副旋律用的一组低音
      const lowLine = ['F3', 'E3', 'D3', 'C3'];

      // 前奏：电钢琴与一点铃声
      for (let b = 0; b < 4; b++) {
        c.chord('keys', b, 0, prog[b % 4], 15, 0.62, { spread: 0.32 });
      }
      c.note('bell', 2, 10, 'C5', 6, 0.32);
      c.note('bell', 3, 6, 'A4', 8, 0.28);

      // 鼓组 A：只留骨架，沙锤和每两小节的 ghost 全撤掉
      c.pattern('kick', 4, 12, 'x.....x...x.....', { v: 0.86 });
      c.pattern('snare', 4, 12, '....x.......x...', { v: 0.62 });
      c.pattern('hat', 4, 12, 'x...x...x...x...', { v: 0.4 });

      // 鼓组 B：稍微给一点密度，但不回到原来的满格
      c.pattern('kick', 16, 8, 'x.....x...x..x..', { v: 0.88 });
      c.pattern('snare', 16, 8, '....x.......x...', { v: 0.64 });
      c.pattern('hat', 16, 8, 'x.x.x.x.x.x.x.x.', { v: 0.36 });

      // 鼓组 C，回到 A 的律动
      c.pattern('kick', 24, 12, 'x.....x...x.....', { v: 0.86 });
      c.pattern('snare', 24, 12, '....x.......x...', { v: 0.62 });
      c.pattern('hat', 24, 12, 'x...x...x...x...', { v: 0.36 });
      c.hit('kick', 35, 14, 0.46);
      c.hit('snare', 35, 14, 0.26);

      // 尾声
      c.pattern('kick', 44, 2, 'x.....x...x.....', { v: 0.6 });
      c.pattern('snare', 44, 2, '....x.......x...', { v: 0.4 });
      c.pattern('hat', 44, 2, 'x...x...x...x...', { v: 0.26 });
      c.hit('kick', 46, 0, 0.48);

      // 和声：主段
      for (let b = 4; b < 44; b++) {
        c.chord('keys', b, 0, prog[b % 4], 8, 0.55, { spread: 0.28 });
        if (b % 2 === 1) c.chord('keys', b, 10, prog[b % 4].slice(0, 4), 5, 0.4, { spread: 0.24 });
      }

      // 和声：B 段加一层软垫，再垫一丝人声，厚度上来但不抢旋律
      for (let b = 16; b < 36; b++) {
        c.chord('pad', b, 0, prog[b % 4].slice(0, 4), 16, 0.3, { spread: 0.8 });
        if (b >= 20) c.chord('choir', b, 0, prog[b % 4].slice(0, 3), 16, 0.1, { spread: 0.9 });
      }

      // 尾声最后一个和弦
      c.chord('keys', 46, 0, prog[0], 30, 0.62, { spread: 0.3 });
      c.chord('pad', 46, 0, prog[0].slice(0, 4), 32, 0.34, { spread: 0.7 });
      c.note('bell', 46, 8, 'C5', 12, 0.3);

      // 贝斯
      for (let b = 4; b < 44; b++) {
        const i = b % 4;
        c.note('bass', b, 0, roots[i], 5, 0.8);
        c.note('bass', b, 6, roots[i], 2, 0.58);
        c.note('bass', b, 10, fifths[i], 3, 0.52);
        if (b % 2 === 1) c.note('bass', b, 14, roots[i], 2, 0.45);
      }
      c.note('bass', 46, 0, roots[0], 16, 0.7);

      // 旋律：A → B → C（新写） → A 的变体，四段不重样
      c.melody('lead', 12, phraseA);
      c.melody('lead', 20, phraseB);
      c.melody('lead', 28, phraseC);
      c.melody('lead', 36, phraseA2);

      // 副旋律：低音区一层 keys，在主旋律的缝里应答
      for (let b = 12; b < 20; b++) {
        c.note('keys', b, 2, lowLine[b % 4], 6, 0.24, { pan: -0.22 });
      }
      for (let b = 36; b < 44; b++) {
        c.note('keys', b, 2, lowLine[b % 4], 6, 0.24, { pan: -0.22 });
      }

      // 高音应答：只在乐句尾巴点一下，补掉“空”
      c.note('bell', 19, 12, 'C6', 4, 0.26);
      c.note('bell', 27, 12, 'F5', 5, 0.22);
      c.note('bell', 35, 12, 'A5', 4, 0.24);
    }
  });

  /* ---------------------------------------------------------
     02 · 夜航  ——  合成器、霓虹和一条没有终点的高架
     --------------------------------------------------------- */
  define({
    id: 'night',
    title: '夜航',
    en: 'NIGHT VOYAGE',
    artist: '共鸣小组',
    genre: 'SYNTHWAVE',
    desc: '合成器铺成的夜路。适合加班之后戴上耳机，把城市甩在身后。',
    bpm: 100,
    gain: 0.98,
    bars: 56,
    swing: 0,
    tail: 3,
    key: 'A MINOR',
    palette: ['#0b1230', '#2846a8', '#8c6bff'],
    accent: '#86a1ff',
    accent2: '#c0a6ff',
    seed: 23,
    texture: 'air',
    build: function (c) {
      const pads = [
        ['A3', 'C4', 'E4', 'A4'],
        ['F3', 'A3', 'C4', 'F4'],
        ['G3', 'C4', 'E4', 'G4'],
        ['G3', 'B3', 'D4', 'G4']
      ];
      const arps = [
        ['A4', 'C5', 'E5', 'A5'],
        ['F4', 'A4', 'C5', 'F5'],
        ['C5', 'E5', 'G5', 'C6'],
        ['G4', 'B4', 'D5', 'G5']
      ];
      const roots = ['A2', 'F2', 'C3', 'G2'];
      const octaves = ['A3', 'F3', 'C4', 'G3'];
      const arpSteps = [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 3];

      const hook = [
        [0, 0, 'A4', 4, 0.85], [0, 4, 'C5', 4, 0.85], [0, 8, 'E5', 6, 0.9], [0, 14, 'D5', 2, 0.75],
        [1, 0, 'C5', 6, 0.85], [1, 8, 'A4', 6, 0.8],
        [2, 0, 'G4', 4, 0.8], [2, 4, 'A4', 2, 0.75], [2, 6, 'C5', 6, 0.85], [2, 12, 'E5', 4, 0.85],
        [3, 0, 'E5', 8, 0.9], [3, 8, 'D5', 4, 0.8], [3, 12, 'C5', 4, 0.8],
        [4, 0, 'A4', 4, 0.85], [4, 4, 'C5', 4, 0.85], [4, 8, 'E5', 4, 0.85], [4, 12, 'G5', 4, 0.9],
        [5, 0, 'E5', 6, 0.85], [5, 6, 'D5', 2, 0.78], [5, 8, 'C5', 6, 0.85],
        [6, 0, 'D5', 4, 0.82], [6, 4, 'C5', 4, 0.8], [6, 8, 'A4', 8, 0.85],
        [7, 0, 'A4', 12, 0.85]
      ];

      // 副歌的变体：同一动机，但句尾往上翻，避免四遍一模一样
      const hookB = [
        [0, 0, 'E5', 4, 0.85], [0, 6, 'C5', 4, 0.8], [0, 10, 'A4', 4, 0.8],
        [1, 2, 'F5', 4, 0.85], [1, 8, 'C5', 6, 0.8],
        [2, 0, 'G4', 4, 0.78], [2, 6, 'C5', 4, 0.82], [2, 10, 'E5', 4, 0.85],
        [3, 0, 'D5', 4, 0.8], [3, 6, 'G5', 6, 0.88],
        [4, 0, 'E5', 4, 0.85], [4, 6, 'A5', 4, 0.85], [4, 10, 'C6', 4, 0.8],
        [5, 0, 'F5', 6, 0.82], [5, 8, 'C5', 4, 0.78],
        [6, 2, 'E5', 4, 0.8], [6, 8, 'G5', 6, 0.85],
        [7, 0, 'A4', 10, 0.8]
      ];

      // 把一条旋律整体升高八度，用来越叠加亮
      function upOctave(list) {
        return list.map(function (n) {
          const s = String(n[2]);
          const oct = Number(s.slice(-1)) + 1;
          return [n[0], n[1], s.slice(0, -1) + String(oct), n[3], n[4] * 0.42];
        });
      }

      // 铺底 + 琶音
      for (let b = 0; b < 56; b++) {
        c.chord('pad', b, 0, pads[b % 4], 16, 0.34, { spread: 1 });
        if (b >= 2) {
          const quiet = (b >= 24 && b < 28) ? 0.6 : 1;
          for (let s = 0; s < 16; s++) {
            const idx = arpSteps[s];
            const note = arps[b % 4][idx];
            c.note('pluck', b, s, note, 2, (s % 4 === 0 ? 0.55 : 0.38) * quiet, { pan: (s % 2 ? 0.28 : -0.28) });
          }
        }
      }

      // 鼓：前奏轻轻进入
      c.pattern('kick', 4, 4, 'x...x...x...x...', { v: 0.32 });
      c.pattern('hat', 6, 2, 'x...x...x...x...', { v: 0.18 });

      // 主段 A：踩镲从十六分满格降到四分，openhat 每两小节一次
      c.pattern('kick', 8, 16, 'x...x...x...x...', { v: 0.88 });
      c.pattern('snare', 8, 16, '....x.......x...', { v: 0.62 });
      c.pattern('hat', 8, 16, 'x...x...x...x...', { v: 0.2 });
      c.pattern('openhat', 8, 16, '....x.......x...', { v: 0.28 });
      for (let b = 8; b < 24; b++) {
        if (b % 4 === 0) c.hit('clap', b, 12, 0.14);
      }

      // 间奏：抽掉鼓和贝斯，再慢慢推回来（原来那两条军鼓渐强太吵，撤掉）
      c.pattern('kick', 28, 4, 'x...x...x...x...', { v: 0.5 });
      c.pattern('snare', 28, 4, '....x.......x...', { v: 0.36 });
      c.pattern('hat', 28, 4, 'x...x...x...x...', { v: 0.2 });

      // 主段 B：比 A 稍密，但不回到十六分满格
      c.pattern('kick', 32, 16, 'x...x...x...x...', { v: 0.92 });
      c.pattern('snare', 32, 16, '....x.......x...', { v: 0.68 });
      c.pattern('hat', 32, 16, 'x...x...x...x...', { v: 0.22 });
      c.pattern('openhat', 32, 16, '....x.......x...', { v: 0.32 });
      for (let b = 32; b < 48; b++) {
        if (b % 4 === 0) c.hit('clap', b, 12, 0.18);
      }

      // 尾声
      c.pattern('kick', 48, 4, 'x...x...x...x...', { v: 0.76 });
      c.pattern('snare', 48, 4, '....x.......x...', { v: 0.55 });
      c.pattern('hat', 48, 4, 'x...x...x...x...', { v: 0.22 });
      c.hit('kick', 52, 0, 0.46);

      // 贝斯：从八分密度降到四分，节拍还在，但不再糊成一片
      for (let b = 8; b < 48; b++) {
        const i = b % 4;
        for (let s = 0; s < 16; s += 4) {
          const n = s === 12 ? octaves[i] : roots[i];
          const v = s === 0 ? 0.78 : 0.56;
          c.note('bass', b, s, n, 2, v);
        }
        if (b >= 32) c.note('bass', b, 6, octaves[i], 1.5, 0.3);
      }
      c.note('bass', 28, 0, roots[0], 8, 0.6);
      c.note('bass', 29, 0, roots[0], 8, 0.55);
      c.note('bass', 48, 0, roots[0], 16, 0.65);

      // 旋律：hook 走四遍，第二、四遍换成变体；A 段再垫一层弦乐，把厚度撑起来
      c.melody('lead', 8, hook);
      c.melody('lead', 16, hookB);
      c.melody('lead', 32, hook);
      c.melody('lead', 40, hookB);

      // 第二遍 hook 上叠一层高八度的超级锯齿，给一点电子的亮
      c.melody('supersaw', 32, upOctave(hook));

      // 弦乐垫底：每四小节换一次和弦，只在低音区铺
      for (let b = 8; b < 52; b += 4) {
        const ci = Math.floor(b / 4) % 4;
        c.chord('strings', b, 0, pads[ci].slice(0, 3), 16, 0.2, { spread: 0.9 });
      }

      c.melody('bell', 16, [
        [0, 10, 'E5', 8, 0.26],
        [2, 6, 'A5', 8, 0.22],
        [4, 10, 'G5', 8, 0.22],
        [6, 6, 'D5', 8, 0.2]
      ]);
      c.melody('bell', 24, [
        [0, 4, 'A4', 8, 0.24],
        [2, 8, 'C5', 8, 0.22]
      ]);
      c.note('lead', 48, 0, 'A4', 14, 0.55);
      c.note('lead', 52, 0, 'A4', 12, 0.42);

      // 过渡
      c.hit('riser', 6, 0, 0.5, { d: c.bar * 2 });
      c.hit('riser', 30, 0, 0.6, { d: c.bar * 2 });
      c.hit('riser', 46, 0, 0.5, { d: c.bar * 2 });

      // 终止和弦
      c.chord('pad', 54, 0, ['A2', 'A3', 'C4', 'E4', 'A4'], 32, 0.42, { spread: 0.8 });
      c.note('bell', 54, 0, 'A5', 12, 0.28);
    }
  });

  /* ---------------------------------------------------------
     03 · 数据流  ——  极简 house，把注意力拧成一根线
     --------------------------------------------------------- */
  define({
    id: 'data',
    title: '数据流',
    en: 'DATA STREAM',
    artist: '共鸣小组',
    genre: 'MINIMAL HOUSE',
    desc: '给需要连续专注的下午。稳定的四拍、细碎的琶音，像一条不断向前的水流。',
    bpm: 124,
    gain: 1.15,
    bars: 72,
    swing: 0,
    tail: 2.5,
    key: 'D MINOR',
    palette: ['#041f1b', '#0c6b57', '#74f0c3'],
    accent: '#6fe8c0',
    accent2: '#b8ffe8',
    seed: 37,
    texture: 'air',
    build: function (c) {
      const dm9 = ['D3', 'F3', 'A3', 'C4', 'E4'];
      const bbmaj7 = ['Bb2', 'D3', 'F3', 'A3'];
      const gm9 = ['G2', 'Bb2', 'D3', 'F3', 'A3'];
      const a7 = ['A2', 'C#3', 'E3', 'G3'];
      /* 四小节一个循环：Dm → Bb → Gm → A7，转两次 */
      const prog = [dm9, bbmaj7, gm9, a7, dm9, bbmaj7, gm9, a7];
      const roots = ['D2', 'Bb1', 'G1', 'A1', 'D2', 'Bb1', 'G1', 'A1'];
      const lows = ['D3', 'Bb2', 'G2', 'A2', 'D3', 'Bb2', 'G2', 'A2'];

      /* 段落图
         0–7   引子：没有鼓，持续音 + 一点信号
         8–15  建立：四拍 + 反拍踩镲
         16–23 主题：全曲第一次把旋律亮出来
         24–31 变奏：鼓退半步，弦乐与提琴接手
         32–39 B 段：摇滚闷音 riff + 电音摇摆贝斯
         40–43 断拍：鼓全撤，古典层
         44–47 重建：四拍回来
         48–63 高潮：主律动 + 铜管
         64–67 尾声：鼓收掉
       */

      // ① 建立 8–15
      c.pattern('kick', 8, 8, 'x...x...x...x...', { v: 0.88 });
      c.pattern('hat', 8, 8, '..x...x...x...x.', { v: 0.26 });
      c.hit('crash', 8, 0, 0.28, { d: 0.8 });

      // ② 主题 16–23
      c.pattern('kick', 16, 8, 'x...x...x...x...', { v: 0.94 });
      c.pattern('hat', 16, 8, '..x...x...x...x.', { v: 0.3 });
      c.pattern('clap', 16, 8, '....x.......x...', { v: 0.5 });
      c.pattern('openhat', 16, 8, '......x.......x.', { v: 0.28 });
      c.hit('crash', 16, 0, 0.3, { d: 0.9 });

      // ③ 变奏 24–31
      c.pattern('kick', 24, 8, 'x...x...x...x...', { v: 0.9 });
      c.pattern('hat', 24, 8, '..x...x...x...x.', { v: 0.24 });
      c.hit('crash', 24, 0, 0.26, { d: 0.7 });

      // ④ B 段 32–39
      c.pattern('kick', 32, 8, 'x...x...x...x...', { v: 0.94 });
      c.pattern('hat', 32, 8, '..x...x...x...x.', { v: 0.28 });
      c.pattern('clap', 32, 8, '....x.......x...', { v: 0.55 });
      c.hit('crash', 32, 0, 0.32, { d: 0.9 });

      // ⑤ 重建 44–47：只用四拍踩镲
      c.pattern('kick', 44, 4, 'x...x...x...x...', { v: 0.84 });
      c.pattern('hat', 44, 4, 'x...x...x...x...', { v: 0.16 });

      // ⑥ 主律动 48–63
      c.pattern('kick', 48, 8, 'x...x...x...x...', { v: 0.95 });
      c.pattern('hat', 48, 8, '..x...x...x...x.', { v: 0.3 });
      c.pattern('clap', 48, 8, '....x.......x...', { v: 0.6 });
      c.pattern('openhat', 48, 8, '......x.......x.', { v: 0.32 });
      c.hit('crash', 48, 0, 0.34, { d: 0.9 });
      c.pattern('kick', 56, 8, 'x...x...x...x...', { v: 0.95 });
      c.pattern('hat', 56, 8, '..x...x...x...x.', { v: 0.32 });
      c.pattern('clap', 56, 8, '....x.......x...', { v: 0.6 });
      c.pattern('openhat', 56, 8, '......x.......x.', { v: 0.34 });
      c.hit('crash', 56, 0, 0.36, { d: 0.9 });

      // ⑦ 尾声 64–67
      c.pattern('kick', 64, 4, 'x...x...x...x...', { v: 0.7 });
      c.pattern('hat', 64, 4, '..x...x...x...x.', { v: 0.2 });
      c.hit('crash', 64, 0, 0.24, { d: 0.7 });

      // 通通鼓只放在段落的最后一拍上
      [15, 31, 39, 47, 63].forEach(function (b) {
        c.hit('tom', b, 12, 0.26, { f: 43 });
        c.hit('tom', b, 14, 0.3, { f: 40 });
      });

      // 贝斯：每小节四个音，全落在反拍，低频只保留一个来源
      for (let b = 8; b < 64; b++) {
        if (b >= 32 && b < 40) continue;   // 这段交给失真贝斯和摇摆贝斯
        if (b >= 40 && b < 48) continue;   // 断拍由大提琴托底
        const i = b % 8;
        c.note('bass', b, 2, roots[i], 2, 0.5, { tone: 'acid' });
        c.note('bass', b, 6, roots[i], 1.5, 0.42, { tone: 'acid' });
        c.note('bass', b, 10, lows[i], 1.5, 0.4, { tone: 'acid' });
        c.note('bass', b, 14, roots[i], 1.5, 0.46, { tone: 'acid' });
      }

      // 断拍：大提琴把低频接住
      c.note('cello', 40, 0, 'D2', 32, 0.42);
      c.note('cello', 42, 8, 'G1', 24, 0.34);
      c.note('cello', 46, 0, 'A1', 30, 0.36);

      // 摇滚段：失真贝斯 32–35、48–51
      for (let b = 32; b < 36; b++) {
        const i = b % 8;
        c.note('distbass', b, 0, roots[i], 3, 0.46);
        c.note('distbass', b, 8, roots[i], 3, 0.4);
      }
      for (let b = 48; b < 52; b++) {
        const i = b % 8;
        c.note('distbass', b, 0, roots[i], 3, 0.45);
        c.note('distbass', b, 8, roots[i], 3, 0.4);
      }

      // 电音段：摇摆贝斯 36–39
      for (let b = 36; b < 40; b++) {
        const i = b % 8;
        c.note('wobble', b, 2, roots[i], 4, 0.5, { rate: 5.5 });
        c.note('wobble', b, 10, lows[i], 4, 0.42, { rate: 7 });
      }

      c.note('bass', 70, 0, roots[0], 20, 0.46, { tone: 'acid' });

      // 竖琴对位：16–31 每小节两下，落在和弦的三音与五音
      for (let b = 16; b < 32; b++) {
        const ch = prog[b % 8];
        c.note('harp', b, 6, ch[2], 3, 0.16, { pan: -0.3 });
        c.note('harp', b, 14, ch[3] || ch[2], 3, 0.14, { pan: 0.3 });
      }

      // 失真吉他：32–39 的闷音 riff，摇滚那一层
      for (let b = 32; b < 40; b++) {
        const g = lows[b % 8];
        [0, 3, 6, 10, 13].forEach(function (s) {
          c.note('gtr', b, s, g, 1, 0.5, { tone: 'mute' });
        });
      }

      // 和声底色：门限铺底负责律动，pad 只做缝合一薄层
      for (let b = 8; b < 32; b++) c.chord('gate', b, 0, prog[b % 8].slice(0, 3), 16, 0.28, { spread: 0.4 });
      for (let b = 40; b < 48; b++) c.chord('gate', b, 0, prog[b % 8].slice(0, 3), 16, 0.2, { spread: 0.4 });
      for (let b = 56; b < 64; b++) c.chord('gate', b, 0, prog[b % 8].slice(0, 3), 16, 0.26, { spread: 0.4 });
      for (let b = 2; b < 64; b++) c.chord('pad', b, 0, prog[b % 8], 16, 0.15, { spread: 0.9 });

      // 弦乐：24–31 的古典变奏段与断拍
      for (let b = 24; b < 32; b += 2) c.chord('strings', b, 0, prog[b % 8].slice(0, 3), 32, 0.22, { spread: 0.7 });
      for (let b = 40; b < 48; b += 2) c.chord('strings', b, 0, prog[b % 8].slice(0, 3), 32, 0.24, { spread: 0.7 });

      // 合唱：只在断拍的八小节
      for (let b = 40; b < 48; b++) c.chord('choir', b, 0, prog[b % 8].slice(0, 3), 16, 0.2);

      // 管风琴：引子的持续层
      for (let b = 0; b < 8; b += 2) c.chord('organ', b, 0, prog[b % 8].slice(0, 3), 32, 0.55);
      for (let b = 64; b < 70; b += 2) c.chord('organ', b, 0, prog[b % 8].slice(0, 3), 32, 0.2);

      // 引子的弦乐与合唱：没有鼓，靠这几层把开场撑住
      for (let b = 4; b < 8; b += 2) c.chord('strings', b, 0, prog[b % 8].slice(0, 3), 32, 0.45, { spread: 0.7 });
      for (let b = 6; b < 8; b++) c.chord('choir', b, 0, prog[b % 8].slice(0, 3), 16, 0.3);
      c.note('cello', 0, 0, 'D2', 32, 0.35);

      // 铜管：48–63 每四小节一次重音
      for (let b = 48; b < 64; b += 4) c.chord('brass', b, 0, prog[b % 8].slice(0, 2), 4, 0.24, { spread: 0.3 });

      // 定音鼓：断拍两下，尾声一下
      c.hit('timpani', 40, 0, 0.5, { f: 38, d: 1.4 });
      c.hit('timpani', 44, 0, 0.34, { f: 38, d: 1.2 });
      c.hit('timpani', 64, 0, 0.36, { f: 38, d: 1.2 });

      // FM 与芯片音：只当点缀，不当声部
      [10, 14].forEach(function (b) { c.note('fm', b, 10, 'A5', 4, 0.3, { ratio: 3 }); });
      [33, 35, 37, 39].forEach(function (b) { c.note('chip', b, 5, 'D6', 2, 0.22); });

      // 主题（8 小节）：Dm → Bb → Gm → A7，第四次回到 D
      const theme = [
        [0, 0, 'D5', 6, 0.85], [0, 8, 'F5', 4, 0.8], [0, 12, 'A5', 4, 0.8],
        [1, 0, 'F5', 6, 0.8], [1, 8, 'D5', 4, 0.76], [1, 12, 'Bb4', 4, 0.74],
        [2, 2, 'G5', 4, 0.78], [2, 8, 'D5', 4, 0.74], [2, 12, 'Bb4', 4, 0.72],
        [3, 0, 'C#5', 6, 0.8], [3, 8, 'E5', 4, 0.78], [3, 12, 'A4', 4, 0.72],
        [4, 0, 'D5', 6, 0.85], [4, 8, 'A5', 4, 0.8], [4, 12, 'D6', 4, 0.8],
        [5, 2, 'C6', 4, 0.78], [5, 8, 'F5', 4, 0.75], [5, 12, 'D5', 4, 0.72],
        [6, 0, 'Bb4', 4, 0.72], [6, 6, 'D5', 4, 0.75], [6, 12, 'G5', 4, 0.78],
        [7, 2, 'E5', 4, 0.74], [7, 8, 'C#5', 10, 0.78]
      ];
      // 弱化版（长笛）：只用来铺，不抢主题
      const themeSoft = theme.map(function (n) { return [n[0], n[1], n[2], n[3], n[4] * 0.6]; });

      // 变奏（小提琴）：后半句往高音区翻
      const themeVar = [
        [0, 0, 'D5', 6, 0.7], [0, 8, 'A5', 4, 0.66],
        [1, 0, 'F5', 6, 0.66], [1, 8, 'Bb4', 4, 0.6],
        [2, 2, 'D6', 4, 0.68], [2, 8, 'G5', 4, 0.62],
        [3, 0, 'C#5', 6, 0.66], [3, 8, 'A4', 4, 0.6],
        [4, 0, 'D5', 4, 0.68], [4, 6, 'F5', 4, 0.64], [4, 10, 'A5', 4, 0.66],
        [5, 0, 'C6', 4, 0.66], [5, 8, 'F5', 4, 0.62],
        [6, 2, 'G5', 4, 0.64], [6, 8, 'D5', 4, 0.6],
        [7, 0, 'C#5', 8, 0.66]
      ];

      c.melody('flute', 8, themeSoft);            // 8–15  建立段，先露一点
      c.melody('supersaw', 16, theme);            // 16–23 主题完整出现
      c.melody('violin', 24, themeVar);           // 24–31 古典变奏
      c.melody('flute', 40, themeSoft);           // 40–47 断拍，回到笛子
      c.melody('supersaw', 52, theme.filter(function (n) { return n[0] >= 4; }));  // 52–55 后半句预告
      c.melody('supersaw', 56, theme);            // 56–63 高潮再现

      // 高频信号点
      c.note('bell', 0, 0, 'D5', 8, 0.2, { pan: 0.2 });
      c.note('bell', 6, 6, 'A5', 8, 0.18, { pan: -0.2 });
      c.note('bell', 30, 10, 'F6', 6, 0.2);
      c.note('bell', 66, 10, 'A5', 6, 0.2);

      c.hit('riser', 14, 0, 0.45, { d: c.bar * 2 });
      c.hit('riser', 46, 0, 0.55, { d: c.bar * 2 });
      c.hit('riser', 54, 0, 0.4, { d: c.bar * 2 });

      // 终止
      c.chord('pad', 70, 0, dm9, 32, 0.36, { spread: 0.8 });
      c.chord('strings', 68, 0, dm9.slice(0, 3), 24, 0.2, { spread: 0.7 });
      c.chord('choir', 68, 0, dm9.slice(0, 3), 24, 0.18);
      c.note('cello', 68, 0, 'D2', 32, 0.3);
      c.note('bell', 70, 0, 'D5', 10, 0.22);
    }
  });

  /* ---------------------------------------------------------
     04 · 星期五下午  ——  一点点 disco，提前进入周末
     --------------------------------------------------------- */
  define({
    id: 'friday',
    title: '星期五下午',
    en: 'FRIDAY AFTERNOON',
    artist: '共鸣小组',
    genre: 'DISCO POP',
    desc: '键盘声、日光和越来越近的周末。适合把耳机音量调大一点，再摸一会儿鱼。',
    bpm: 112,
    gain: 0.85,
    bars: 64,
    swing: 0.06,
    tail: 2.5,
    key: 'C MAJOR',
    palette: ['#3a1220', '#c23a54', '#ffb15c'],
    accent: '#ff927a',
    accent2: '#ffd08a',
    seed: 55,
    texture: 'vinyl',
    build: function (c) {
      const chords = [
        ['E3', 'G3', 'B3', 'D4'],
        ['E3', 'G3', 'A3', 'C4'],
        ['F3', 'A3', 'C4', 'E4'],
        ['F3', 'G3', 'B3', 'D4']
      ];
      const pads = [
        ['C3', 'E3', 'G3', 'B3', 'D4'],
        ['A2', 'C3', 'E3', 'G3'],
        ['F2', 'A2', 'C3', 'E3', 'G3'],
        ['G2', 'B2', 'D3', 'F3']
      ];
      const roots = ['C2', 'A1', 'F2', 'G2'];
      const fifths = ['G2', 'E2', 'C3', 'D3'];
      const octaves = ['C3', 'A2', 'F3', 'G3'];

      const hook = [
        [0, 0, 'G4', 2, 0.8], [0, 2, 'A4', 2, 0.8], [0, 4, 'C5', 4, 0.9], [0, 8, 'D5', 4, 0.85], [0, 12, 'E5', 4, 0.9],
        [1, 0, 'D5', 6, 0.85], [1, 6, 'C5', 2, 0.78], [1, 8, 'A4', 8, 0.8],
        [2, 0, 'C5', 3, 0.85], [2, 4, 'D5', 3, 0.85], [2, 8, 'E5', 4, 0.9], [2, 12, 'G5', 4, 0.95],
        [3, 0, 'E5', 8, 0.9], [3, 10, 'D5', 2, 0.8], [3, 12, 'C5', 4, 0.82],
        [4, 0, 'A4', 2, 0.8], [4, 2, 'C5', 2, 0.82], [4, 4, 'D5', 4, 0.88], [4, 8, 'E5', 4, 0.9], [4, 12, 'G5', 2, 0.82],
        [5, 0, 'A5', 6, 0.95], [5, 6, 'G5', 2, 0.82], [5, 8, 'E5', 6, 0.88],
        [6, 0, 'D5', 4, 0.85], [6, 4, 'E5', 4, 0.88], [6, 8, 'C5', 8, 0.85],
        [7, 0, 'G4', 4, 0.78], [7, 4, 'A4', 2, 0.78], [7, 6, 'C5', 10, 0.82]
      ];

      // 鼓：四拍底鼓 + 松弛的十六分
      c.pattern('kick', 4, 52, 'x...x...x...x...', { v: 0.92 });
      c.pattern('snare', 4, 52, '....x.......x...', { v: 0.68 });
      c.pattern('clap', 4, 52, '....x.......x...', { v: 0.22 });
      c.pattern('hat', 4, 52, 'xxxxxxxxxxxxxxxx', { v: 0.15 });
      c.pattern('openhat', 4, 52, '..x...x...x...x.', { v: 0.3 });
      for (let b = 4; b < 60; b++) {
        if (b % 2 === 0) c.hit('rim', b, 15, 0.16);
        if (b % 8 === 7) c.hit('shaker', b, 8, 0.22);
      }
      c.pattern('kick', 60, 1, 'x...............', { v: 0.7 });
      c.pattern('shaker', 0, 4, 'x.x.x.x.x.x.x.x.', { v: 0.12 });

      // 贝斯
      for (let b = 2; b < 60; b++) {
        const i = b % 4;
        const notes = [
          [0, roots[i], 4, 0.9],
          [3, roots[i], 1, 0.62],
          [6, octaves[i], 2, 0.72],
          [8, fifths[i], 2, 0.8],
          [11, roots[i], 2, 0.6],
          [14, octaves[i], 2, 0.74]
        ];
        notes.forEach(function (n) {
          c.note('bass', b, n[0], n[1], n[2], n[3]);
        });
        if (b % 4 === 3) c.note('bass', b, 15, fifths[i], 1, 0.4);
      }
      c.note('bass', 60, 0, roots[0], 20, 0.65);

      // 电钢琴切分
      for (let b = 0; b < 60; b++) {
        const i = b % 4;
        c.chord('keys', b, 0, chords[i], 4, 0.46, { spread: 0.2 });
        c.chord('keys', b, 6, chords[i], 2, 0.35, { spread: 0.2 });
        c.chord('keys', b, 10, chords[i], 3, 0.4, { spread: 0.2 });
        if (b % 2 === 1) c.chord('keys', b, 14, chords[i], 2, 0.3, { spread: 0.2 });
      }
      c.chord('keys', 60, 0, ['E3', 'G3', 'B3', 'D4', 'G4'], 30, 0.55, { spread: 0.24 });

      // 副歌弦乐
      for (let b = 32; b < 40; b++) c.chord('pad', b, 0, pads[b % 4], 16, 0.3, { spread: 0.9 });
      for (let b = 48; b < 56; b++) c.chord('pad', b, 0, pads[b % 4], 16, 0.24, { spread: 0.9 });

      // 旋律
      c.melody('lead', 16, hook);
      c.melody('lead', 32, hook);
      c.melody('lead', 40, hook);
      c.melody('bell', 24, [
        [0, 6, 'C6', 6, 0.26],
        [2, 10, 'A5', 6, 0.22],
        [4, 6, 'G5', 6, 0.24],
        [6, 10, 'E5', 6, 0.22]
      ]);
      c.melody('bell', 48, [
        [0, 6, 'G5', 6, 0.24],
        [2, 2, 'A5', 6, 0.22],
        [4, 10, 'C6', 6, 0.24],
        [6, 6, 'E5', 6, 0.2]
      ]);

      // 副歌的一点铜管味
      for (let b = 32; b < 40; b += 2) {
        c.chord('stab', b, 12, chords[b % 4], 2, 0.18);
      }

      // 终止
      c.chord('pad', 60, 0, ['C2', 'C3', 'E3', 'G3', 'B3', 'D4'], 30, 0.38, { spread: 0.8 });
      c.note('bell', 60, 8, 'C6', 10, 0.3);
      c.hit('kick', 60, 0, 0.6);
      c.hit('clap', 60, 0, 0.3);
    }
  });

  /* ---------------------------------------------------------
     05 · 归途  ——  一天结束时的钢琴与晚风
     --------------------------------------------------------- */
  define({
    id: 'home',
    title: '归途',
    en: 'WAY HOME',
    artist: '共鸣小组',
    genre: 'AMBIENT',
    desc: '下班路上的一首慢歌。钢琴、空气声和一点点晚霞，把一天慢慢收好。',
    bpm: 68,
    gain: 1.5,
    bars: 40,
    swing: 0,
    tail: 4,
    key: 'C MAJOR',
    palette: ['#1a1830', '#5b4b86', '#e6c3aa'],
    accent: '#cbb8ff',
    accent2: '#f4cbb4',
    seed: 71,
    texture: 'air',
    build: function (c) {
      const chords = [
        ['C3', 'E3', 'G3', 'B3', 'D4'],
        ['B2', 'D3', 'G3', 'B3'],
        ['A2', 'C3', 'E3', 'G3'],
        ['F2', 'A2', 'C3', 'E3', 'G3']
      ];
      const arps = [
        ['C3', 'G3', 'E3', 'B3', 'D4', 'B3', 'G3', 'E3'],
        ['B2', 'G3', 'D3', 'B3', 'G3', 'D3', 'B3', 'G3'],
        ['A2', 'E3', 'C3', 'G3', 'E3', 'C3', 'G3', 'E3'],
        ['F2', 'C3', 'A3', 'E3', 'G3', 'E3', 'A3', 'C3']
      ];
      const roots = ['C2', 'G1', 'A1', 'F2'];
      const melody = [
        [0, 4, 'E5', 4, 0.72], [0, 8, 'G5', 4, 0.76], [0, 12, 'A5', 4, 0.76],
        [1, 0, 'G5', 6, 0.72], [1, 6, 'E5', 2, 0.65], [1, 8, 'D5', 8, 0.7],
        [2, 0, 'C5', 4, 0.72], [2, 4, 'D5', 4, 0.7], [2, 8, 'E5', 6, 0.75],
        [3, 0, 'G5', 10, 0.72],
        [4, 0, 'A5', 4, 0.76], [4, 4, 'G5', 4, 0.72], [4, 8, 'E5', 4, 0.7], [4, 12, 'D5', 4, 0.68],
        [5, 0, 'C5', 6, 0.72], [5, 6, 'D5', 2, 0.68], [5, 8, 'E5', 6, 0.74],
        [6, 0, 'G5', 4, 0.72], [6, 4, 'E5', 4, 0.7], [6, 8, 'D5', 8, 0.68],
        [7, 0, 'C5', 12, 0.7]
      ];

      // 钢琴分解和弦
      for (let b = 0; b < 40; b++) {
        const i = b % 4;
        const pattern = arps[i];
        for (let s = 0; s < 8; s++) {
          const accent = s % 4 === 0 ? 0.55 : (s % 2 === 0 ? 0.44 : 0.38);
          c.note('piano', b, s * 2, pattern[s], 4, accent, {
            pan: ((s % 3) - 1) * 0.16
          });
        }
      }

      // 低音与铺底
      for (let b = 4; b < 38; b++) {
        c.note('sub', b, 0, roots[b % 4], 16, 0.55);
        if (b >= 6) c.chord('pad', b, 0, chords[b % 4], 16, 0.26, { spread: 0.7 });
      }
      c.note('sub', 38, 0, roots[0], 24, 0.45);
      c.chord('pad', 38, 0, chords[0], 32, 0.3, { spread: 0.7 });

      // 主旋律
      c.melody('piano', 4, melody, { pan: -0.08 });
      c.melody('piano', 20, melody, { pan: 0.06 });

      // 第二遍用钟琴加一点光
      c.melody('piano', 28, melody, { pan: -0.04 });
      c.melody('bell', 28, [
        [0, 8, 'E6', 8, 0.16],
        [2, 4, 'C6', 8, 0.14],
        [4, 8, 'A5', 8, 0.14],
        [6, 4, 'G5', 8, 0.13]
      ]);

      // 间奏与尾奏的呼应
      c.melody('bell', 16, [
        [0, 4, 'G5', 8, 0.22],
        [1, 8, 'E5', 8, 0.2],
        [2, 2, 'A5', 8, 0.22],
        [3, 8, 'D5', 8, 0.18]
      ]);
      c.note('bell', 36, 8, 'C6', 10, 0.22);
      c.note('bell', 38, 0, 'C6', 12, 0.24);
      c.note('bell', 38, 8, 'G5', 12, 0.18);
    }
  });

  /* ---------------------------------------------------------
     06 · 时序信号  ——  一分钟倒计时开场
     60 BPM：一拍正好一秒，钟点与倒计时读数严格对齐
     --------------------------------------------------------- */
  define({
    id: 'countdown',
    title: '时序信号',
    en: 'TIME SIGNAL',
    artist: '共鸣小组',
    genre: 'CLASSICAL / ELECTRO',
    desc: '照 BBC 新闻开场倒计时的路子写的片头：一秒一记钟声当秒针，低音一直走，弦乐四次往上压，归零一记重击。',
    bpm: 60,
    gain: 1.2,
    bars: 16,
    swing: 0,
    tail: 4,
    key: 'A MINOR',
    palette: ['#06070c', '#1b2436', '#a8c2ea'],
    accent: '#a8c2ea',
    accent2: '#eaf1ff',
    seed: 11,
    texture: 'air',
    build: function (c) {
      /* 只有三层，不再往上堆：
         ① 秒针 —— bell 每秒一记，全曲都在，是"时间在走"的唯一来源
         ② 低音 —— sub 一条压到底，bass 每两拍走一步；失真吉他只在后半段顶一三拍
         ③ 弦乐 —— 整首只换四次，每次抬音区、抬音量，就是那点"慢慢压上来"
         最后四记定音鼓 + 一记撞，切断。 */

      const P = 'A5';   // 880Hz，A 小调的属音

      // ① 秒针：一秒一记，每四拍一记重音
      for (let i = 0; i < 64; i++) {
        if (i >= 56 && i <= 60) continue;
        c.note('bell', Math.floor(i / 4), (i % 4) * 4, P, 2, i % 4 === 0 ? 0.5 : 0.32);
      }
      // 0:56-0:59 上行四记，推到归零
      for (let k = 0; k < 4; k++) {
        c.note('bell', 14, k * 4, ['E5', 'F5', 'G#5', 'A5'][k], 2, 0.44 + k * 0.12);
      }

      // ② 低音：一条底，加一条走步
      c.note('sub', 0, 0, 'A1', 256, 0.1);
      for (let i = 0; i < 32; i++) {
        c.note('bass', Math.floor(i / 2), (i % 2) * 8, 'A1', 8, 0.12 + Math.floor(i / 8) * 0.06);
      }
      // 摇滚那点劲：后半段失真吉他一三拍顶
      for (let b = 10; b < 15; b++) {
        c.note('gtr', b, 0, 'A2', 4, 1.8, { tone: 'mute' });
        c.note('gtr', b, 8, 'A2', 4, 1.8, { tone: 'mute' });
      }

      // ③ 弦乐：整首四次，一次比一次高、一次比一次响
      c.chord('strings', 0, 0, ['A2', 'C3', 'E3'], 64, 0.12, { spread: 0.8 });
      c.chord('strings', 4, 0, ['A2', 'C3', 'E3', 'B3'], 64, 0.22, { spread: 0.8 });
      c.chord('strings', 8, 0, ['A3', 'C4', 'E4', 'B4'], 64, 0.34, { spread: 0.8 });
      c.chord('strings', 12, 0, ['A3', 'C4', 'E4', 'B4'], 64, 0.62, { spread: 0.8 });

      // 大提琴一条慢线：A2 → C3 → E3 → A3，整首不停地往上挪
      c.note('cello', 0, 0, 'A2', 64, 0.24);
      c.note('cello', 4, 0, 'C3', 64, 0.26);
      c.note('cello', 8, 0, 'E3', 64, 0.3);
      c.note('cello', 12, 0, 'A3', 64, 0.34);

      // 鼓：后半段才进来，一、三拍
      for (let b = 8; b < 16; b++) {
        c.pattern('kick', b, 1, 'x.......x.......', { v: b >= 12 ? 0.2 : 0.14 });
      }

      // 收尾：四下定音鼓往上顶，最后一记撞
      c.hit('timpani', 14, 8, 0.18, { f: 57, d: 0.5 });
      c.hit('timpani', 14, 11, 0.26, { f: 57, d: 0.5 });
      c.hit('timpani', 14, 14, 0.36, { f: 57, d: 0.6 });
      c.hit('timpani', 15, 0, 0.9, { f: 57, d: 1.4 });
      c.hit('crash', 15, 0, 0.5, { d: 1.6 });
      c.note('bass', 15, 0, 'A1', 12, 0.4);
    }
  });

  window.TEAM_MUSIC = {
    songs: songs.map(function (def) {
      const c = new Composer(def.bpm, def.bars, def.swing);
      def.build(c);
      c.events.sort(function (a, b) { return a.t - b.t; });
      let end = 0;
      c.events.forEach(function (e) {
        const stop = e.t + (e.d || 0.4);
        if (stop > end) end = stop;
      });
      const out = Object.assign({}, def, {
        events: c.events,
        duration: end + (def.tail || 2)
      });
      delete out.build;
      return out;
    }),
    Composer: Composer
  };
})();
