# Resonance (browser version)

The browser version of the visualizer in the folder above: Three.js and the Web Audio API, with
no build step. It started as the earlier Three.js app and has been brought in line with the
Python version. It uses the same audio analysis, the same shader numbers, the same glow and
tone mapping, and the same colour themes.

## Run

ES modules have to be served over HTTP. Opening `index.html` as a file won't work:

```sh
cd web
python -m http.server 5173
```

Open http://localhost:5173, then choose an audio file, the microphone or the built-in demo. The
microphone only works on `localhost` or over HTTPS. Three.js loads from a CDN, so it needs an
internet connection.

## Options in the URL

| URL | What it does |
| --- | --- |
| `?theme=ocean` | Start with a colour theme: `default`, `cyberpunk`, `ocean`, `intense`, `slow` |
| `?theme=ocean+slow` | Combine themes (later ones win) |
| `?start=demo` | Skip the start screen and play the demo |
| `?start=mic` | Skip the start screen and listen to the microphone |

## Controls

| Key | Action |
| --- | --- |
| Space | Pause / resume |
| Left / Right | Seek 5 s (files only) |
| C | Next colour theme |
| O | Open a file |
| M | Microphone |
| D | Demo |
| H | Hide UI |
| F | Fullscreen |
| Drag / scroll | Orbit the camera / zoom |

## Files

- `src/themes.js`: the colour themes, the same as `themes.py`. Add your own here.
- `src/audio.js`: `AudioEngine`. The browser's `AnalyserNode` does the FFT with the same
  settings as `audio.py`. The rest follows `audio.py` step by step: log-spaced spectrum, bands,
  beat detection, noise gate and automatic gain.
- `src/bloom.js`: glow and tone mapping, ported from `render/bloom.py` and its shaders.
- `src/visuals/glsl.js`: the noise and the theme-driven colour palette, shared by all shaders.
- `src/visuals/orb.js`, `particles.js`, `ring.js`: the visuals, with the Python shaders' numbers.
- `src/demo.js`: a demo loop synthesized live. It is a different arrangement from `demo.py`,
  so the two demos don't look the same. To compare the two versions, play the same file in both.
- `src/main.js`: scene, camera, frame loop and UI.

## Differences from the Python version

- The shaders are written in Three.js's GLSL (inside the `.js` files), not loaded from
  `../shaders/`. A change to a Python shader has to be copied here by hand.
- The spectrum reaches the GPU as 8-bit values, so it can be filtered smoothly on every device.
- Devices that can't render to float textures fall back to 8-bit images, which gives a weaker
  glow.
- The demo is synthesized live, so it can't seek.
