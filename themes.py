"""Colour themes. Choose one at start-up, or press C while the visualizer runs to cycle through them:

    python main.py --theme ocean
    python main.py --theme ocean+slow      join themes with + to combine them (later ones win)

Every theme sets some of the four numbers of the cosine palette (shaders/common/palette.glsl):

    colour(t) = offset + amplitude * cos(frequency * (t + phase))

    phase      (r, g, b) shift for each channel; this picks the hues
    amplitude  how far colours swing away from grey; higher is more intense (0.5 = full range)
    frequency  how quickly colours change as t moves; lower gives slower, smoother transitions
    offset     the brightness the colours swing around

Anything a theme leaves out comes from DEFAULTS. To make your own theme, add a line to THEMES.
"""

DEFAULTS = {"phase": (0.1, 0.35, 0.6), "amplitude": 0.5, "frequency": 6.28318, "offset": 0.5}

THEMES = {
    "default":   {},
    "cyberpunk": {"phase": (0.85, 0.1, 0.55)},
    "ocean":     {"phase": (0.45, 0.55, 0.75)},
    "intense":   {"amplitude": 0.8},          # more intense colours
    "slow":      {"frequency": 3.14159},      # slower colour transitions
    # "mine":    {"phase": (0.0, 0.2, 0.4), "amplitude": 0.6},
}


def get(name):
    """'ocean' or 'ocean+slow' -> a complete theme dict with all four numbers."""
    theme = dict(DEFAULTS)
    for part in name.lower().split("+"):
        part = part.strip()
        if part not in THEMES:
            raise ValueError(f"unknown theme {part!r}; choose from: {', '.join(THEMES)}")
        theme.update(THEMES[part])
    return theme
