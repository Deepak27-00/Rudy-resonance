# Resonance — Python Audio Visualizer

![Resonance playing its built-in demo loop](docs/screenshots/demo.png)

<p align="center">
  <img src="docs/screenshots/theme-cyberpunk.png" width="49%" alt="Cyberpunk theme">
  <img src="docs/screenshots/theme-ocean.png" width="49%" alt="Ocean theme">
</p>
<p align="center"><sub><code>--theme cyberpunk</code> and <code>--theme ocean</code></sub></p>

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python main.py            # built-in demo; or pass a song, or --mic
```

Resonance is a real-time 3D music visualizer. It plays a song, listens to a microphone, or creates
its own demo music. It measures the sound and uses those measurements to animate a central orb, a
ring of bars, a particle galaxy, and beat shockwaves. When nothing is playing, or the microphone
hears only background noise, everything comes to rest; when sound arrives, it reacts at full
strength.

This guide is written for someone learning the project from scratch. It explains how to run it,
what each major library contributes, how the Python modules fit together, and how the GLSL shaders
are connected to the visual objects. You do not need to understand every graphics or audio detail
before running the program.

## 1. The big picture

The program repeatedly performs this loop:

```text
get sound → measure sound → update animation → draw objects → finish image → show frame
```

The sound callback and the graphics loop run on separate threads. The callback keeps audio moving
and places recent samples in a shared buffer. The graphics loop reads those samples, analyzes them,
and draws a new frame.

### Call flow: from launch to one rendered frame

```mermaid
flowchart TD
    A[Run main.py] --> B[Visualizer.__init__]
    B --> C[Create window, audio engine, camera and visuals]
    C --> D{Choose audio source}
    D -->|--mic| E[MicSource]
    D -->|file argument| F[BufferSource with decoded file]
    D -->|no source selected| G[BufferSource with demo from demo.py]
    E --> H[Audio callback writes samples]
    F --> H
    G --> H
    H --> I[RingBuffer]
    I --> J[on_render runs once per frame]
    J --> K[AudioEngine.update: FFT, bands and beat]
    K --> L[Upload spectrum texture; camera, orb and ring update]
    L --> M[Visuals issue draw calls]
    M --> N[Vertex and fragment shaders run on GPU]
    N --> O[HDR image texture]
    O --> P[Bloom and tone mapping]
    P --> Q[HUD meters]
    Q --> R[Window displays frame]
    R --> J
```

### System model: how sound controls the picture

```mermaid
flowchart LR
    A[Audio samples] --> B[FFT: strength by frequency]
    B --> C[Smoothing and frequency mapping]
    C --> D[Spectrum: 256 values]
    C --> E[Bands: bass / low-mid / mid / high / level]
    C --> F[Beat flag and fading beat pulse]
    D --> G[GPU spectrum texture]
    D --> H[SpectrumRing Python update]
    E --> I[Camera and orb updates]
    E --> J[Visual shader uniforms]
    F --> I
    F --> J
    G --> J
    H --> K[Bar instance buffer and shockwaves]
    I --> L[GPU draw calls]
    J --> L
    K --> L
    L --> M[HDR image]
    M --> N[Bloom / tone map / HUD]
    N --> O[Displayed frame]
