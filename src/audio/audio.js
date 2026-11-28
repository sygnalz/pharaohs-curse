// Fully synthesised Web Audio: sound effects, positional panning, generative music.
//
// Graph:  voices ─┬─> sfxBus ──┐
//                 └─> reverbSend ─> convolver (generated IR) ─> reverbReturn ─┐
//         music tracks ─> musicBus ┴───────────────────────────────────────────┴─> master ─> compressor ─> limiter ─> out
//
// Nothing is created until unlock() (browsers refuse to start audio without a
// user gesture), and every public method is a silent no-op before that.

const CAMERA_YAW = Math.PI / 4;
const RIGHT_X = Math.cos(CAMERA_YAW), RIGHT_Z = -Math.sin(CAMERA_YAW);   // screen-right in world space
const MAX_VOICES = 24;
const HEAR_RANGE = 34;            // world units beyond which positional sounds are skipped
const REF_DIST = 7;

const HIJAZ = [0, 1, 4, 5, 7, 8, 10];      // Hijaz (Phrygian dominant) degrees
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createAudio() {
  let ctx = null;
  let master, sfxBus, musicBus, reverbSend, compressor;
  let noiseBuf = null, brownBuf = null;
  let muted = false;
  let listenerX = 0, listenerZ = 0;
  const voices = [];
  const lastPlayed = new Map();       // name -> time, to tame machine-gun repeats
  let music = { mode: 'none', floor: 0, track: null };
  let wantMusic = { mode: 'none', floor: 0 };
  let schedulerId = 0;

  // ================= setup =================
  function unlock() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC({ latencyHint: 'interactive' });
        buildGraph();
        schedulerId = setInterval(schedule, 25);
        // Start whatever music was requested before the unlock.
        const m = wantMusic;
        wantMusic = { mode: 'none', floor: 0 };
        setMusic(m.mode, m.floor);
      }
      if (ctx.state !== 'running') ctx.resume();
    } catch (err) {
      console.warn('audio unlock failed', err);
    }
  }

  function buildGraph() {
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 10;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    master.connect(compressor).connect(limiter).connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.9;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.42;
    musicBus.connect(master);

    // Reverb from a generated impulse response: decaying stereo noise, darker as it fades,
    // with a few discrete early reflections - reads as a big stone hall.
    const conv = ctx.createConvolver();
    conv.buffer = makeImpulse(3.2, 2.6);
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 1;
    const pre = ctx.createBiquadFilter();       // keep the reverb from muddying the low end
    pre.type = 'highpass';
    pre.frequency.value = 220;
    const ret = ctx.createGain();
    ret.gain.value = 0.55;
    reverbSend.connect(pre).connect(conv).connect(ret).connect(master);

    // Reusable noise buffers (2 s, looped from random offsets so repeats don't sound identical).
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const w = noiseBuf.getChannelData(0), b = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.5;
    }
  }

  function makeImpulse(seconds, decay) {
    const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // one-pole lowpass whose coefficient falls over time -> the tail darkens
        const k = 0.9 - 0.75 * t;
        lp = lp + k * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - t, decay);
      }
      for (const ms of [13, 23, 37, 52, 71]) {
        const i = Math.floor((ms + ch * 3) * rate / 1000);
        if (i < len) d[i] += (Math.random() < 0.5 ? -1 : 1) * 0.5 * (1 - ms / 90);
      }
    }
    return buf;
  }

  // ================= synthesis helpers =================
  // Each helper schedules nodes at time t into `dest` and stops them itself.

  /** Attack/decay envelope on an AudioParam (exponential tail). */
  function env(param, t, a, peak, d, hold = 0) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + a);
    if (hold) param.setValueAtTime(peak, t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + d);
  }

  function gainNode(dest, value = 1) {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  function filter(type, freq, q = 0.7, dest) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (dest) f.connect(dest);
    return f;
  }

  function noiseSource(t, dur, brown = false) {
    const src = ctx.createBufferSource();
    src.buffer = brown ? brownBuf : noiseBuf;
    src.loop = true;
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
    return src;
  }

  /** Filtered noise burst. freq/freqEnd sweep the filter; good for whooshes, hits, hiss. */
  function noiseBurst(dest, t, { type = 'bandpass', freq = 1000, freqEnd, q = 1, a = 0.005, d = 0.2, hold = 0, gain = 0.5, brown = false } = {}) {
    const total = a + hold + d;
    const src = noiseSource(t, total, brown);
    const f = filter(type, freq, q);
    if (freqEnd) {
      f.frequency.setValueAtTime(freq, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + total);
    }
    const g = ctx.createGain();
    env(g.gain, t, a, gain, d, hold);
    src.connect(f).connect(g).connect(dest);
    return total;
  }

  /** Oscillator tone with optional pitch glide. */
  function tone(dest, t, { type = 'sine', freq = 440, freqEnd, a = 0.005, d = 0.3, hold = 0, gain = 0.3, detune = 0, glide } = {}) {
    const total = a + hold + d;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(10, freqEnd), t + (glide ?? total));
    const g = ctx.createGain();
    env(g.gain, t, a, gain, d, hold);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + total + 0.05);
    return total;
  }

  /** Two-operator FM: metallic bells (inharmonic ratio) or brassy tones (ratio 1). */
  function fm(dest, t, { freq = 440, ratio = 1.4, index = 3, indexEnd = 0.2, a = 0.002, d = 0.8, gain = 0.25, type = 'sine' } = {}) {
    const total = a + d;
    const car = ctx.createOscillator(), mod = ctx.createOscillator();
    car.type = type;
    car.frequency.value = freq;
    mod.frequency.value = freq * ratio;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(freq * index, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, freq * indexEnd), t + total);
    mod.connect(mg).connect(car.frequency);
    const g = ctx.createGain();
    env(g.gain, t, a, gain, d);
    car.connect(g).connect(dest);
    car.start(t); mod.start(t);
    car.stop(t + total + 0.05); mod.stop(t + total + 0.05);
    return total;
  }

  /** Plucked string (oud-ish): bright saw through a lowpass that closes fast, plus a pick click. */
  function pluck(dest, t, freq, { d = 1.2, gain = 0.25, bright = 1 } = {}) {
    const g = ctx.createGain();
    env(g.gain, t, 0.003, gain, d);
    const f = filter('lowpass', Math.min(9000, freq * 10 * bright), 2.5);
    f.frequency.setValueAtTime(Math.min(9000, freq * 12 * bright), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 1.3), t + d * 0.6);
    f.connect(g).connect(dest);
    for (const [type, det, lv] of [['sawtooth', -6, 0.6], ['triangle', 5, 0.7]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = det;
      // tiny downward pitch settle, like a string after the pick
      o.frequency.setValueAtTime(freq * 1.006, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
      const og = gainNode(f, lv);
      o.connect(og);
      o.start(t);
      o.stop(t + d + 0.05);
    }
    noiseBurst(dest, t, { type: 'highpass', freq: 2500, d: 0.025, gain: gain * 0.4 });
    return d;
  }

  let shaperCurve = null;
  function distortion(dest, amount = 3) {
    if (!shaperCurve) {
      shaperCurve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; shaperCurve[i] = Math.tanh(x * amount); }
    }
    const ws = ctx.createWaveShaper();
    ws.curve = shaperCurve;
    ws.oversample = '2x';
    ws.connect(dest);
    return ws;
  }

  /** Vowel-ish formant voice: buzzy source through two bandpasses. For groans and grunts. */
  function formantVoice(dest, t, { freq = 110, freqEnd, d = 1, a = 0.05, gain = 0.3, f1 = 500, f1End, f2 = 1100, vibrato = 4 } = {}) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + a + d);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = vibrato;
    const lg = gainNode(o.frequency, freq * 0.03);
    lfo.connect(lg);
    const g = ctx.createGain();
    env(g.gain, t, a, gain, d);
    const b1 = filter('bandpass', f1, 6), b2 = filter('bandpass', f2, 8);
    if (f1End) {
      b1.frequency.setValueAtTime(f1, t);
      b1.frequency.linearRampToValueAtTime(f1End, t + (a + d) * 0.5);
      b1.frequency.linearRampToValueAtTime(f1, t + a + d);
    }
    o.connect(b1).connect(g);
    o.connect(b2).connect(gainNode(g, 0.5));
    g.connect(dest);
    o.start(t); lfo.start(t);
    o.stop(t + a + d + 0.05); lfo.stop(t + a + d + 0.05);
    return a + d;
  }

  // ================= sound effects =================
  // Each takes (out, t, p): `out` is the voice input, `p` the pitch multiplier.
  // Returns the sound's duration.
  const SOUNDS = {
    swing: (o, t, p) => noiseBurst(o, t, { freq: 500 * p, freqEnd: 2600 * p, q: 1.6, a: 0.04, d: 0.16, gain: 0.5 }),

    // Khopesh on stone/metal: short inharmonic ring + click.
    hit: (o, t, p) => {
      fm(o, t, { freq: 620 * p, ratio: 2.76, index: 4, d: 0.35, gain: 0.18 });
      noiseBurst(o, t, { type: 'highpass', freq: 2500, d: 0.05, gain: 0.45 });
      tone(o, t, { freq: 180 * p, freqEnd: 70, d: 0.12, gain: 0.35 });
      return 0.4;
    },

    // Blade into bandages: dull, papery thwack.
    enemyHit: (o, t, p) => {
      noiseBurst(o, t, { type: 'lowpass', freq: 1800 * p, freqEnd: 400, d: 0.14, gain: 0.7 });
      noiseBurst(o, t + 0.01, { freq: 3500 * p, q: 2, d: 0.06, gain: 0.25 });
      tone(o, t, { freq: 130 * p, freqEnd: 55, d: 0.16, gain: 0.5 });
      return 0.2;
    },

    // Body crumbles to dust: granular rubble bursts, a falling sigh, then trickling sand.
    enemyDie: (o, t, p) => {
      for (let i = 0; i < 7; i++) {
        noiseBurst(o, t + i * rand(0.03, 0.07), { freq: rand(300, 1400) * p, q: 3, d: rand(0.05, 0.12), gain: 0.35 });
      }
      formantVoice(o, t, { freq: 160 * p, freqEnd: 70 * p, a: 0.02, d: 0.5, gain: 0.16, f1: 600, f2: 1000 });
      noiseBurst(o, t + 0.15, { type: 'highpass', freq: 3000, a: 0.1, d: 0.7, gain: 0.12 });
      return 0.95;
    },

    playerHurt: (o, t, p) => {
      formantVoice(o, t, { freq: 210 * p, freqEnd: 150 * p, a: 0.01, d: 0.22, gain: 0.35, f1: 750, f2: 1300, vibrato: 9 });
      tone(o, t, { freq: 110, freqEnd: 50, d: 0.2, gain: 0.5 });
      noiseBurst(o, t, { type: 'lowpass', freq: 900, d: 0.1, gain: 0.4 });
      return 0.3;
    },

    playerDie: (o, t, p) => {
      formantVoice(o, t, { freq: 190 * p, freqEnd: 60 * p, a: 0.03, d: 1.6, gain: 0.32, f1: 700, f1End: 380, f2: 1150, vibrato: 5 });
      tone(o, t, { freq: 70, freqEnd: 28, d: 1.8, gain: 0.6 });
      noiseBurst(o, t, { type: 'lowpass', freq: 400, d: 2.2, gain: 0.5, brown: true });
      fm(o, t + 0.3, { freq: 98, ratio: 1.41, index: 5, d: 2.4, gain: 0.12 });
      return 2.6;
    },

    dash: (o, t, p) => {
      noiseBurst(o, t, { freq: 300 * p, freqEnd: 3200 * p, q: 1.2, a: 0.02, d: 0.22, gain: 0.5 });
      noiseBurst(o, t + 0.05, { type: 'highpass', freq: 4500, d: 0.18, gain: 0.12 });   // sand kicked up
      return 0.3;
    },

    // Soft sandal on gritty stone.
    step: (o, t, p) => {
      noiseBurst(o, t, { freq: rand(900, 1500) * p, q: 0.8, a: 0.004, d: 0.05, gain: 0.18 });
      noiseBurst(o, t, { type: 'lowpass', freq: 260, d: 0.04, gain: 0.25 });
      return 0.07;
    },

    // Oar stroke: a soft dip and a swirl of water.
    oar: (o, t, p) => {
      noiseBurst(o, t, { freq: 700 * p, freqEnd: 300, q: 0.9, a: 0.03, d: 0.45, gain: 0.35, brown: true });
      noiseBurst(o, t + 0.08, { type: 'highpass', freq: 2500, a: 0.05, d: 0.35, gain: 0.07 });
      for (let i = 0; i < 3; i++) { const f0 = rand(300, 600) * p; tone(o, t + rand(0.1, 0.4), { freq: f0, freqEnd: f0 * 1.8, d: 0.05, gain: 0.05 }); }
      return 0.6;
    },

    // Golden chime: bright bell partials, two quick notes.
    pickup: (o, t, p) => {
      fm(o, t, { freq: 1318 * p, ratio: 3.5, index: 1.2, d: 0.5, gain: 0.14 });
      fm(o, t + 0.07, { freq: 1975 * p, ratio: 3.5, index: 1.2, d: 0.7, gain: 0.12 });
      tone(o, t, { freq: 2637 * p, d: 0.3, gain: 0.05 });
      return 0.8;
    },

    // Scarab key: a rising Hijaz arpeggio of bells with a shimmering tail.
    key: (o, t, p) => {
      const notes = [64, 65, 68, 71, 76];
      notes.forEach((m, i) => fm(o, t + i * 0.09, { freq: mtof(m + 12) * p, ratio: 3.01, index: 1.6, d: 1.4 - i * 0.1, gain: 0.12 }));
      noiseBurst(o, t + 0.3, { type: 'highpass', freq: 6000, a: 0.3, d: 1.2, gain: 0.06 });
      tone(o, t, { freq: mtof(52) * p, d: 1.6, gain: 0.15, a: 0.05 });
      return 1.8;
    },

    // Huge slab grinding along stone, ending in a thud.
    doorOpen: (o, t, p) => {
      const dur = 1.8;
      const src = noiseSource(t, dur, true);
      const f = filter('lowpass', 380 * p, 2);
      const g = ctx.createGain();
      env(g.gain, t, 0.15, 0.9, dur - 0.3, 0.15);
      // Judder: an LFO on amplitude makes it sound like stone catching.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 13;
      const lg = ctx.createGain();
      lg.gain.value = 0.35;
      const wob = ctx.createGain();
      wob.gain.value = 0.65;
      lfo.connect(lg).connect(wob.gain);
      src.connect(f).connect(wob).connect(g).connect(o);
      lfo.start(t); lfo.stop(t + dur);
      noiseBurst(o, t, { freq: 900, q: 1.5, a: 0.1, d: 1.5, gain: 0.12 });
      tone(o, t + dur, { freq: 70, freqEnd: 35, d: 0.5, gain: 0.7 });
      noiseBurst(o, t + dur, { type: 'lowpass', freq: 600, d: 0.4, gain: 0.5 });
      return dur + 0.6;
    },

    // Moving wall: a short stone grind ending in a dull thud.
    wallGrind: (o, t, p) => {
      const dur = 0.55;
      const src = noiseSource(t, dur, true);
      const f = filter('lowpass', 300 * p, 2);
      const g = ctx.createGain();
      env(g.gain, t, 0.06, 0.8, dur - 0.12, 0.08);
      src.connect(f).connect(g).connect(o);
      noiseBurst(o, t, { freq: 700 * p, q: 1.5, a: 0.05, d: 0.45, gain: 0.1 });
      tone(o, t + dur, { freq: 80 * p, freqEnd: 38, d: 0.35, gain: 0.55 });
      noiseBurst(o, t + dur, { type: 'lowpass', freq: 500, d: 0.25, gain: 0.35 });
      return dur + 0.4;
    },

    // Blessing: a warm rising chord of bells with a long shimmer.
    blessing: (o, t, p) => {
      [60, 64, 67, 72, 76].forEach((m, i) => fm(o, t + i * 0.06, { freq: mtof(m + 12) * p, ratio: 2, index: 0.8, a: 0.02, d: 1.8 - i * 0.15, gain: 0.1 }));
      tone(o, t, { freq: mtof(48) * p, a: 0.1, d: 2, gain: 0.16 });
      noiseBurst(o, t + 0.2, { type: 'highpass', freq: 6500, a: 0.4, d: 1.4, gain: 0.07 });
      return 2.2;
    },

    // ----- the floor creatures -----
    // Scorpion: dry chitin clicks
    clack: (o, t, p) => {
      for (let i = 0; i < 4; i++) noiseBurst(o, t + i * 0.055, { freq: rand(2600, 3400) * p, q: 6, a: 0.002, d: 0.035, gain: 0.3 });
      return 0.3;
    },
    // Embalmer priest: a low murmured chant
    chant: (o, t, p) => {
      formantVoice(o, t, { freq: 98 * p, freqEnd: 92 * p, a: 0.15, d: 1.1, gain: 0.2, f1: 450, f1End: 650, f2: 950, vibrato: 3 });
      formantVoice(o, t + 0.5, { freq: 110 * p, freqEnd: 98 * p, a: 0.1, d: 0.8, gain: 0.14, f1: 650, f1End: 420, f2: 1100, vibrato: 3 });
      return 1.4;
    },
    // Natron flask shattering
    glass: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 4500 * p, a: 0.002, d: 0.25, gain: 0.28 });
      for (let i = 0; i < 4; i++) tone(o, t + i * 0.03, { type: 'triangle', freq: rand(2400, 4200) * p, a: 0.002, d: 0.15, gain: 0.05 });
      noiseBurst(o, t, { type: 'lowpass', freq: 700 * p, a: 0.01, d: 0.35, gain: 0.2 });
      return 0.5;
    },
    // Locust swarm: a wavering drone of wings
    buzz: (o, t, p) => {
      for (const f of [210, 236, 263]) tone(o, t, { type: 'sawtooth', freq: f * p * rand(0.97, 1.03), a: 0.2, hold: 0.4, d: 0.5, gain: 0.025 });
      noiseBurst(o, t, { freq: 1800 * p, q: 3, a: 0.2, hold: 0.4, d: 0.5, gain: 0.1 });
      return 1.1;
    },
    // Crocodile: a deep rumbling bellow...
    bellow: (o, t, p) => {
      tone(o, t, { type: 'sawtooth', freq: 48 * p, freqEnd: 40 * p, a: 0.1, hold: 0.4, d: 0.5, gain: 0.18 });
      noiseBurst(o, t, { type: 'lowpass', freq: 220 * p, q: 4, a: 0.1, hold: 0.4, d: 0.5, gain: 0.3, brown: true });
      return 1.1;
    },
    // ...and its jaws slamming shut
    snap: (o, t, p) => {
      noiseBurst(o, t, { type: 'lowpass', freq: 1200 * p, a: 0.002, d: 0.09, gain: 0.5 });
      tone(o, t, { freq: 160 * p, freqEnd: 70 * p, a: 0.002, d: 0.12, gain: 0.35 });
      return 0.25;
    },
    // Bennu: a high, ringing heron cry
    cry: (o, t, p) => {
      formantVoice(o, t, { freq: 720 * p, freqEnd: 480 * p, a: 0.02, d: 0.45, gain: 0.2, f1: 1400, f1End: 900, f2: 2800, vibrato: 9 });
      fm(o, t, { freq: 1440 * p, ratio: 1.5, index: 1.5, a: 0.01, d: 0.4, gain: 0.05 });
      return 0.6;
    },
    // Anubis: a breathy whisper as he sinks into (or rises from) the shadows
    whisper: (o, t, p) => {
      noiseBurst(o, t, { freq: 900 * p, freqEnd: 2400 * p, q: 4, a: 0.15, d: 0.5, gain: 0.22 });
      noiseBurst(o, t, { type: 'lowpass', freq: 160 * p, a: 0.1, d: 0.6, gain: 0.25, brown: true });
      return 0.8;
    },

    // Torch going out: a wet hiss and a soft gutter
    torchOut: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 2500 * p, freqEnd: 900 * p, a: 0.01, d: 0.55, gain: 0.3 });
      noiseBurst(o, t, { type: 'lowpass', freq: 300 * p, a: 0.01, d: 0.25, gain: 0.25, brown: true });
      return 0.6;
    },

    // Pharaoh's Staff: a rising golden chord as the circle is drawn
    ritual: (o, t, p) => {
      [57, 61, 64, 69, 73].forEach((m, i) => fm(o, t + i * 0.12, { freq: mtof(m + 12) * p, ratio: 3, index: 0.6, a: 0.05, d: 1.2, gain: 0.09 }));
      tone(o, t, { freq: mtof(45) * p, freqEnd: mtof(57) * p, a: 0.3, d: 0.9, gain: 0.18 });
      noiseBurst(o, t, { type: 'highpass', freq: 5000, a: 0.6, d: 0.4, gain: 0.06 });
      return 1.4;
    },

    // ...and the pillar of light: a deep boom, a roaring rush and a bright choir
    holyBeam: (o, t, p) => {
      tone(o, t, { freq: 90 * p, freqEnd: 40 * p, a: 0.005, d: 0.9, gain: 0.5 });
      noiseBurst(o, t, { type: 'lowpass', freq: 400 * p, freqEnd: 3000 * p, q: 1.2, a: 0.05, hold: 1.2, d: 1.2, gain: 0.35 });
      noiseBurst(o, t, { type: 'highpass', freq: 6000, a: 0.1, hold: 1.4, d: 1, gain: 0.08 });
      [69, 73, 76, 81, 85].forEach((m, i) => fm(o, t + 0.05 + i * 0.03, { freq: mtof(m) * p, ratio: 2, index: 0.4, a: 0.15, d: 2.5, gain: 0.07 }));
      return 2.8;
    },

    stairs: (o, t, p) => {
      for (let i = 0; i < 4; i++) SOUNDS.step(o, t + i * 0.14, p * (1 + i * 0.05));
      noiseBurst(o, t, { freq: 200, freqEnd: 2000, q: 1, a: 0.6, d: 0.6, gain: 0.25 });
      [57, 60, 64, 69].forEach((m, i) => pluck(o, t + 0.3 + i * 0.12, mtof(m) * p, { d: 1, gain: 0.12 }));
      return 1.4;
    },

    // Stone pressure plate: sharp clack and a hollow knock.
    plateClick: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 3000, d: 0.02, gain: 0.6 });
      tone(o, t, { type: 'square', freq: 1700 * p, freqEnd: 900, d: 0.03, gain: 0.12 });
      tone(o, t + 0.01, { freq: 420 * p, freqEnd: 300, d: 0.08, gain: 0.35 });
      return 0.12;
    },

    // Arrow: bow-string twang from the wall, then a whizz.
    arrow: (o, t, p) => {
      pluck(o, t, 110 * p, { d: 0.25, gain: 0.25, bright: 0.6 });
      noiseBurst(o, t + 0.02, { freq: 4200 * p, freqEnd: 1500 * p, q: 8, a: 0.02, d: 0.3, gain: 0.45 });
      return 0.35;
    },

    // Spikes: metallic shhk of several blades.
    spikes: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 3500, freqEnd: 7000, a: 0.005, d: 0.16, gain: 0.5 });
      for (let i = 0; i < 4; i++) fm(o, t + i * 0.012, { freq: rand(1800, 3200) * p, ratio: 1.73, index: 2, d: 0.18, gain: 0.05 });
      tone(o, t, { freq: 200, freqEnd: 90, d: 0.08, gain: 0.3 });
      return 0.3;
    },

    // Bat: two high FM chirps.
    batScreech: (o, t, p) => {
      for (let i = 0; i < 2; i++) {
        const s = t + i * 0.09;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(4200 * p, s);
        osc.frequency.exponentialRampToValueAtTime(2600 * p, s + 0.07);
        const vib = ctx.createOscillator();
        vib.frequency.value = 85;
        const vg = gainNode(osc.frequency, 500);
        vib.connect(vg);
        const f = filter('bandpass', 3500 * p, 3);
        const g = ctx.createGain();
        env(g.gain, s, 0.005, 0.18, 0.07);
        osc.connect(f).connect(g).connect(o);
        osc.start(s); vib.start(s);
        osc.stop(s + 0.1); vib.stop(s + 0.1);
      }
      return 0.25;
    },

    // Mummy: a low "ooo-aah" groan through bandage rustle.
    mummyGroan: (o, t, p) => {
      formantVoice(o, t, { freq: rand(78, 96) * p, freqEnd: 70 * p, a: 0.25, d: 1.1, gain: 0.4, f1: 380, f1End: 720, f2: 950, vibrato: 3.5 });
      noiseBurst(o, t, { freq: 2200, q: 0.6, a: 0.3, d: 0.9, gain: 0.07 });
      return 1.4;
    },

    // Mummy waking: bandages tearing in a rising rasp, then a hollow, breathy,
    // inhuman shriek (formants sweeping like a throat opening) over a deep groan.
    mummyWake: (o, t, p) => {
      // 1) tearing rasp: bandpassed noise sweeping upward, chopped into ragged rips
      const ripDur = 0.7;
      const rip = noiseSource(t, ripDur);
      const rf = filter('bandpass', 500 * p, 2.5);
      rf.frequency.setValueAtTime(450 * p, t);
      rf.frequency.exponentialRampToValueAtTime(3800 * p, t + ripDur);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0, t);
      let s = t;
      while (s < t + ripDur) {           // irregular gate = cloth fibres snapping
        const k = (s - t) / ripDur;
        rg.gain.setValueAtTime(rand(0.15, 0.5) * (0.4 + k), s);
        s += rand(0.012, 0.05);
        rg.gain.setValueAtTime(rand(0, 0.06), s);
        s += rand(0.004, 0.02);
      }
      rg.gain.setValueAtTime(0, s);
      rip.connect(rf).connect(rg).connect(o);
      noiseBurst(o, t, { type: 'highpass', freq: 5000, a: 0.3, d: 0.4, gain: 0.08 });   // dry dust hiss

      // 2) the shriek: a pitched-down breathy cry; buzz + breath through sweeping "vowel" bandpasses
      const st = t + 0.38, sd = 1.05;
      const voice = ctx.createGain();
      env(voice.gain, st, 0.09, 0.42, sd - 0.09);
      const drive = distortion(o, 2.2);
      voice.connect(drive);
      const f1 = filter('bandpass', 700, 7), f2 = filter('bandpass', 1500, 9), f3 = filter('bandpass', 2800, 10);
      // formants glide "ee" → "aah" → hollow "ooh" as the jaw drops
      f1.frequency.setValueAtTime(320, st); f1.frequency.linearRampToValueAtTime(850, st + 0.35); f1.frequency.linearRampToValueAtTime(420, st + sd);
      f2.frequency.setValueAtTime(2300, st); f2.frequency.linearRampToValueAtTime(1250, st + 0.35); f2.frequency.linearRampToValueAtTime(800, st + sd);
      f3.frequency.setValueAtTime(3200, st); f3.frequency.linearRampToValueAtTime(2500, st + sd);
      f1.connect(voice); f2.connect(gainNode(voice, 0.7)); f3.connect(gainNode(voice, 0.35));
      for (const det of [-14, 9, 31]) {   // detuned saws = a throat that is no longer human
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.detune.value = det;
        osc.frequency.setValueAtTime(150 * p, st);
        osc.frequency.exponentialRampToValueAtTime(330 * p, st + 0.22);
        osc.frequency.exponentialRampToValueAtTime(185 * p, st + sd);
        const jit = ctx.createOscillator();  // fast wobble: a rattling, unstable pitch
        jit.frequency.value = rand(17, 23);
        jit.connect(gainNode(osc.frequency, 14 * p));
        osc.connect(f1); osc.connect(f2); osc.connect(f3);
        osc.start(st); jit.start(st);
        osc.stop(st + sd + 0.05); jit.stop(st + sd + 0.05);
      }
      // breath: noise through the same formants makes it hiss like an exhale
      const br = noiseSource(st, sd);
      const bg = gainNode(f1, 0.0);
      env(bg.gain, st, 0.05, 0.9, sd - 0.05);
      br.connect(bg);
      br.connect(gainNode(f2, 0.6));

      // 3) the groan underneath, and a sub thump as the body jolts upright
      formantVoice(o, t + 0.2, { freq: 62 * p, freqEnd: 48 * p, a: 0.3, d: 1.3, gain: 0.32, f1: 340, f1End: 560, f2: 820, vibrato: 2.8 });
      tone(o, t + 0.36, { freq: 75, freqEnd: 32, d: 0.5, gain: 0.5 });
      noiseBurst(o, t + 0.36, { type: 'lowpass', freq: 500, d: 0.6, gain: 0.35, brown: true });
      return 1.8;
    },

    // Clay pot: a dry crack, the shatter of several fragments, then shards skittering on stone.
    potBreak: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 2200 * p, d: 0.03, gain: 0.7 });
      tone(o, t, { freq: 240 * p, freqEnd: 90, d: 0.09, gain: 0.45 });              // hollow body knock
      noiseBurst(o, t, { type: 'lowpass', freq: 1400 * p, freqEnd: 300, d: 0.15, gain: 0.5 });
      for (let i = 0; i < 6; i++) {   // fragments: short ringing, inharmonic clinks
        const s = t + 0.01 + rand(0, 0.08);
        noiseBurst(o, s, { freq: rand(1800, 4200) * p, q: 6, d: rand(0.03, 0.08), gain: rand(0.2, 0.4) });
        fm(o, s, { freq: rand(1400, 2600) * p, ratio: 2.31, index: 1.5, d: rand(0.05, 0.12), gain: 0.04 });
      }
      for (let i = 0; i < 12; i++) {  // skitter: ever smaller clicks spreading out in time
        const s = t + 0.1 + Math.pow(Math.random(), 1.6) * 0.45;
        noiseBurst(o, s, { freq: rand(2500, 6000) * p, q: 5, a: 0.001, d: rand(0.008, 0.02), gain: rand(0.08, 0.22) });
      }
      noiseBurst(o, t + 0.05, { type: 'highpass', freq: 3500, a: 0.02, d: 0.3, gain: 0.08 }); // clay dust
      return 0.65;
    },

    // Scarab swarm: a scatter of tiny chitin clicks.
    scarabSkitter: (o, t, p) => {
      for (let i = 0; i < 14; i++) {
        noiseBurst(o, t + rand(0, 0.35), { freq: rand(3500, 6500) * p, q: 4, a: 0.001, d: 0.012, gain: rand(0.15, 0.35) });
      }
      return 0.4;
    },

    // Cobra: a long breathy hiss.
    hiss: (o, t, p) => {
      noiseBurst(o, t, { type: 'highpass', freq: 3200 * p, a: 0.04, d: 0.5, hold: 0.15, gain: 0.32 });
      noiseBurst(o, t, { type: 'bandpass', freq: 6500 * p, q: 2, a: 0.03, d: 0.45, hold: 0.1, gain: 0.18 });
      return 0.8;
    },

    // Temple hound: a snarl, then two sharp barks.
    bark: (o, t, p) => {
      noiseBurst(o, t, { type: 'lowpass', freq: 380 * p, q: 3, a: 0.03, d: 0.25, gain: 0.35, brown: true });
      for (const dt of [0.12, 0.34]) {
        formantVoice(o, t + dt, { freq: rand(170, 200) * p, freqEnd: 120 * p, a: 0.008, d: 0.13, gain: 0.45, f1: 800, f1End: 520, f2: 1500, vibrato: 0.1 });
        noiseBurst(o, t + dt, { freq: 1200 * p, q: 1, a: 0.004, d: 0.08, gain: 0.2 });
      }
      return 0.6;
    },

    // Sacred cat: a rising, wavering yowl with a spitting hiss on the end.
    yowl: (o, t, p) => {
      formantVoice(o, t, { freq: 380 * p, freqEnd: 620 * p, a: 0.08, d: 0.4, gain: 0.32, f1: 900, f1End: 1400, f2: 2200, vibrato: 7 });
      noiseBurst(o, t + 0.42, { type: 'highpass', freq: 4000 * p, a: 0.01, d: 0.18, gain: 0.25 });
      return 0.7;
    },

    // Stone cracking: dry snaps and a low grinding thud.
    stoneCrack: (o, t, p) => {
      for (let i = 0; i < 9; i++) noiseBurst(o, t + rand(0, 0.5) * (i / 9 + 0.2), { type: 'highpass', freq: rand(1800, 4200) * p, a: 0.001, d: rand(0.01, 0.04), gain: rand(0.2, 0.45) });
      noiseBurst(o, t, { type: 'lowpass', freq: 260 * p, q: 1.5, a: 0.02, d: 0.6, gain: 0.5, brown: true });
      tone(o, t + 0.05, { freq: 70 * p, freqEnd: 45 * p, a: 0.01, d: 0.35, gain: 0.35 });
      return 0.8;
    },

    // Fire bolt: roaring whoosh plus crackles.
    spiritFire: (o, t, p) => {
      noiseBurst(o, t, { type: 'lowpass', freq: 250 * p, freqEnd: 2400 * p, q: 1.5, a: 0.08, d: 0.45, gain: 0.6, brown: false });
      noiseBurst(o, t, { type: 'lowpass', freq: 300, a: 0.05, d: 0.5, gain: 0.5, brown: true });
      for (let i = 0; i < 6; i++) noiseBurst(o, t + rand(0.05, 0.5), { type: 'highpass', freq: 2500, d: 0.01, gain: 0.25 });
      return 0.6;
    },

    // Water wave: splash burst with bubbly upward chirps.
    spiritWater: (o, t, p) => {
      noiseBurst(o, t, { freq: 1200 * p, freqEnd: 500, q: 0.8, a: 0.01, d: 0.4, gain: 0.55 });
      noiseBurst(o, t + 0.05, { type: 'highpass', freq: 3000, d: 0.5, gain: 0.15 });
      for (let i = 0; i < 6; i++) {
        const f0 = rand(400, 900) * p;
        tone(o, t + rand(0.05, 0.45), { freq: f0, freqEnd: f0 * 2.2, d: 0.06, gain: 0.12 });
      }
      return 0.6;
    },

    // Sand blast: long gritty hiss that swells and fades.
    spiritSand: (o, t, p) => {
      noiseBurst(o, t, { freq: 2500 * p, freqEnd: 5000 * p, q: 0.7, a: 0.25, d: 0.6, gain: 0.45 });
      noiseBurst(o, t, { type: 'highpass', freq: 6000, a: 0.2, d: 0.7, gain: 0.15 });
      noiseBurst(o, t, { type: 'lowpass', freq: 500, a: 0.15, d: 0.5, gain: 0.25, brown: true });
      return 0.9;
    },

    // Storm: electric crackle - random gated buzz bursts and zaps.
    spiritStorm: (o, t, p) => {
      const buzz = ctx.createOscillator();
      buzz.type = 'sawtooth';
      buzz.frequency.value = 60 * p;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0, t);
      let s = t;
      for (let i = 0; i < 12; i++) {   // stutter the buzz on and off
        bg.gain.setValueAtTime(rand(0.05, 0.25), s);
        s += rand(0.015, 0.04);
        bg.gain.setValueAtTime(0, s);
        s += rand(0.005, 0.03);
      }
      buzz.connect(filter('highpass', 400, 1, null)).connect(bg).connect(distortion(o, 4));
      buzz.start(t); buzz.stop(s + 0.05);
      for (let i = 0; i < 8; i++) {
        const z = t + rand(0, 0.45);
        noiseBurst(o, z, { type: 'highpass', freq: 4000, d: rand(0.01, 0.03), gain: rand(0.3, 0.5) });
        tone(o, z, { type: 'square', freq: rand(1500, 4000) * p, freqEnd: 500, d: 0.03, gain: 0.06 });
      }
      return Math.max(0.55, s - t);
    },

    // Pharaoh roar: low detuned saws through a moving lowpass and saturation, plus rumble.
    bossRoar: (o, t, p) => {
      const dur = 2.2;
      const drive = distortion(o, 2.5);
      const f = filter('lowpass', 200, 4);
      f.frequency.setValueAtTime(180, t);
      f.frequency.linearRampToValueAtTime(1100, t + 0.5);
      f.frequency.exponentialRampToValueAtTime(160, t + dur);
      const g = ctx.createGain();
      env(g.gain, t, 0.15, 0.55, dur - 0.15);
      f.connect(g).connect(drive);
      for (const [fr, det] of [[55, -10], [55, 12], [82.4, 0], [41, 5]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(fr * p * 1.15, t);
        osc.frequency.exponentialRampToValueAtTime(fr * p * 0.85, t + dur);
        osc.detune.value = det;
        osc.connect(f);
        osc.start(t); osc.stop(t + dur + 0.05);
      }
      noiseBurst(o, t, { type: 'lowpass', freq: 300, a: 0.2, d: 2, gain: 0.6, brown: true });
      formantVoice(o, t, { freq: 70 * p, freqEnd: 50 * p, a: 0.1, d: 1.8, gain: 0.25, f1: 420, f1End: 650, f2: 900, vibrato: 7 });
      return dur + 0.1;
    },

    // Summon: a reversed-feeling swell of noise and a tritone cluster, ending in a boom.
    bossSummon: (o, t, p) => {
      const sw = 1.2;
      noiseBurst(o, t, { freq: 300, freqEnd: 3000, q: 2, a: sw, d: 0.1, gain: 0.4 });
      for (const m of [40, 46, 47, 53]) tone(o, t, { type: 'triangle', freq: mtof(m) * p, a: sw, d: 0.3, gain: 0.08 });
      tone(o, t + sw, { freq: 90, freqEnd: 30, d: 0.9, gain: 0.8 });
      noiseBurst(o, t + sw, { type: 'lowpass', freq: 700, d: 0.8, gain: 0.5, brown: true });
      fm(o, t + sw, { freq: mtof(52) * p, ratio: 1.41, index: 6, d: 1.5, gain: 0.12 });
      return sw + 1.6;
    },

    // Heal: warm ascending shimmer and a soft breath.
    heal: (o, t, p) => {
      [60, 64, 67, 72, 76].forEach((m, i) => tone(o, t + i * 0.07, { type: 'triangle', freq: mtof(m + 12) * p, a: 0.03, d: 0.8, gain: 0.07 }));
      noiseBurst(o, t, { freq: 1500, freqEnd: 4000, q: 0.8, a: 0.25, d: 0.6, gain: 0.08 });
      tone(o, t, { freq: mtof(48) * p, a: 0.1, d: 1, gain: 0.12 });
      return 1.1;
    },

    // Oil refill: a couple of glugs, then the torch flares.
    oilRefill: (o, t, p) => {
      for (let i = 0; i < 3; i++) {
        const f0 = rand(180, 260) * p;
        tone(o, t + i * 0.11, { freq: f0, freqEnd: f0 * 1.9, a: 0.005, d: 0.08, gain: 0.3 });
      }
      noiseBurst(o, t + 0.3, { type: 'lowpass', freq: 300, freqEnd: 2500, q: 1, a: 0.06, d: 0.4, gain: 0.45 });
      return 0.8;
    },

    // Torch running low: a sputter and a falling warning tone.
    torchLow: (o, t, p) => {
      for (let i = 0; i < 2; i++) {
        const s = t + i * 0.35;
        noiseBurst(o, s, { type: 'lowpass', freq: 1200, freqEnd: 200, d: 0.15, gain: 0.35 });
        for (let k = 0; k < 4; k++) noiseBurst(o, s + rand(0, 0.15), { type: 'highpass', freq: 3000, d: 0.008, gain: 0.25 });
        tone(o, s, { type: 'triangle', freq: 440 * p, freqEnd: 300 * p, d: 0.25, gain: 0.08 });
      }
      return 0.75;
    },

    uiSelect: (o, t, p) => {
      tone(o, t, { type: 'triangle', freq: 880 * p, d: 0.08, gain: 0.15 });
      tone(o, t + 0.04, { type: 'sine', freq: 1320 * p, d: 0.15, gain: 0.1 });
      return 0.2;
    },
  };

  // Per-sound mix: base volume, how much goes to reverb, and random pitch spread.
  const MIX = {
    step: [0.5, 0.15, 0.12], swing: [0.7, 0.2, 0.08], hit: [0.8, 0.3, 0.06], enemyHit: [0.85, 0.25, 0.08],
    enemyDie: [0.8, 0.4, 0.06], playerHurt: [0.9, 0.25, 0.04], playerDie: [1, 0.6, 0], dash: [0.7, 0.25, 0.06],
    pickup: [0.7, 0.45, 0.02], key: [0.9, 0.7, 0], doorOpen: [1, 0.55, 0.03], stairs: [0.8, 0.5, 0],
    plateClick: [0.8, 0.35, 0.05], arrow: [0.7, 0.3, 0.08], spikes: [0.7, 0.35, 0.06], batScreech: [0.5, 0.4, 0.12],
    mummyGroan: [0.8, 0.5, 0.1], mummyWake: [0.95, 0.75, 0.06], potBreak: [0.8, 0.3, 0.1], scarabSkitter: [0.55, 0.25, 0.1], spiritFire: [0.75, 0.35, 0.08],
    spiritWater: [0.75, 0.4, 0.08], spiritSand: [0.65, 0.35, 0.08], spiritStorm: [0.6, 0.35, 0.08],
    bossRoar: [1, 0.7, 0.03], bossSummon: [0.9, 0.7, 0], heal: [0.8, 0.5, 0], oilRefill: [0.7, 0.35, 0.05],
    hiss: [0.6, 0.35, 0.1], bark: [0.8, 0.45, 0.08], yowl: [0.7, 0.4, 0.08], stoneCrack: [0.85, 0.5, 0.08],
    torchLow: [0.6, 0.3, 0], uiSelect: [0.6, 0.15, 0], wallGrind: [0.8, 0.4, 0.06], blessing: [0.9, 0.7, 0], oar: [0.6, 0.45, 0.1],
    ritual: [0.9, 0.7, 0], holyBeam: [1, 0.75, 0], torchOut: [0.8, 0.4, 0.05],
    clack: [0.6, 0.25, 0.1], chant: [0.6, 0.6, 0.05], glass: [0.7, 0.35, 0.1], buzz: [0.45, 0.3, 0.1], bellow: [0.85, 0.5, 0.05],
    snap: [0.8, 0.3, 0.06], cry: [0.6, 0.55, 0.08], whisper: [0.7, 0.6, 0.05],
  };

  // ================= voices =================
  function pruneVoices(now) {
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end < now) voices.splice(i, 1);
  }

  function stealVoice(now) {
    // Drop the voice that matters least: quiet and nearly finished.
    let worst = -1, worstScore = Infinity;
    for (let i = 0; i < voices.length; i++) {
      const v = voices[i];
      const remaining = clamp((v.end - now) / Math.max(0.05, v.end - v.start), 0, 1);
      const score = v.vol * (0.3 + remaining);
      if (score < worstScore) { worstScore = score; worst = i; }
    }
    if (worst < 0) return;
    const v = voices[worst];
    voices.splice(worst, 1);
    try {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, 0.01);
      setTimeout(() => v.gain.disconnect(), 120);
    } catch { /* already gone */ }
  }

  function play(name, opts = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const synth = SOUNDS[name];
    if (!synth) return;
    const now = ctx.currentTime;
    const [baseVol, wet, spread] = MIX[name] || [0.7, 0.3, 0.05];

    // Positional: distance attenuation + stereo pan along the camera's screen-right axis.
    let vol = baseVol * (opts.volume ?? 1);
    let pan = 0;
    if (opts.x !== undefined && opts.z !== undefined) {
      const dx = opts.x - listenerX, dz = opts.z - listenerZ;
      const d = Math.hypot(dx, dz);
      if (d > HEAR_RANGE) return;
      vol *= 1 / (1 + (d / REF_DIST) * (d / REF_DIST)) * clamp((HEAR_RANGE - d) / 6, 0, 1);
      pan = clamp((dx * RIGHT_X + dz * RIGHT_Z) / 10, -0.85, 0.85);
    }
    if (vol < 0.01) return;

    // Rapid repeats of the same sound (scarab swarms, steps) get quieter rather than stacking.
    const last = lastPlayed.get(name) || -1;
    if (now - last < 0.03) vol *= 0.4;
    lastPlayed.set(name, now);

    pruneVoices(now);
    while (voices.length >= MAX_VOICES) stealVoice(now);

    const g = ctx.createGain();
    g.gain.value = vol;
    let out = g;
    if (ctx.createStereoPanner) {
      const pn = ctx.createStereoPanner();
      pn.pan.value = pan;
      g.connect(pn);
      out = pn;
    }
    out.connect(sfxBus);
    const send = ctx.createGain();
    send.gain.value = wet;
    out.connect(send).connect(reverbSend);

    const pitch = (opts.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * spread);
    const t = now + 0.005;
    let dur = 1;
    try { dur = synth(g, t, pitch) || 1; } catch (err) { console.warn('sound failed', name, err); }
    const voice = { gain: g, start: now, end: t + dur + 0.1, vol };
    voices.push(voice);
    // Detach the voice once it's done (plus reverb-free tail margin) so the graph doesn't grow.
    setTimeout(() => { try { out.disconnect(); send.disconnect(); } catch { /* ignore */ } }, (dur + 0.6) * 1000);
  }

  function setListener(x, z) {
    listenerX = x; listenerZ = z;
  }

  function setMuted(m) {
    muted = !!m;
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.05);
  }

  // ================= music =================
  // A track is { out, stepDur, next, step, tick(t, step), stop(t) }.
  // The scheduler (every 25 ms) asks each live track to schedule steps up to 0.15 s ahead.

  const FLOOR_ROOTS = [38, 37, 39, 36, 40, 35, 34];   // explore drone root per floor (MIDI)

  function scaleNote(root, degree) {
    const oct = Math.floor(degree / 7);
    const d = ((degree % 7) + 7) % 7;
    return root + oct * 12 + HIJAZ[d];
  }

  /** Sustained drone: detuned saws + sub through a slowly breathing lowpass. */
  function drone(dest, t, root, { cutoff = 420, gain = 0.25, fifth = true, wobble = 0.08 } = {}) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 3);
    g.connect(dest);
    const f = filter('lowpass', cutoff, 1.5, g);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = wobble;
    const lg = gainNode(f.frequency, cutoff * 0.5);
    lfo.connect(lg);
    lfo.start(t);
    const oscs = [lfo];
    const parts = [[root, 'sawtooth', -7, 0.5], [root, 'sawtooth', 7, 0.5], [root - 12, 'sine', 0, 0.9]];
    if (fifth) parts.push([root + 7, 'sawtooth', 3, 0.25]);
    for (const [m, type, det, lv] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = mtof(m);
      o.detune.value = det;
      o.connect(gainNode(f, lv));
      o.start(t);
      oscs.push(o);
    }
    return {
      stop(at) {
        g.gain.cancelScheduledValues(at);
        g.gain.setValueAtTime(g.gain.value, at);
        g.gain.linearRampToValueAtTime(0.0001, at + 2.5);
        for (const o of oscs) o.stop(at + 2.6);
      },
    };
  }

  // Frame drum voices.
  const doum = (dest, t, gain = 0.5) => {
    tone(dest, t, { freq: 120, freqEnd: 52, d: 0.35, gain, glide: 0.12 });
    noiseBurst(dest, t, { type: 'lowpass', freq: 500, d: 0.12, gain: gain * 0.5 });
  };
  const tek = (dest, t, gain = 0.3) => {
    noiseBurst(dest, t, { freq: 3200, q: 1.5, d: 0.05, gain });
    tone(dest, t, { freq: 620, freqEnd: 400, d: 0.03, gain: gain * 0.3 });
  };

  function wind(dest, t) {
    const dur = rand(4, 7);
    const src = noiseSource(t, dur);
    const f = filter('bandpass', 400, 4);
    f.frequency.setValueAtTime(rand(250, 400), t);
    f.frequency.linearRampToValueAtTime(rand(600, 1100), t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(rand(200, 400), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.18, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
  }

  function makeTrack(mode, floor, t) {
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(1, t + 2.5);
    out.connect(musicBus);
    const wet = ctx.createGain();
    wet.gain.value = 0.6;
    out.connect(wet).connect(reverbSend);
    const drones = [];
    const track = { out, next: t + 0.1, step: 0, stepDur: 0.5, tick: () => {}, drones };
    let degree = 7;                        // melody random-walk position
    const walk = (lo, hi) => {
      degree = clamp(degree + pick([-2, -1, -1, 1, 1, 2, 0, 3, -3]), lo, hi);
      return degree;
    };

    if (mode === 'title') {
      const root = 50;                     // D
      track.stepDur = 0.5;
      drones.push(drone(out, t, root - 12, { cutoff: 380, gain: 0.22 }));
      track.tick = (s, i) => {
        if (Math.random() < (i % 8 === 0 ? 0.7 : 0.28)) {
          pluck(out, s, mtof(scaleNote(root, walk(0, 12))), { d: 1.8, gain: 0.16 });
          if (Math.random() < 0.2) pluck(out, s + track.stepDur / 2, mtof(scaleNote(root, degree + pick([-1, 1]))), { d: 1.2, gain: 0.1 });
        }
      };
    } else if (mode === 'explore') {
      const root = FLOOR_ROOTS[clamp(floor | 0, 0, 6)];
      track.stepDur = 60 / 72 / 2;          // 8th notes at 72 bpm
      drones.push(drone(out, t, root, { cutoff: 260 + floor * 15, gain: 0.24, fifth: floor % 2 === 0, wobble: 0.05 }));
      let windAt = t + rand(6, 12);
      track.tick = (s, i) => {
        const beat = i % 8;
        if (beat === 0) doum(out, s, 0.32);
        if (beat === 5 && Math.random() < 0.7) tek(out, s, 0.1);
        if (beat === 6) doum(out, s, 0.18);
        if (Math.random() < 0.14) pluck(out, s, mtof(scaleNote(root + 12, walk(2, 13))), { d: 2, gain: 0.12, bright: 0.7 });
        if (s > windAt) { wind(out, s); windAt = s + rand(10, 20); }
      };
    } else if (mode === 'boss') {
      const root = 33;                       // A1 — heavy
      track.stepDur = 60 / 132 / 2;
      drones.push(drone(out, t, root + 12, { cutoff: 500, gain: 0.22, wobble: 0.3 }));
      // Tension: a quiet high b9 tremolo line.
      const tens = ctx.createOscillator();
      tens.type = 'sawtooth';
      tens.frequency.value = mtof(root + 12 * 3 + 1);
      const tf = filter('bandpass', 1500, 3);
      const tg = ctx.createGain();
      tg.gain.value = 0.03;
      const trem = ctx.createOscillator();
      trem.frequency.value = 7;
      trem.connect(gainNode(tg.gain, 0.025));
      tens.connect(tf).connect(tg).connect(out);
      tens.start(t); trem.start(t);
      drones.push({ stop(at) { tens.stop(at + 2.6); trem.stop(at + 2.6); } });
      // Maqsum: D T . T D . T .
      const pat = ['D', 'T', '', 'T', 'D', '', 'T', ''];
      track.tick = (s, i) => {
        const b = i % 8, bar = Math.floor(i / 8);
        const hit = pat[b];
        if (hit === 'D') doum(out, s, 0.55);
        if (hit === 'T') tek(out, s, 0.22);
        if (!hit && Math.random() < 0.35) tek(out, s, 0.09);
        if (Math.random() < 0.25) tek(out, s + track.stepDur / 2, 0.07);   // 16th ghost notes
        // Brass stab every other bar on beat 1 (and a pickup on the 'and of 4').
        if (bar % 2 === 0 && (b === 0 || b === 7)) {
          const m = b === 0 ? root + 12 : root + 13;
          for (const iv of [0, 7, 12]) fm(out, s, { freq: mtof(m + iv), ratio: 1, index: 2.5, indexEnd: 0.6, a: 0.02, d: b === 0 ? 0.6 : 0.25, gain: 0.07, type: 'sawtooth' });
        }
        if (bar % 4 === 3 && b % 2 === 0) pluck(out, s, mtof(scaleNote(root + 24, walk(0, 10))), { d: 0.5, gain: 0.12 });
      };
    } else if (mode === 'victory') {
      const root = 48;                       // C — bright resolution
      track.stepDur = 0.4;
      // Phrase climbs through Hijaz and lands on a major tonic chord.
      const phrase = [[0, 0], [1, 1], [2, 4], [3, 5], [4, 7], [6, 8], [7, 7], [8, 5], [9, 4], [10, 12]];
      for (const [st, iv] of phrase) pluck(out, t + 0.2 + st * 0.22, mtof(root + 12 + iv), { d: 1.4, gain: 0.16 });
      const chordAt = t + 0.2 + 10 * 0.22;
      for (const iv of [0, 4, 7, 12, 16]) fm(out, chordAt, { freq: mtof(root + 12 + iv), ratio: 3, index: 1, d: 3.5, gain: 0.06 });
      drones.push(drone(out, chordAt, root - 12, { cutoff: 600, gain: 0.18, wobble: 0.04 }));
      track.next = chordAt + 4;
      const major = [0, 2, 4, 7, 9, 12, 14];
      track.tick = (s) => {
        if (Math.random() < 0.12) pluck(out, s, mtof(root + 12 + pick(major)), { d: 2, gain: 0.1 });
      };
    }

    track.stop = (at) => {
      out.gain.cancelScheduledValues(at);
      out.gain.setValueAtTime(out.gain.value, at);
      out.gain.linearRampToValueAtTime(0.0001, at + 2.5);
      for (const d of drones) d.stop(at);
      track.tick = () => {};
      setTimeout(() => { try { out.disconnect(); wet.disconnect(); } catch { /* ignore */ } }, 3500);
    };
    return track;
  }

  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const horizon = now + 0.15;
    const tr = music.track;
    if (!tr) return;
    if (tr.next < now - 0.5) tr.next = now + 0.05;   // tab was asleep: skip missed steps instead of bursting
    while (tr.next < horizon) {
      try { tr.tick(tr.next, tr.step); } catch (err) { console.warn('music tick', err); }
      tr.step++;
      tr.next += tr.stepDur;
    }
  }

  function setMusic(mode = 'none', floorIndex = 0) {
    if (!ctx) { wantMusic = { mode, floor: floorIndex }; return; }
    if (mode === music.mode && (mode !== 'explore' || floorIndex === music.floor)) return;
    const t = ctx.currentTime;
    if (music.track) music.track.stop(t);          // old track fades out while the new one fades in
    music = { mode, floor: floorIndex, track: mode === 'none' ? null : makeTrack(mode, floorIndex, t) };
  }

  return {
    unlock,
    play,
    setListener,
    setMusic,
    setMuted,
    get unlocked() { return !!ctx && ctx.state === 'running'; },
    get muted() { return muted; },
    soundNames: Object.keys(SOUNDS),
    destroy() { clearInterval(schedulerId); if (ctx) ctx.close(); ctx = null; },
  };
}
