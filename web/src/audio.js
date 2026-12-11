import { startDemo } from './demo.js';

const SPECTRUM_SIZE = 256;          // log-spaced bins handed to the GPU
const F_MIN = 30;
const F_MAX = 16000;
const BAND_RANGES = {
  bass: [30, 150],
  lowMid: [150, 500],
  mid: [500, 2500],
  high: [2500, 12000],
};
// The analyser's settings match audio.py (FFT_SIZE, SMOOTHING, MIN_DB, MAX_DB), and the analysis
// below follows audio.py's AudioEngine.update() step by step, so both versions react the same way.
const FFT_SIZE = 4096;
const SMOOTHING = 0.65;
const MIN_DB = -95;
const MAX_DB = -20;

// Noise gate: the visuals stay at zero unless the sound is GATE_MARGIN_DB louder than the
// background noise. The background level is learned, but never assumed louder than NOISE_CAP_DB.
const NOISE_CAP_DB = -55;
const GATE_MARGIN_DB = 8;
// Automatic gain: quiet sources are turned up (by up to MAX_BOOST_DB) until their loud moments
// reach TARGET_DB. Loud sources are never turned down.
const TARGET_DB = -12;
const MAX_BOOST_DB = 24;

/**
 * Owns the AudioContext, the current source (file / mic / demo) and the analysis.
 * Call update(dt) once per frame, then read `spectrum` (0..1 floats), `spectrumBytes` (the same,
 * 0..255, for the GPU texture), `bands`, `beat`, `beatPulse`.
 */
export class AudioEngine {
  constructor() {
    this.spectrum = new Float32Array(SPECTRUM_SIZE);
    this.spectrumBytes = new Uint8Array(SPECTRUM_SIZE);
    this.gate = 0;
    this.bands = { bass: 0, lowMid: 0, mid: 0, high: 0, level: 0 };
    this.beat = false;        // true on the frame a beat is detected
    this.beatPulse = 0;       // 1 on beat, decays to 0
    this.label = '';
    this.kind = null;         // 'file' | 'mic' | 'demo'
    this.paused = false;

    this.ctx = null;
    this.analyser = null;
    this._current = null;
    this._peaks = { bass: 0.3, lowMid: 0.3, mid: 0.3, high: 0.3 };
    this._bassAvg = 0;
    this._sinceBeat = 1;
    this._resetLevels();
  }

  _resetLevels() {
    this._noiseDb = NOISE_CAP_DB;   // learned background level; starts high, drops if it's quieter
    this._loudnessDb = null;        // recent loud level of the sound, once there is some
    this.gate = 0;
  }

  _init() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = SMOOTHING;
    analyser.minDecibels = MIN_DB;
    analyser.maxDecibels = MAX_DB;

    // Keep the analyser pulled by the graph even when nothing else reaches the speakers (mic).
    const sink = ctx.createGain();
    sink.gain.value = 0;
    analyser.connect(sink).connect(ctx.destination);

    this.output = ctx.createGain();
    this.output.connect(ctx.destination);

    this.ctx = ctx;
    this.analyser = analyser;
    this.db = new Float32Array(analyser.frequencyBinCount);     // dB per FFT bin
    this.f = new Float32Array(analyser.frequencyBinCount);      // the same, scaled to 0..1
    this.wave = new Float32Array(FFT_SIZE);                     // newest samples, for the level

    const binHz = ctx.sampleRate / FFT_SIZE;
    const last = this.f.length - 1;
    const clampBin = (b) => Math.min(last, Math.max(1, b));

    // Log-spaced spectrum (as audio.py's _build_maps). Low end: a spectrum bin is narrower than one
    // FFT bin -> interpolate at its centre. High end: it spans many FFT bins -> take the loudest.
    const edge = (i) => F_MIN * (F_MAX / F_MIN) ** (i / SPECTRUM_SIZE);
    this._specMap = [];
    for (let i = 0; i < SPECTRUM_SIZE; i++) {
      const lo = edge(i);
      const hi = edge(i + 1);
      const c = Math.min(last, Math.max(1, (lo + hi) / 2 / binHz));
      this._specMap.push({
        useMax: hi - lo >= binHz,
        c,
        start: clampBin(Math.ceil(lo / binHz)),
        end: clampBin(Math.ceil(hi / binHz)),
        tilt: 0.85 + 0.5 * (i / SPECTRUM_SIZE),   // music has less energy up high; lift the treble
      });
    }