```

The most useful mental model is **calculate → pass → use**. `audio.py` calculates the audio
measurements, `main.py` passes them along, and a visual class or shader uses them.

## 2. Run the program

These commands are for Windows PowerShell, opened in the `music-visualizer-py` folder.

### Install once

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

`venv` creates a project-specific Python environment. Installing packages into it keeps this
project's dependencies separate from other Python projects on your computer.

### Start it

```powershell
.venv\Scripts\python main.py
.venv\Scripts\python main.py "song.wav"
.venv\Scripts\python main.py --mic
.venv\Scripts\python main.py --theme cyberpunk
```

With no arguments, the program plays its synthesized demo. Give it a supported audio file path to
play that file, or use `--mic` to visualize the default microphone input. Buffer-based audio (files
and the demo) loops when it reaches the end. The exact formats available depend on the installed
`soundfile`/libsndfile build.

A browser version lives in `web/`. See `web/README.md` for how to run it.

`--theme` picks a colour theme from `themes.py` (`default`, `cyberpunk`, `ocean`, `intense`,
`slow`). Join themes with `+` to combine them, for example `--theme ocean+slow`. To make your own,
add a line to `THEMES` in `themes.py`.

### Controls

| Input | What it does |
| --- | --- |
| Space | Pause or resume audio |
| O | Open an audio file with the system file picker |
| M | Switch to the microphone |
| D | Switch to the built-in demo |
| Left / Right arrows | Seek backward or forward by 5 seconds when the source supports seeking |
| H | Hide or show the level meters |
| C | Switch to the next colour theme |
| F | Toggle fullscreen |
| Esc | Close the window |
| Mouse drag | Orbit the camera |
| Mouse wheel | Zoom in or out |
| Drag a file onto the window | Play the dropped file |

`main.py` also defines `--screenshot PNG` and `--frames N`. Together they draw a chosen number of
frames, save a PNG, and close. For example:

```powershell
.venv\Scripts\python main.py --screenshot frame.png --frames 240
```

These options are useful for capturing a repeatable still; they are not required for normal use.
`--screenshot` needs Pillow, which is not listed in `requirements.txt`; install it with
`.venv\Scripts\python -m pip install pillow` if it is missing.

## 3. Libraries and what they do

The dependency list is in `requirements.txt`.

| Library | Role in this project | Where to look |
| --- | --- | --- |
| Python standard library | Paths, math functions, threading locks, command-line support from the window framework, and file dialogs | `main.py`, `audio.py`, `render/` |
| NumPy | Audio sample arrays, FFT input/output, spectrum mapping, mesh construction, and particle data | `audio.py`, `demo.py`, `render/geometry.py`, `visuals/` |
| ModernGL | Creates OpenGL programs, textures, buffers, framebuffers, and draw calls from Python | `main.py`, `render/`, `visuals/` |
| moderngl-window | Opens the app window and calls lifecycle methods such as `on_render`, resize, keyboard, and mouse handlers | `main.py` |
| pyglet | Window backend used by moderngl-window; here it also exposes the OpenGL point-sprite switch | `main.py` |
| sounddevice | Reads from an audio input device and writes decoded audio to an output device using callbacks | `audio.py` |
| soundfile | Decodes audio files into NumPy sample arrays | `audio.py` |
| Pillow (`PIL`) | Converts the rendered framebuffer data into a PNG for `--screenshot` (optional; not in `requirements.txt`) | `main.py` |
| GLSL / OpenGL | GPU language and graphics API used to position vertices and calculate pixel colours | `shaders/` |

`math`, `pathlib`, and `threading` are included with Python, so they do not appear in
`requirements.txt`. `tkinter` is also part of many standard Python installations and provides the
open-file dialog.

### A few graphics terms

- **GPU:** the graphics processor. It is designed to process many vertices and pixels in parallel.
- **Buffer:** memory holding data the GPU needs, such as particle positions or mesh vertices.
- **VAO:** a description of how to read a buffer. For example, it tells OpenGL that groups of three
  numbers are positions.
- **Texture:** an image stored on the GPU. Here, one small texture stores the audio spectrum so
  shaders can sample it.
- **Framebuffer (FBO):** a drawing destination. The image is first drawn into an offscreen
  framebuffer, then processed and sent to the window framebuffer.
- **Uniform:** a per-draw value supplied by Python to a shader, such as `uBass`, `uHue`, or a camera
  matrix.
- **Instancing:** drawing the same mesh many times with different per-copy values. The spectrum
  ring draws one box mesh 96 times this way.

## 4. Project map

```text
main.py                  Window, input, setup, draw order, and once-per-frame coordinator
audio.py                 Audio sources, sample buffer, FFT, bands, beat detection
demo.py                  Synthesizes the built-in music loop
requirements.txt         Third-party Python dependencies
README.md                This learning guide
themes.py                Colour themes: the numbers for the cosine palette
web/                     Browser version (Three.js); see web/README.md
.gitignore               Ignores .venv/, __pycache__/, .ua/ and *.png (except docs/screenshots/)
docs/screenshots/        Images shown at the top of this README

visuals/                 The objects on screen
  orb.py                 Orb: the spectrum-displaced sphere core and wireframe shell
  ring.py                SpectrumRing: CPU animation and GPU data for 96 bars and beat shockwaves
  particles.py           Particles (9000-point galaxy) and Stars (distant background points)
  palette.py             CPU version of the colour palette used by ring.py; holds the active theme

