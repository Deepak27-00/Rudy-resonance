"""Resonance - an audio-reactive 3D music visualizer (Python + ModernGL).

Usage:
    python main.py                  plays the built-in demo loop
    python main.py song.mp3         plays an audio file (mp3, wav, flac, ogg, aiff)
    python main.py --mic            listens to the microphone
    python main.py --theme ocean    picks a colour theme (see themes.py)

Keys:
    Space  pause / resume          O  open a file          M  microphone      D  demo loop
    Left / Right  seek 5 s         H  hide meters          F  fullscreen      Esc  quit
    C  next colour theme
    Mouse: drag to orbit, scroll to zoom. You can also drop an audio file onto the window.

Every frame (on_render):
    audio.update()  ->  numbers (spectrum, bands, beat)
    -> camera, orb and ring update their animation
    -> shared uniforms + spectrum texture  ->  draw the visuals into an HDR image
    -> bloom + tone mapping  ->  screen
"""

import moderngl
import moderngl_window as mglw

import themes
from audio import AudioEngine, SPECTRUM_SIZE
from render.bloom import Bloom
from render.camera import OrbitCamera
from render.hud import Hud
from render.target import HdrTarget
from visuals import palette
from visuals.orb import Orb
from visuals.particles import Particles, Stars
from visuals.ring import SpectrumRing

BACKGROUND = (0.0015, 0.0012, 0.0033)    # #05040a in linear colour
AUDIO_TYPES = "*.mp3 *.wav *.flac *.ogg *.oga *.opus *.aiff *.aif"
CONTROLS = """Controls:
  Space  pause / resume     O  open a file     M  microphone     D  demo loop
  Left / Right  seek 5 s    H  hide meters     F  fullscreen     Esc  quit
  C  next colour theme
  Drag to orbit, scroll to zoom, or drop an audio file onto the window."""


def enable_point_sprites():
    """Some drivers (e.g. AMD on Windows) hand out a 'compatibility' OpenGL context even when a
    modern one is requested. There, round particles need GL_POINT_SPRITE switched on, or
    gl_PointCoord is undefined and every particle gets discarded. moderngl doesn't expose this
    switch, so call OpenGL directly. On a modern context the call is invalid but harmless:
    glGetError() clears the error it leaves behind."""
    from pyglet import gl

    GL_POINT_SPRITE = 0x8861
    gl.glEnable(GL_POINT_SPRITE)
    gl.glGetError()


def ask_for_audio_file():
    """Show the normal Windows 'open file' dialog; returns a path or None."""
    import tkinter as tk
    from tkinter import filedialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    path = filedialog.askopenfilename(
        title="Choose an audio file", filetypes=[("Audio files", AUDIO_TYPES), ("All files", "*.*")]
    )
    root.destroy()
    return path or None


