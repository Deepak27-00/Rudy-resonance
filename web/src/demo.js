// A small synthesized loop so the visualizer can be tried without a file.
// Am – F – C – G at 118 BPM: kick, snare, hats, bass, arp (with delay) and pad.

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

export function startDemo(ctx, out) {
  const master = ctx.createGain();
  master.gain.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  master.connect(comp).connect(out);

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const BPM = 118;
  const STEP = 60 / BPM / 4;

  const delay = ctx.createDelay(1);
  delay.delayTime.value = STEP * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.38;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  delay.connect(feedback).connect(delay);
  delay.connect(wet).connect(master);

  const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const ROOTS = [33, 29, 36, 31];
  const BASS_STEPS = [0, 3, 6, 8, 10, 11, 14];
  const ARP = [0, 1, 2, 1, 2, 0, 1, 2, 0, 2, 1, 0, 1, 2, 0, 1];

  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function kick(t) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    env(g, t, 1, 0.003, 0.42);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.5);
  }

  function noiseHit(t, type, freq, peak, decay, q = 0.7) {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, 0.002, decay);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + decay + 0.05);
  }

  function snare(t) {
    noiseHit(t, 'bandpass', 1800, 0.55, 0.2, 0.8);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    env(g, t, 0.3, 0.002, 0.1);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.15);
  }

  const hat = (t, open) => noiseHit(t, 'highpass', 7500, open ? 0.16 : 0.09, open ? 0.22 : 0.04);

  function bass(t, m) {
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.value = mtof(m);
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.2);
    env(g, t, 0.32, 0.005, 0.22);
    o.connect(f).connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.3);
  }

  function pluck(t, m) {
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = mtof(m);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(4000, t);
    f.frequency.exponentialRampToValueAtTime(600, t + 0.15);
    env(g, t, 0.06, 0.003, 0.18);
    o.connect(f).connect(g);
    g.connect(master);
    g.connect(delay);
    o.start(t);
    o.stop(t + 0.25);
  }

  function pad(t, chord, dur) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.6);
    g.gain.setValueAtTime(0.05, t + dur - 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(master);
    for (const m of chord) {
      for (const detune of [-8, 8]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(m);
        o.detune.value = detune;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  function schedule(i, t) {
    const s = i % 16;
    const bar = Math.floor(i / 16);
    const ch = bar % 4;
    if (s % 4 === 0) kick(t);
    if (s === 4 || s === 12) snare(t);
    if (s % 4 === 2) hat(t, true);
    else if (s % 2 === 1) hat(t, false);
    if (BASS_STEPS.includes(s)) bass(t, ROOTS[ch] + (s === 14 ? 12 : 0));
    if (bar % 8 >= 2) pluck(t, CHORDS[ch][ARP[s]] + 12);
    if (s === 0) pad(t, CHORDS[ch], STEP * 16);
  }

  let step = 0;
  let next = ctx.currentTime + 0.1;
  const timer = setInterval(() => {
    // After a throttled background tab, skip ahead instead of firing a burst of late notes.
    if (next < ctx.currentTime - 0.05) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.12) {
      schedule(step, next);
      next += STEP;
      step++;
    }
  }, 25);

  return {
    stop() {
      clearInterval(timer);
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + 0.15);
      setTimeout(() => {
        comp.disconnect();
        wet.disconnect();
      }, 400);
    },
  };
}