render/
  shaders.py             Reads GLSL, expands includes, creates programs, sets uniforms
  geometry.py            Builds sphere, box, annulus, and fullscreen triangle vertex data
  camera.py              Matrix functions and interactive orbit camera
  target.py              The offscreen HDR image the visuals are drawn into (4x multisampled)
  bloom.py               Bright pass, multi-scale blur, composite, and tone mapping
  hud.py                 Four audio level meters

shaders/
  common/palette.glsl    Shared colour formula for GPU shaders
  common/noise.glsl      Smooth 3D noise used to make the orb surface irregular
  orb.vert               Orb core and shell: displaces sphere vertices
  orb_core.frag          Orb core colour and lighting
  orb_shell.frag         Orb wireframe glow
  particles.vert/.frag   Galaxy particles
  stars.vert/.frag       Background stars
  bars.vert/.frag        Spectrum ring bars (instanced)
  wave.vert/.frag        Beat shockwave rings
  fullscreen.vert        Fullscreen triangle for every post-processing pass
  bright.frag            Bloom: bright pass
  blur.frag              Bloom: one-direction blur
  composite.frag         Bloom: composite, tone map, sRGB
  hud.vert/.frag         Level meter rectangles
```

## 5. The Python program, in execution order

### 5.1 Startup and window — `main.py`

`Visualizer` subclasses `moderngl_window.WindowConfig`. That base class connects methods such as
`on_render()` and `on_key_event()` to the window's event loop.

Its important methods are:

- `add_arguments()` declares command-line options.
- `__init__()` creates the graphics context resources, audio engine, the `OrbitCamera`, the
  visuals (`Orb`, `Particles`, `Stars`, `SpectrumRing`), and render targets, then chooses the
  requested audio source.
- `_resize()` asks the HDR target and bloom to resize their offscreen images.
- `on_resize()` calls `_resize()` when the window size changes.
- `start()` attempts to start a source and reports failures without crashing the window.
- `_update_title()` shows the source name and pause state in the title bar.
- `on_render()` coordinates audio update, animation, drawing, bloom, HUD, and optional
  screenshot.
- `_draw_visuals()` issues the draw calls in the right order (see 5.5).
- `_save_screenshot()` reads the current window image and saves it using Pillow.
- `on_key_event()`, `on_mouse_drag_event()`, `on_mouse_scroll_event()`, and
  `on_files_dropped_event()` translate user input into audio and camera actions. Dragging orbits
  the camera; scrolling zooms it.
- `on_close()` closes the audio stream as the window exits.

Two helpers are outside the class: `enable_point_sprites()` handles a driver compatibility detail,
and `ask_for_audio_file()` opens the file picker.

### 5.2 Audio sources and analysis — `audio.py`

`RingBuffer` stores only the latest samples. A lock protects it because the audio callback writes
while the render thread reads. `latest(FFT_SIZE)` returns the most recent analysis window in time
order.

`BufferSource` is used for files and the demo. Its output callback copies the next samples to the
audio device, wraps its position at the end of the sample array to loop playback, and sends a mono
mix into the ring buffer. `seek()` changes its playback position.

`MicSource` reads the default input device and sends a copy of the microphone samples into the same
ring buffer. It does not send microphone audio to the speakers, which avoids feedback. Seeking has
no meaning for a live microphone.

`AudioEngine` owns the active source and analysis state. `play_file()`, `play_demo()`, and `use_mic()`
create a source; `_switch()` closes the previous source and clears old analysis samples. If the
sample rate changes, `_build_maps()` prepares how FFT bins map into spectrum bins and named bands.

In `update(dt)`:

1. The most recent 4096 samples are multiplied by a Blackman window.
2. `numpy.fft.rfft()` calculates the frequency magnitudes.
3. A smoothing step blends new magnitudes with the previous frame.
4. Magnitudes are converted to a 0-to-1 scale using decibels.
5. The 2049 one-sided FFT values are resampled into 256 logarithmically spaced spectrum values.
6. Values in bass, low-mid, mid, and high ranges are averaged, normalized against recent peaks,
   and smoothed with faster attack than release.
7. A beat is flagged when bass energy jumps above its running average and passes a cooldown.

Before the FFT, `_update_levels()` looks at the overall loudness of those samples:

- **Noise gate (`gate`, 0 to 1):** it learns the background level, such as a fan or the room heard
  through the microphone, and stays shut until the sound is `GATE_MARGIN_DB` louder than that.
  The spectrum and every band are multiplied by `gate`, so the visuals rest at zero in silence.
  The learned level is never assumed louder than `NOISE_CAP_DB`, so music always opens the gate.
- **Automatic gain:** a quiet source is turned up, by at most `MAX_BOOST_DB`, until its loud
  moments reach `TARGET_DB`. A quiet song then moves the visuals as much as a loud one. It is
  never turned down.

The FFT is computed once per rendered frame, not in the audio callback. This keeps the callback
light and makes it easier for the graphics loop to consume the latest analysis.

### 5.3 Synthesized demo — `demo.py`

`render_demo()` constructs the demo in memory at 44.1 kHz: an 8-bar Am - F - C - G loop at
118 BPM. It uses sine waves and sums harmonics to
make tones with richer timbres. Short exponential envelopes make drum and note sounds fade away.
The function schedules kick, snare, hats, bass, plucks, and chord pads on a grid, adds echo to the
plucks, mixes the result, and returns a stereo NumPy array. The demo then uses the same playback
path as a decoded file.

### 5.4 Visual objects — `visuals/`

Each visual class sets up GPU geometry/programs once, updates changing data, and has render methods
that issue draw calls.

- `Orb` makes a high-detail sphere for its core and a coarse sphere for the wireframe shell. Its
  `update()` advances rotation; `render_core()` and `render_shell()` select the appropriate
  shaders and sizes.
- `SpectrumRing` maps 96 positions around a circle to spectrum indices. `update()` smooths bar
  heights, calculates colours, writes per-bar instance data to a GPU buffer, and adds/removes beat
  waves. Render methods draw the bars and each active wave.
- `Particles` creates deterministic random data for 9000 particles. The data is static; the vertex
  shader animates the particles every frame. `Stars` similarly creates a fixed set of distant
  points.
- `palette()` computes CPU-side RGB values for the ring and waves. Its formula is mirrored in
  `common/palette.glsl` for shader-side colours.

### 5.5 Draw order — `main.py`

Each frame, `on_render()` advances the camera, calls `Orb.update(dt, audio.bands)` and
`SpectrumRing.update(dt, audio.spectrum, hue, audio)`, and adds the camera's matrices
(`uProjection` from `camera.projection(aspect)`, `uView` from `camera.view()`) to the shared
`frame` uniforms. `Particles` and `Stars` need no update: their shaders animate them.

`_draw_visuals()` then draws in two groups:

1. **Solid geometry**, with depth testing on: `Orb.render_core()` and
   `SpectrumRing.render_bars()`.
2. **Glowing parts**, with additive blending on and depth writes off: `Stars`, `Particles`,
   `Orb.render_shell()` and `SpectrumRing.render_waves()`. Their light adds up without them
   hiding one another, but they are still hidden behind the solid geometry.

### 5.6 Rendering helpers — `render/`

- `camera.py` defines perspective, look-at, and rotation matrices. `OrbitCamera` converts mouse
  input into orbit/zoom around the origin and gradually auto-rotates.
- `geometry.py` returns NumPy arrays for the sphere, unit box, flat ring, and fullscreen triangle.
  Those arrays become GPU buffers.
- `target.py` owns the offscreen HDR image. `begin()` clears it and switches on depth testing;
  drawing happens with 4x multisampling. `end()` resets the GPU state the drawing changed and
  resolves the samples into the texture that bloom reads.
- `shaders.py` reads source files from `shaders/`. GLSL does not have a built-in include mechanism
  in this project, so `load()` expands lines such as `#include "palette.glsl"`. `program()` links
  vertex and fragment shaders. `set_uniforms()` sends only uniforms used by the active program;
  it transposes NumPy matrices for OpenGL's expected layout.