class Visualizer(mglw.WindowConfig):
    title = "Resonance"
    gl_version = (3, 3)
    window_size = (1280, 720)
    aspect_ratio = None          # follow the window's shape when resized
    resizable = True
    vsync = True

    @classmethod
    def add_arguments(cls, parser):
        parser.add_argument("file", nargs="?", help="audio file to play")
        parser.add_argument("--mic", action="store_true", help="use the microphone")
        parser.add_argument("--theme", default="default",
                            help=f"colour theme: {', '.join(themes.THEMES)} (combine with +, e.g. ocean+slow)")
        parser.add_argument("--screenshot", metavar="PNG", help="(testing) save a frame and quit")
        parser.add_argument("--frames", type=int, default=240, help="(testing) frames before --screenshot")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.wnd.fullscreen_key = self.wnd.keys.F
        ctx = self.ctx
        enable_point_sprites()

        self.audio = AudioEngine()
        # The spectrum lives on the GPU as a 256x1 texture that every shader can sample.
        self.spectrum_tex = ctx.texture((SPECTRUM_SIZE, 1), 1, dtype="f4")
        self.spectrum_tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
        self.spectrum_tex.repeat_x = self.spectrum_tex.repeat_y = False

        self.camera = OrbitCamera()
        self.orb = Orb(ctx)
        self.particles = Particles(ctx)
        self.stars = Stars(ctx)
        self.ring = SpectrumRing(ctx, SPECTRUM_SIZE)

        self.target = HdrTarget(ctx)
        self.bloom = Bloom(ctx)
        self.hud = Hud(ctx)

        self.size = None
        self._resize(self.wnd.buffer_size)

        self.hue = 0.62
        self.flow = 0.0
        self.show_hud = True
        self.frame_count = 0

        args = self.argv
        self.theme_name = args.theme
        try:
            palette.use(themes.get(args.theme))
        except ValueError as err:
            print(f"{err} - using the default theme")
            self.theme_name = "default"

        if args.mic:
            self.start(self.audio.use_mic)
        elif args.file:
            self.start(lambda: self.audio.play_file(args.file))
        if self.audio.source is None:
            self.start(self.audio.play_demo)
        print(CONTROLS)

    # ---------- render targets ----------

    def _resize(self, size):
        size = (max(1, size[0]), max(1, size[1]))
        if size == self.size:
            return
        self.size = size
        self.target.resize(size)
        self.bloom.resize(size)

    def on_resize(self, width, height):
        self._resize(self.wnd.buffer_size)

    # ---------- audio sources ----------

    def start(self, start_source):
        try:
            start_source()
        except Exception as err:          # bad file, no microphone, etc.
            print(f"Could not start audio: {err}")
        self._update_title()

    def _update_title(self):
        label = self.audio.label or "no audio"
        self.wnd.title = f"Resonance — {label}" + ("  (paused)" if self.audio.paused else "")

    # ---------- frame loop ----------

    def on_render(self, time, frame_time):
        dt = min(frame_time, 0.1)
        audio = self.audio
        audio.update(dt)
        self.spectrum_tex.write(audio.spectrum.tobytes())

        b = audio.bands
        beat = audio.beat_pulse
        # "Flow" is time that runs faster when the music is louder. Accumulating it (instead of
        # computing time * speed) means speed changes never make anything jump.
        self.flow += dt * (0.3 + b["level"] * 2.4)
        # Wrap at the palette's period (1.0 by default) so the colours never jump.
        self.hue = (self.hue + dt * (0.015 + b["level"] * 0.06) + (0.06 if audio.beat else 0)) % palette.period()

        self.camera.update(dt)
        self.orb.update(dt, b)
        self.ring.update(dt, audio.spectrum, self.hue, audio)

        w, h = self.size
        # Values every shader may use; each shader picks the ones it declares.
        frame = {
            "uTime": time,
            "uFlow": self.flow,
            "uBass": b["bass"],
            "uMid": b["mid"],
            "uHigh": b["high"],
            "uLevel": b["level"],
            "uBeat": beat,
            "uHue": self.hue,
            "uSpectrum": 0,                 # texture unit 0
            "uPointScale": h / 800.0,       # keeps point sizes consistent at any resolution
            "uResolution": (float(w), float(h)),
            "uProjection": self.camera.projection(w / h),
            "uView": self.camera.view(),
            **palette.uniforms(),           # the colour theme, for shaders that include palette.glsl
        }
        self.spectrum_tex.use(location=0)

        self.target.begin(BACKGROUND)
        self._draw_visuals(frame)
        image = self.target.end()

        strength = 0.16 + b["bass"] * 0.26 + beat * 0.3
        self.bloom.render(image, self.wnd.fbo, strength=strength)
        if self.show_hud:
            self.hud.render(self.wnd.fbo, [b["bass"], b["low_mid"], b["mid"], b["high"]], self.size, h / 720)

        self.frame_count += 1
        if self.argv.screenshot and self.frame_count == self.argv.frames:
            self._save_screenshot(self.argv.screenshot)
            self.wnd.close()

    def _draw_visuals(self, frame):
        # Solid geometry first, with depth testing, so it hides what is behind it.
        self.orb.render_core(frame)
        self.ring.render_bars(frame)
        # Then the glowing parts: additive blending with depth writes off, so their light adds up
        # without them hiding one another (they are still hidden behind the solid geometry).
        ctx = self.ctx
        ctx.enable(moderngl.BLEND)
        ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE
        self.target.framebuffer.depth_mask = False
        self.stars.render(frame)
        self.particles.render(frame)
        self.orb.render_shell(frame)
        self.ring.render_waves(frame)

    def _save_screenshot(self, path):
        from PIL import Image

        w, h = self.wnd.buffer_size
        data = self.wnd.fbo.read(components=3)
        Image.frombytes("RGB", (w, h), data).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(path)
        print(f"Saved {path}")

    # ---------- input ----------

    def on_key_event(self, key, action, modifiers):
        keys = self.wnd.keys
        if action != keys.ACTION_PRESS:
            return
        if key == keys.SPACE:
            self.audio.toggle_pause()
            self._update_title()
        elif key == keys.H:
            self.show_hud = not self.show_hud
            self.wnd.cursor = self.show_hud
        elif key == keys.O:
            path = ask_for_audio_file()
            if path:
                self.start(lambda: self.audio.play_file(path))
        elif key == keys.M:
            self.start(self.audio.use_mic)
        elif key == keys.D:
            self.start(self.audio.play_demo)
        elif key == keys.C:
            self._next_theme()
        elif key == keys.LEFT:
            self.audio.seek(-5)
        elif key == keys.RIGHT:
            self.audio.seek(5)

    def _next_theme(self):
        names = list(themes.THEMES)
        current = names.index(self.theme_name) if self.theme_name in names else -1
        self.theme_name = names[(current + 1) % len(names)]
        palette.use(themes.get(self.theme_name))
        self.hue %= palette.period()
        print(f"Colour theme: {self.theme_name}")

    def on_mouse_drag_event(self, x, y, dx, dy):
        self.camera.drag(dx, dy)

    def on_mouse_scroll_event(self, x_offset, y_offset):
        self.camera.zoom(y_offset)

    def on_files_dropped_event(self, x, y, paths):
        if paths:
            self.start(lambda: self.audio.play_file(paths[0]))

    def on_close(self):
        self.audio.close()


if __name__ == "__main__":
    mglw.run_window_config(Visualizer)
