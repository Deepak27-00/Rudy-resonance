"""Audio sources (file / microphone / demo) and frequency analysis.

Two threads are involved:
  * sounddevice runs a callback on its own *audio thread* every few milliseconds.
    The callbacks here only copy samples: to the speakers, and into a RingBuffer.
  * The *render thread* calls AudioEngine.update() once per frame, which reads the
    newest samples from the RingBuffer and does all the analysis with numpy.

After update(), read these attributes:
  spectrum    256 floats in 0..1, log-spaced from 30 Hz to 16 kHz
  bands       {'bass', 'low_mid', 'mid', 'high', 'level'}, each 0..1
  beat        True on the single frame a beat is detected
  beat_pulse  jumps to 1 on a beat, then decays towards 0
  gate        0 = only silence or background noise, 1 = real sound; everything above is
              multiplied by it, so the visuals rest at zero when nothing is playing
"""

import math
import threading
from pathlib import Path

import numpy as np
import sounddevice as sd
import soundfile as sf

from demo import render_demo

FFT_SIZE = 4096              # samples per analysis window (~93 ms at 44.1 kHz)
SPECTRUM_SIZE = 256          # log-spaced bins handed to the GPU
F_MIN, F_MAX = 30.0, 16000.0
BAND_RANGES = {
    "bass": (30, 150),
    "low_mid": (150, 500),
    "mid": (500, 2500),
    "high": (2500, 12000),
}
# Same scaling as the browser's AnalyserNode, so the visuals are tuned identically.
MIN_DB, MAX_DB = -95.0, -20.0
SMOOTHING = 0.65

# Noise gate: the visuals stay at zero unless the sound is GATE_MARGIN_DB louder than the
# background noise. The background level is learned (a fan, a room heard through the mic) but
# never assumed louder than NOISE_CAP_DB, so the gate always opens for music.
NOISE_CAP_DB = -55.0
GATE_MARGIN_DB = 8.0
# Automatic gain: quiet sources are turned up (by up to MAX_BOOST_DB) until their loud moments
# reach TARGET_DB, so they move the visuals as much as loud ones. Loud sources are never turned down.
TARGET_DB = -12.0
MAX_BOOST_DB = 24.0


class RingBuffer:
    """Holds the most recent mono samples. Written by the audio thread, read by the render thread."""

    def __init__(self, size=FFT_SIZE * 4):
        self.data = np.zeros(size, np.float32)
        self.pos = 0
        self.lock = threading.Lock()

    def write(self, samples):
        size = len(self.data)
        samples = samples[-size:]
        n = len(samples)
        with self.lock:
            end = self.pos + n
            if end <= size:
                self.data[self.pos:end] = samples
            else:
                first = size - self.pos
                self.data[self.pos:] = samples[:first]
                self.data[: n - first] = samples[first:]
            self.pos = end % size

    def latest(self, n):
        with self.lock:
            return np.roll(self.data, -self.pos)[-n:]

    def clear(self):
        with self.lock:
            self.data[:] = 0


class BufferSource:
    """Plays a decoded audio array on loop (used for files and the demo) and taps it for analysis."""

    def __init__(self, samples, samplerate, label, tap):
        self.samples = samples            # shape (frames, channels), float32
        self.samplerate = samplerate
        self.label = label
        self.paused = False
        self.can_seek = True
        self._pos = 0
        self._tap = tap
        self.stream = sd.OutputStream(
            samplerate=samplerate, channels=samples.shape[1], dtype="float32", callback=self._callback
        )
        self.stream.start()

    def _callback(self, out, frames, _time, _status):
        if self.paused:
            out.fill(0)
            self._tap(np.zeros(frames, np.float32))
            return
        idx = (self._pos + np.arange(frames)) % len(self.samples)   # wraps around -> seamless loop
        chunk = self.samples[idx]
        out[:] = chunk
        self._pos = (self._pos + frames) % len(self.samples)
        self._tap(chunk.mean(axis=1))

    def seek(self, seconds):
        self._pos = (self._pos + int(seconds * self.samplerate)) % len(self.samples)

    def close(self):
        self.stream.stop()
        self.stream.close()