- `hud.py` draws four small rectangles showing bass, low-mid, mid, and high levels after the main
  image has been tone-mapped.
- `bloom.py` owns the post-processing shaders and their textures/framebuffers. Its `render()` runs
  the bright extraction, horizontal/vertical blur at five resolutions, and final composite.

## 6. How `main.py` connects Python to the GPU

`on_render()` is the bridge between the audio engine and the render system:

1. `audio.update(dt)` refreshes `spectrum`, `bands`, `beat`, and `beat_pulse`.
2. `spectrum_tex.write(audio.spectrum.tobytes())` uploads the spectrum array to a 256-by-1 GPU
   texture. The vertex shaders sample this texture by frequency position.
3. The camera, orb and ring update their animation.
4. A `frame` dictionary is assembled with animation time, audio values, hue, screen size,
   texture unit, and the camera matrices. `set_uniforms()` later sends relevant entries to each
   shader.
5. The spectrum texture is bound to texture unit zero.
6. `HdrTarget.begin()` clears the offscreen image and `_draw_visuals()` draws into it (see 5.5
   for the draw order).
7. `HdrTarget.end()` copies (resolves) the multisampled framebuffer, if multisampling is active,
   to the ordinary image texture.
8. Bloom composites the result to the window framebuffer; the HUD is drawn over that result.

