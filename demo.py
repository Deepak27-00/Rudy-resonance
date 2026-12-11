"""A short synthesized loop (Am - F - C - G at 118 BPM) so the visualizer works without a file.

Rendered once into a numpy array at startup, then played like any other file.
No filters are needed: "filter sweeps" are faked by fading upper harmonics faster.
"""

import numpy as np

SR = 44100
BPM = 118
STEP = 60 / BPM / 4          # one 16th note, in seconds
BARS = 8

CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]   # MIDI notes
ROOTS = [33, 29, 36, 31]
BASS_STEPS = {0, 3, 6, 8, 10, 11, 14}
ARP = [0, 1, 2, 1, 2, 0, 1, 2, 0, 2, 1, 0, 1, 2, 0, 1]

_rng = np.random.default_rng(7)


def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def _t(duration):
    return np.arange(int(duration * SR)) / SR


def _declick(t, attack=0.003):
    return np.minimum(t / attack, 1.0)


def _sweep(f_start, f_end, t, duration):
    """Sine with an exponential pitch glide; returns the waveform."""
    freq = f_start * (f_end / f_start) ** np.minimum(t / duration, 1.0)
    return np.sin(2 * np.pi * np.cumsum(freq) / SR)


def _harmonics(freq, t, count, fade, odd_only=False):
    """Additive saw (or square) wave. Higher harmonics die faster -> sounds like a closing filter."""
    out = np.zeros_like(t)
    for k in range(1, count + 1):
        if odd_only and k % 2 == 0:
            continue
        if freq * k > SR / 2:
            break
        out += np.sin(2 * np.pi * freq * k * t) / k * np.exp(-t * fade * (k - 1))
    return out


def kick():
    t = _t(0.5)
    return _sweep(160, 42, t, 0.13) * np.exp(-t / 0.05) * _declick(t)


def snare():
    t = _t(0.25)
    noise = np.diff(_rng.uniform(-1, 1, len(t) + 1))            # first difference = crude high-pass
    tone = _sweep(220, 160, t, 0.08)
    return noise * np.exp(-t / 0.025) * 0.45 + tone * np.exp(-t / 0.012) * 0.3


def hat(open_):
    t = _t(0.25 if open_ else 0.06)
    noise = np.diff(_rng.uniform(-1, 1, len(t) + 2), 2) / 4      # second difference = strong high-pass
    return noise * np.exp(-t / (0.03 if open_ else 0.006)) * (0.5 if open_ else 0.35)


def bass(m):
    t = _t(0.3)
    return _harmonics(mtof(m), t, 14, 20) * np.exp(-t / 0.06) * _declick(t) * 0.32


def pluck(m):
    t = _t(0.3)
    return _harmonics(mtof(m), t, 11, 25, odd_only=True) * np.exp(-t / 0.035) * _declick(t) * 0.1


def pad(chord, duration):
    t = _t(duration)
    env = np.minimum(t / 0.6, 1) * np.clip((duration - t) / 0.4, 0, 1)
    out = np.zeros_like(t)
    for m in chord:
        for cents in (-8, 8):
            f = mtof(m) * 2 ** (cents / 1200)
            out += _harmonics(f, t, max(1, int(1100 // f)), 0)   # harmonics only up to ~1.1 kHz
    return out * env * 0.035


def render_demo():
    """Return (samples, samplerate); samples has shape (frames, 2), float32, loops seamlessly."""
    length = int(BARS * 16 * STEP * SR)
    dry = np.zeros(length + SR)          # an extra second for tails, folded back to the start below
    arp = np.zeros_like(dry)

    def add(buf, sig, t):
        i = int(t * SR)
        buf[i : i + len(sig)] += sig[: len(buf) - i]

    for i in range(BARS * 16):
        s, bar = i % 16, i // 16
        ch = bar % 4
        t = i * STEP
        if s % 4 == 0:
            add(dry, kick(), t)
        if s in (4, 12):
            add(dry, snare(), t)
        if s % 4 == 2:
            add(dry, hat(True), t)
        elif s % 2 == 1:
            add(dry, hat(False), t)
        if s in BASS_STEPS:
            add(dry, bass(ROOTS[ch] + (12 if s == 14 else 0)), t)
        if bar % 8 >= 2:
            add(arp, pluck(CHORDS[ch][ARP[s]] + 12), t)
        if s == 0:
            add(dry, pad(CHORDS[ch], STEP * 16), t)

    # Echo on the arp: repeats every 3 sixteenths, each 38% quieter.
    delay = int(STEP * 3 * SR)
    wet = np.zeros_like(arp)
    for n in range(1, 7):
        wet[n * delay :] += arp[: len(arp) - n * delay] * 0.35 * 0.38 ** (n - 1)

    mix = dry + arp + wet
    mix[:SR] += mix[length : length + SR]   # wrap tails around so the loop point is seamless
    mix = np.tanh(mix[:length] * 1.2) * 0.8  # soft clip, acts like a gentle compressor
    return np.column_stack([mix, mix]).astype(np.float32), SR