class MicSource:
    """Listens to the default input device. Not sent to the speakers, which would cause feedback."""

    def __init__(self, tap):
        self.label = "Microphone"
        self.paused = False
        self.can_seek = False
        self.samplerate = int(sd.query_devices(kind="input")["default_samplerate"])
        self._tap = tap
        self.stream = sd.InputStream(
            samplerate=self.samplerate, channels=1, dtype="float32", callback=self._callback
        )
        self.stream.start()

    def _callback(self, indata, frames, _time, _status):
        self._tap(np.zeros(frames, np.float32) if self.paused else indata[:, 0].copy())

    def seek(self, seconds):
        pass

    def close(self):
        self.stream.stop()
        self.stream.close()


class AudioEngine:
    def __init__(self):
        self.spectrum = np.zeros(SPECTRUM_SIZE, np.float32)
        self.bands = {k: 0.0 for k in (*BAND_RANGES, "level")}
        self.beat = False
        self.beat_pulse = 0.0
        self.gate = 0.0
        self.source = None

        self._ring = RingBuffer()
        self._window = np.blackman(FFT_SIZE).astype(np.float32)
        self._smoothed = np.zeros(FFT_SIZE // 2 + 1, np.float32)
        self._peaks = {k: 0.3 for k in BAND_RANGES}
        self._bass_avg = 0.0
        self._since_beat = 1.0
        self._samplerate = None
        self._reset_levels()

    def _reset_levels(self):
        self._noise_db = NOISE_CAP_DB    # learned background level; starts high, drops if it's quieter
        self._loudness_db = None         # recent loud level of the sound, once there is some
        self.gate = 0.0

    # ---------- sources ----------

    @property
    def label(self):
        return self.source.label if self.source else ""

    @property
    def paused(self):
        return bool(self.source and self.source.paused)

    def play_file(self, path):
        path = Path(path)
        if not path.is_file():
            raise FileNotFoundError(f"{path} not found")
        # Decode before stopping the current source, so a bad file leaves the old one playing.
        try:
            data, sr = sf.read(str(path), dtype="float32", always_2d=True)
        except sf.LibsndfileError:
            raise ValueError(f"{path.name} isn't a supported audio file (mp3, wav, flac, ogg, aiff)") from None
        data = np.ascontiguousarray(data[:, :2])
        self._switch(lambda: BufferSource(data, sr, path.stem, self._ring.write))

    def use_mic(self):
        self._switch(lambda: MicSource(self._ring.write))

    def play_demo(self):
        data, sr = render_demo()
        self._switch(lambda: BufferSource(data, sr, "Demo beat (synthesized)", self._ring.write))

    def _switch(self, make_source):
        if self.source:
            self.source.close()
            self.source = None
        self._ring.clear()
        self._smoothed[:] = 0
        self._reset_levels()
        self.source = make_source()
        if self.source.samplerate != self._samplerate:
            self._build_maps(self.source.samplerate)

    def toggle_pause(self):
        if self.source:
            self.source.paused = not self.source.paused

    def seek(self, seconds):
        if self.source:
            self.source.seek(seconds)

    def close(self):
        if self.source:
            self.source.close()
            self.source = None

    # ---------- analysis ----------

    def _build_maps(self, samplerate):
        """Precompute which FFT bins feed each log-spaced spectrum bin and each band."""
        self._samplerate = samplerate
        bin_hz = samplerate / FFT_SIZE
        last = FFT_SIZE // 2

        edges = F_MIN * (F_MAX / F_MIN) ** (np.arange(SPECTRUM_SIZE + 1) / SPECTRUM_SIZE)
        lo, hi = edges[:-1], edges[1:]
        # Low end: a spectrum bin is narrower than one FFT bin -> interpolate at its centre.
        self._centers = np.clip((lo + hi) / 2 / bin_hz, 1, last)
        # High end: a spectrum bin spans many FFT bins -> take the loudest one.
        self._starts = np.clip(np.ceil(edges / bin_hz).astype(int), 1, last)
        self._use_max = (hi - lo) >= bin_hz
        self._bin_index = np.arange(last + 1)
        # Music has much less energy up high; tilt so the treble end isn't dead.
        self._tilt = (0.85 + 0.5 * np.arange(SPECTRUM_SIZE) / SPECTRUM_SIZE).astype(np.float32)

        self._band_bins = {}
        for name, (f_lo, f_hi) in BAND_RANGES.items():
            a = int(np.clip(round(f_lo / bin_hz), 1, last))
            b = int(np.clip(round(f_hi / bin_hz), 1, last))
            self._band_bins[name] = (a, max(a + 1, b))

    def update(self, dt):
        if self.source is None:
            return

        # 1. How loud is it overall? -> noise gate and automatic gain (see _update_levels).
        samples = self._ring.latest(FFT_SIZE)
        level_db = 10 * math.log10(float(np.mean(samples ** 2)) + 1e-20)
        boost_db = self._update_levels(dt, level_db)
        gate = self.gate

        # 2. FFT of the newest samples -> loudness per frequency bin, 0..1 (like AnalyserNode).
        x = samples * self._window
        magnitude = np.abs(np.fft.rfft(x)) / FFT_SIZE * 10 ** (boost_db / 20)
        # SMOOTHING is "per frame at 60 fps"; scale it by dt so it feels the same at any frame rate.
        keep = SMOOTHING ** (dt * 60)
        self._smoothed = keep * self._smoothed + (1 - keep) * magnitude
        db = 20 * np.log10(self._smoothed + 1e-12)
        f = np.clip((db - MIN_DB) / (MAX_DB - MIN_DB), 0, 1)

        # 3. Resample 2049 linear bins -> 256 log-spaced bins.
        interp = np.interp(self._centers, self._bin_index, f)
        maxes = np.maximum.reduceat(f, self._starts)[:-1]
        spec = np.where(self._use_max, maxes, interp) * self._tilt
        self.spectrum[:] = np.minimum(spec, 1) * gate

        # 4. Bands: average -> adaptive gain (divide by a decaying peak) -> attack/release.
        #    Dividing by the peak and boosting by 1.15 means the loud moments of any song hit 1.0;
        #    the power of 1.5 keeps quieter moments lower, so the loud ones stand out.
        attack = 1 - math.exp(-dt * 35)
        release = 1 - math.exp(-dt * 9)
        peak_decay = math.exp(-dt * 0.2)
        raw_bass = 0.0
        total = 0.0
        for name, (a, b) in self._band_bins.items():
            raw = float(f[a:b].mean())
            if name == "bass":
                raw_bass = raw
            self._peaks[name] = max(raw, self._peaks[name] * peak_decay, 0.2)
            norm = min(1.0, raw / self._peaks[name] * 1.15) ** 1.5 * gate
            cur = self.bands[name]
            self.bands[name] = cur + (norm - cur) * (attack if norm > cur else release)
            total += self.bands[name]
        self.bands["level"] = total / len(BAND_RANGES)

        # 5. Beat: bass jumps clearly above its recent average, with a cooldown.
        self._since_beat += dt
        self.beat = (
            raw_bass > self._bass_avg * 1.12 + 0.02 and raw_bass > 0.35 and self._since_beat > 0.28
            and gate > 0.5
        )
        if self.beat:
            self._since_beat = 0.0
            self.beat_pulse = 1.0
        else:
            self.beat_pulse *= math.exp(-dt * 5)
        self._bass_avg += (raw_bass - self._bass_avg) * (1 - math.exp(-dt * 3))

    def _update_levels(self, dt, level_db):
        """Update the noise gate and the automatic gain from the overall level; returns the boost in dB."""
        # Background level: follows quieter sound quickly, creeps up at 1 dB/s, capped. Digital
        # silence (a paused or silent source, below -90 dB) is skipped: it says nothing about the
        # room, and learning it would let the room's noise through once sound returns.
        if level_db > -90.0:
            if level_db < self._noise_db:
                self._noise_db += (level_db - self._noise_db) * (1 - math.exp(-dt * 4))
            else:
                self._noise_db = min(self._noise_db + dt * 1.0, level_db, NOISE_CAP_DB)

        # Gate: shut at the background level, fully open 6 dB above the margin. Opens fast, closes softly.
        opens_at = self._noise_db + GATE_MARGIN_DB
        target = min(1.0, max(0.0, (level_db - opens_at) / 6.0))
        rate = 40.0 if target > self.gate else 6.0
        self.gate += (target - self.gate) * (1 - math.exp(-dt * rate))

        # Loudness: jumps up with loud moments, sinks 2.5 dB/s in quiet ones. Learned only from
        # real sound, so silence between songs doesn't crank the gain up.
        if target > 0.5:
            if self._loudness_db is None or level_db > self._loudness_db:
                self._loudness_db = level_db if self._loudness_db is None else \
                    self._loudness_db + (level_db - self._loudness_db) * (1 - math.exp(-dt * 8))
            else:
                self._loudness_db = max(level_db, self._loudness_db - dt * 2.5)
        if self._loudness_db is None:
            return 0.0
        return min(MAX_BOOST_DB, max(0.0, TARGET_DB - self._loudness_db))