The window framework calls this function again for the next frame.

## 7. Why shaders exist and how they connect

Python is good at choosing data and coordinating objects. The GPU is good at applying the same
calculation to many vertices and pixels in parallel. Shaders let the program animate thousands of
points and shape sphere vertices without sending every updated position from Python every frame.

For each visual draw, its Python class selects a linked **program** (one vertex shader plus one
fragment shader), binds geometry buffers, sends uniforms, and asks ModernGL to render. The vertex
shader transforms each vertex/point and can pass values to the fragment shader. The fragment shader
uses those values to choose the output colour.

### Visual-to-shader map

| Python owner / render call | Vertex shader | Fragment shader | Purpose |
| --- | --- | --- | --- |
| `Orb.render_core()` | `orb.vert` | `orb_core.frag` | Spectrum-displaced, shaded orb |
| `Orb.render_shell()` | `orb.vert` | `orb_shell.frag` | Glowing wireframe around the orb |
| `Particles.render()` | `particles.vert` | `particles.frag` | Audio-reactive galaxy points |
| `Stars.render()` | `stars.vert` | `stars.frag` | Distant round stars |
| `SpectrumRing.render_bars()` | `bars.vert` | `bars.frag` | 96 coloured spectrum bars |
| `SpectrumRing.render_waves()` | `wave.vert` | `wave.frag` | Expanding beat shockwaves |
| `Bloom._pass()` bright extraction | `fullscreen.vert` | `bright.frag` | Keeps bright source pixels |
| `Bloom._pass()` blur | `fullscreen.vert` | `blur.frag` | Blurs a texture in one direction |
| `Bloom.render()` final composite | `fullscreen.vert` | `composite.frag` | Adds bloom, tone maps, converts to sRGB |
| `Hud.render()` | `hud.vert` | `hud.frag` | Draws the level meter rectangles |

The post-processing shaders use a fullscreen triangle rather than a 3D object. That triangle covers
the screen; the fragment shader runs once for each screen pixel and samples the input image.

### Orb example, end to end

1. `audio.py` calculates `bands["bass"]` and the `spectrum` array.
2. `main.py` puts bass in the frame data as `uBass` and uploads the spectrum as a texture.
3. `Orb.render_core()` selects the orb program and sends those values to it.
4. `orb.vert` samples the spectrum based on each sphere vertex's latitude. It combines that value
   with noise, `uBass`, other bands, and `uBeat` to move the vertex outward or inward.
5. `orb_core.frag` uses the displaced surface, lighting approximation, hue, and beat to choose the
   pixel colour.
6. The orb's bright rim contributes to the HDR image, and the bloom pass spreads some of that
   brightness into a glow.

The ring follows a slightly different route: `ring.py` samples the spectrum in Python, calculates
96 heights/colours, and uploads those as per-instance data. `bars.vert` places each repeated box on
the circle. Both routes are valid: shaders are useful for per-vertex work; Python is convenient for
small collections of values such as 96 bars.

## 8. What the post-processing does

The visuals are drawn into a floating-point HDR texture. HDR means a pixel can be brighter than
the normal 0-to-1 display range. That gives the bloom effect bright values to work with.

`Bloom.render()` performs these steps:

1. **Bright pass:** `bright.frag` dims pixels below a brightness threshold.
2. **Blur pyramid:** `blur.frag` blurs horizontally, then vertically. It repeats at progressively
   smaller texture sizes, creating both tight and broad glow.
3. **Composite:** `composite.frag` adds the blurred levels to the original image, applies an ACES
   filmic tone curve, then converts from linear colour to sRGB for the monitor.
4. **HUD:** `hud.py` draws the meters after tone mapping so they stay sharp.

## 9. Where to make common changes