    this._bandBins = {};
    for (const [k, [lo, hi]] of Object.entries(BAND_RANGES)) {
      const a = clampBin(Math.round(lo / binHz));
      this._bandBins[k] = [a, Math.max(a + 1, clampBin(Math.round(hi / binHz)))];
    }
  }

  _stopCurrent() {
    if (this._current) this._current.stop();
    this._current = null;
    this.kind = null;
    this.paused = false;
    this._resetLevels();
  }

  /** Jump forward or back in a file (the live demo and the microphone can't seek). */
  seek(seconds) {
    const el = this._current?.el;
    if (!el || !Number.isFinite(el.duration)) return;
    el.currentTime = (((el.currentTime + seconds) % el.duration) + el.duration) % el.duration;
  }

  async playFile(file) {
    this._init();
    this._stopCurrent();
    const url = URL.createObjectURL(file);
    const el = new Audio(url);
    el.loop = true;
    const src = this.ctx.createMediaElementSource(el);
    src.connect(this.analyser);
    src.connect(this.output);
    this._current = {
      el,
      stop: () => {
        el.pause();
        src.disconnect();
        el.removeAttribute('src');
        el.load();
        URL.revokeObjectURL(url);
      },
    };
    this.kind = 'file';
    this.label = file.name.replace(/\.[^.]+$/, '');
    await this.ctx.resume();
    await el.play();
  }

  async useMic() {
    this._init();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this._stopCurrent();
    const src = this.ctx.createMediaStreamSource(stream);
    src.connect(this.analyser); // not to the speakers: avoids feedback
    this._current = {
      stop: () => {
        src.disconnect();
        stream.getTracks().forEach((t) => t.stop());
      },
    };
    this.kind = 'mic';
    this.label = 'Microphone';
    await this.ctx.resume();
  }

  async playDemo() {
    this._init();
    this._stopCurrent();
    const bus = this.ctx.createGain();
    bus.connect(this.analyser);
    bus.connect(this.output);
    const demo = startDemo(this.ctx, bus);
    this._current = {
      stop: () => {
        demo.stop();
        setTimeout(() => bus.disconnect(), 600);
      },
    };
    this.kind = 'demo';
    this.label = 'Demo beat (synthesized live)';
    await this.ctx.resume();
  }

  /** Resume after an autoplay block; no-op if the user paused on purpose. */
  async resume() {
    if (!this.ctx || this.paused) return;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const el = this._current?.el;
    if (el && el.paused) await el.play();
  }

  togglePause() {
    if (!this._current) return false;
    const el = this._current.el;
    if (el) {
      if (el.paused) { el.play(); this.paused = false; } else { el.pause(); this.paused = true; }
    } else if (this.ctx.state === 'running') {
      this.ctx.suspend(); this.paused = true;
    } else {
      this.ctx.resume(); this.paused = false;
    }
    return this.paused;
  }

  update(dt) {
    if (!this.analyser) return;
    const f = this.f;

    // 1. How loud is it overall? -> noise gate and automatic gain (see _updateLevels).
    //    While paused, act as if there is silence, as the Python version does.
    let levelDb = -200;
    if (!this.paused) {
      this.analyser.getFloatTimeDomainData(this.wave);
      let sq = 0;
      for (let i = 0; i < this.wave.length; i++) sq += this.wave[i] * this.wave[i];
      levelDb = 10 * Math.log10(sq / this.wave.length + 1e-20);
    }
    const boostDb = this._updateLevels(dt, levelDb);
    const gate = this.gate;

    // 2. Loudness per FFT bin, 0..1. The analyser has already windowed, smoothed and converted
    //    to dB; the boost is added in dB, which is the same as audio.py multiplying the magnitude.
    if (this.paused) {
      f.fill(0);
    } else {
      this.analyser.getFloatFrequencyData(this.db);
      for (let i = 0; i < f.length; i++) {
        f[i] = Math.min(1, Math.max(0, (this.db[i] + boostDb - MIN_DB) / (MAX_DB - MIN_DB)));
      }
    }

    // 3. Resample the linear FFT bins -> 256 log-spaced bins.
    for (let i = 0; i < SPECTRUM_SIZE; i++) {
      const m = this._specMap[i];
      let v;
      if (m.useMax) {
        v = f[m.start];
        for (let j = m.start + 1; j < m.end; j++) if (f[j] > v) v = f[j];
      } else {
        const a = Math.floor(m.c);
        v = f[a] + (f[Math.min(a + 1, f.length - 1)] - f[a]) * (m.c - a);
      }
      v = Math.min(1, v * m.tilt) * gate;
      this.spectrum[i] = v;
      this.spectrumBytes[i] = Math.round(v * 255);
    }

    // 4. Bands: average -> adaptive gain (divide by a decaying peak) -> attack/release.
    //    Dividing by the peak and boosting by 1.15 means the loud moments of any song hit 1.0;
    //    the power of 1.5 keeps quieter moments lower, so the loud ones stand out.
    const attack = 1 - Math.exp(-dt * 35);
    const release = 1 - Math.exp(-dt * 9);
    const peakDecay = Math.exp(-dt * 0.2);
    let sum = 0;
    let rawBass = 0;
    for (const k of Object.keys(BAND_RANGES)) {
      const [a, b] = this._bandBins[k];
      let s = 0;
      for (let j = a; j < b; j++) s += f[j];
      const raw = s / (b - a);
      if (k === 'bass') rawBass = raw;

      this._peaks[k] = Math.max(raw, this._peaks[k] * peakDecay, 0.2);
      const norm = Math.min(1, (raw / this._peaks[k]) * 1.15) ** 1.5 * gate;
      const cur = this.bands[k];
      this.bands[k] = cur + (norm - cur) * (norm > cur ? attack : release);
      sum += this.bands[k];
    }
    this.bands.level = sum / 4;

    // 5. Beat: bass jumps clearly above its recent average, with a cooldown.
    this._sinceBeat += dt;
    this.beat = rawBass > this._bassAvg * 1.12 + 0.02 && rawBass > 0.35 && this._sinceBeat > 0.28 && gate > 0.5;
    if (this.beat) {
      this._sinceBeat = 0;
      this.beatPulse = 1;
    } else {
      this.beatPulse *= Math.exp(-dt * 5);
    }
    this._bassAvg += (rawBass - this._bassAvg) * (1 - Math.exp(-dt * 3));
  }

  /** Update the noise gate and the automatic gain from the overall level; returns the boost in dB. */
  _updateLevels(dt, levelDb) {
    // Background level: follows quieter sound quickly, creeps up at 1 dB/s, capped. Digital
    // silence (below -90 dB) is skipped: it says nothing about the room.
    if (levelDb > -90) {
      if (levelDb < this._noiseDb) {
        this._noiseDb += (levelDb - this._noiseDb) * (1 - Math.exp(-dt * 4));
      } else {
        this._noiseDb = Math.min(this._noiseDb + dt * 1.0, levelDb, NOISE_CAP_DB);
      }
    }

    // Gate: shut at the background level, fully open 6 dB above the margin. Opens fast, closes softly.
    const opensAt = this._noiseDb + GATE_MARGIN_DB;
    const target = Math.min(1, Math.max(0, (levelDb - opensAt) / 6));
    const rate = target > this.gate ? 40 : 6;
    this.gate += (target - this.gate) * (1 - Math.exp(-dt * rate));

    // Loudness: jumps up with loud moments, sinks 2.5 dB/s in quiet ones. Learned only from
    // real sound, so silence between songs doesn't crank the gain up.
    if (target > 0.5) {
      if (this._loudnessDb === null) {
        this._loudnessDb = levelDb;
      } else if (levelDb > this._loudnessDb) {
        this._loudnessDb += (levelDb - this._loudnessDb) * (1 - Math.exp(-dt * 8));
      } else {
        this._loudnessDb = Math.max(levelDb, this._loudnessDb - dt * 2.5);
      }
    }
    if (this._loudnessDb === null) return 0;
    return Math.min(MAX_BOOST_DB, Math.max(0, TARGET_DB - this._loudnessDb));
  }
}
