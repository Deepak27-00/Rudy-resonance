"""The cosine palette from shaders/common/palette.glsl, on the CPU (for the ring bars and waves).

The palette's numbers come from the active colour theme (themes.py). use() changes the theme;
uniforms() hands the same numbers to the shaders, so CPU and GPU colours always match.
"""

import numpy as np

import themes

_theme = themes.get("default")


def use(theme):
    """Make `theme` (a dict from themes.get()) the active one."""
    global _theme
    _theme = dict(theme)


def uniforms():
    """The active theme as shader uniforms, for every shader that includes palette.glsl."""
    return {
        "uPalPhase": tuple(float(x) for x in _theme["phase"]),
        "uPalAmplitude": float(_theme["amplitude"]),
        "uPalFrequency": float(_theme["frequency"]),
        "uPalOffset": float(_theme["offset"]),
    }


def period():
    """How far t can move before the colours repeat (1.0 for the default frequency of 2π)."""
    return 6.28318 / _theme["frequency"]


def palette(t, phase=None, amplitude=None, frequency=None, offset=None):
    """t: a float or an array of floats -> RGB with shape (..., 3), in linear colour.

    Keyword arguments override the active theme for this one call, e.g. palette(t, amplitude=0.8).
    """
    phase = np.asarray(_theme["phase"] if phase is None else phase, dtype=np.float32)
    amplitude = _theme["amplitude"] if amplitude is None else amplitude
    frequency = _theme["frequency"] if frequency is None else frequency
    offset = _theme["offset"] if offset is None else offset
    t = np.asarray(t, dtype=np.float32)[..., None]
    # Clamp at 0: an amplitude above 0.5 would otherwise produce negative light.
    return np.maximum(offset + amplitude * np.cos(frequency * (t + phase)), 0.0)
