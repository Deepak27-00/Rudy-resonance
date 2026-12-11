// Colour themes: the same presets as themes.py in the Python version.
//
// Choose one with ?theme=ocean in the URL (join themes with +, e.g. ?theme=ocean+slow), from the
// list on the start screen, or press C while it runs to cycle through them.
//
// Every theme sets some of the four numbers of the cosine palette (src/visuals/glsl.js):
//
//     colour(t) = offset + amplitude * cos(frequency * (t + phase))
//
//     phase      [r, g, b] shift for each channel; this picks the hues
//     amplitude  how far colours swing away from grey; higher is more intense (0.5 = full range)
//     frequency  how quickly colours change as t moves; lower gives slower, smoother transitions
//     offset     the brightness the colours swing around
//
// Anything a theme leaves out comes from DEFAULTS. To make your own theme, add a line to THEMES.

export const DEFAULTS = { phase: [0.1, 0.35, 0.6], amplitude: 0.5, frequency: 6.28318, offset: 0.5 };

export const THEMES = {
  default: {},
  cyberpunk: { phase: [0.85, 0.1, 0.55] },
  ocean: { phase: [0.45, 0.55, 0.75] },
  intense: { amplitude: 0.8 },        // more intense colours
  slow: { frequency: 3.14159 },       // slower colour transitions
  // mine: { phase: [0.0, 0.2, 0.4], amplitude: 0.6 },
};

/** 'ocean' or 'ocean+slow' -> a complete theme with all four numbers. Throws on an unknown name.
 *  A space works like + too, because a URL query turns ?theme=ocean+slow into "ocean slow". */
export function getTheme(name) {
  const theme = { ...DEFAULTS };
  for (const part of name.toLowerCase().split(/[+\s]+/).filter(Boolean)) {
    if (!Object.hasOwn(THEMES, part)) {
      throw new Error(`unknown theme "${part}"; choose from: ${Object.keys(THEMES).join(', ')}`);
    }
    Object.assign(theme, THEMES[part]);
  }
  return theme;
}