| Goal | Start here |
| --- | --- |
| Change beat sensitivity or frequency bands | `audio.py`: constants and `AudioEngine.update()` |
| Visuals react to background noise, or miss quiet sound | `audio.py`: `NOISE_CAP_DB` and `GATE_MARGIN_DB` (higher = ignores more noise) |
| Quiet songs react too little or too much | `audio.py`: `TARGET_DB` and `MAX_BOOST_DB` |
| Make reactions stronger or calmer overall | `audio.py`: the `* 1.15) ** 1.5` line in `update()` (bigger first number = hits 1.0 sooner) |
| Change how the orb deforms | `shaders/orb.vert`: `disp` calculation |
| Change orb colour or lighting | `shaders/orb_core.frag` and `shaders/orb_shell.frag` |
| Change spectrum bar count/shape/response | `visuals/ring.py`, then `shaders/bars.vert` if placement changes |
| Change particle count or distribution | `visuals/particles.py` |
| Change overall palette | Add or edit a theme in `themes.py`; colour boost is `1.25` in `shaders/composite.frag` |
| Change glow threshold/strength | `render/bloom.py` and the `strength` argument in `main.py` |
| Change camera distance or mouse sensitivity | `render/camera.py` |
| Change the demo music | `demo.py` |
| Add a visual | Create its geometry/program/update/render code under `visuals/` and add its shaders; then create it in `Visualizer.__init__()`, update it in `on_render()`, and draw it in `_draw_visuals()` (solid or glowing group, see 5.5) |

When tuning a visual, change one link at a time: first verify the audio value changes, then check
that `main.py` passes it, then inspect the visual code and shader that consume it.

## 10. A friendly reading order

If you are new to the project, read it in this order:

1. This README's call-flow diagram and the `Visualizer` methods in `main.py`.
2. `audio.py`'s source classes, then the outputs of `AudioEngine.update()`.
3. `visuals/ring.py` and the matching `bars.vert` / `bars.frag` shaders. This is a relatively
   direct example of audio values becoming geometry.
4. `visuals/orb.py`, followed by `orb.vert` and `orb_core.frag`.
5. `visuals/particles.py`, then its particle shaders.
6. Section 5.5 of this guide and `_draw_visuals()` in `main.py`, to see how the visuals are
   drawn together.
7. `render/camera.py`, `render/shaders.py`, `render/geometry.py`, `render/target.py`, and
   `render/bloom.py` for the graphics infrastructure.
8. `demo.py` if you want to understand how the built-in audio is synthesized.

You can safely skim the matrix calculations and the detailed FFT math on a first pass. Focus on
what data enters a function, what it returns or changes, and which module uses that result next.

## 11. Troubleshooting

- **`ModuleNotFoundError: No module named 'PIL'` with `--screenshot`:** install Pillow; it is not
  in `requirements.txt`.
- **No sound or an audio-device error:** check the selected Windows input/output device and that
  another application is not holding it exclusively. For microphone mode, check OS microphone
  permissions.
- **A file fails to open:** check the path and whether the installed `soundfile` build supports that
  file's encoding. Try a WAV file as a basic check.
- **The window opens but particles look square or disappear:** point rendering depends on OpenGL
  driver behavior. `enable_point_sprites()` handles a compatibility case for some drivers.
- **The picture is solid white or flashes white:** a shader is producing huge or invalid values,
  and bloom spreads them over the whole screen. Render that shader on its own and print the range
  of each term.
- **Shader compile error:** confirm the named `.vert` and `.frag` files exist under `shaders/`, that
  their input/output names match, and that included files are in `shaders/common/`.
- **Import error after setup:** make sure the project virtual environment is active or call its
  Python executable as shown above, and reinstall from `requirements.txt` if needed.

## 12. Glossary

| Term | Plain-language meaning |
| --- | --- |
| Audio sample | One measured sound value at one instant |
| Sample rate | How many audio samples are recorded each second |
| FFT | A calculation that estimates how much of each frequency is in a short sound slice |
| Frequency band | A group of frequencies, such as bass or treble |
| Spectrum | A list of strengths across many frequency positions |
| Interpolation | Estimating a value between two known values |
| Uniform | A value Python sends to a shader for a draw |
| Vertex | A point that helps define a shape |
| Fragment | A candidate screen pixel produced while rasterizing a shape |
| Linear colour | Light-intensity values used for rendering calculations |
| sRGB | The display-oriented colour encoding used by ordinary monitors and image files |
| Tone mapping | Compressing HDR brightness into the range a display can show |
| Bloom | A glow produced by blurring and adding bright parts of the image |
| `dt` | Delta time: seconds elapsed since the previous rendered frame |


## License

MIT. See [LICENSE](LICENSE).
