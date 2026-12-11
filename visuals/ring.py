"""A circle of spectrum bars under the orb, plus shockwave rings that fire on each beat.

This is the one visual animated on the CPU (with numpy): 96 bars are cheap,
and the result is uploaded as one small instance buffer per frame.
"""

import math

import moderngl
import numpy as np

from render.geometry import annulus, box_bottom_origin
from render.shaders import program, set_uniforms
from visuals.palette import palette

BARS = 96
RADIUS = 2.7
FLOOR_Y = -2.6
WAVES = 5
WAVE_LIFETIME = 1.4


class SpectrumRing:
    def __init__(self, ctx, spectrum_size):
        self.ctx = ctx

        # Mirror around the circle so it's continuous: bass at front and back, treble at the sides.
        self.t = np.abs(np.arange(BARS) / BARS * 2 - 1).astype(np.float32)
        self.spec_index = np.minimum(spectrum_size - 1, ((0.02 + self.t * 0.9) * spectrum_size).astype(int))
        self.angles = (np.arange(BARS) / BARS * 2 * np.pi).astype(np.float32)
        self.heights = np.full(BARS, 0.04, np.float32)

        self.bar_prog = program(ctx, "bars.vert", "bars.frag")
        self.instances = ctx.buffer(reserve=BARS * 5 * 4)      # angle, height, r, g, b per bar
        self.bar_vao = ctx.vertex_array(
            self.bar_prog,
            [
                (ctx.buffer(box_bottom_origin().tobytes()), "3f", "in_position"),
                (self.instances, "1f 1f 3f/i", "in_angle", "in_height", "in_color"),   # /i = per instance
            ],
        )

        self.wave_prog = program(ctx, "wave.vert", "wave.frag")
        self.wave_vao = ctx.vertex_array(
            self.wave_prog, [(ctx.buffer(annulus(0.985, 1.0, 128).tobytes()), "3f", "in_position")]
        )
        self.waves = []          # list of [age, strength]
        self.wave_color = (1.0, 1.0, 1.0)

    def update(self, dt, spectrum, hue, audio):
        v = spectrum[self.spec_index]
        target = 0.04 + v ** 1.5 * 2.8
        up, down = 1 - math.exp(-dt * 40), 1 - math.exp(-dt * 8)    # rise fast, fall slowly
        self.heights += (target - self.heights) * np.where(target > self.heights, up, down)

        colors = palette(hue + self.t * 1.0) * (0.2 + v * 1.3)[:, None]
        data = np.column_stack([self.angles, self.heights, colors]).astype(np.float32)
        self.instances.write(data.tobytes())

        if audio.beat:
            if len(self.waves) >= WAVES:
                self.waves.pop(0)
            self.waves.append([0.0, 0.6 + audio.bands["bass"] * 1.0])
        for w in self.waves:
            w[0] += dt
        self.waves = [w for w in self.waves if w[0] < WAVE_LIFETIME]
        self.wave_color = tuple(palette(hue + 0.25).tolist())

    def render_bars(self, frame):
        set_uniforms(self.bar_prog, {**frame, "uRingRadius": RADIUS, "uFloorY": FLOOR_Y})
        self.bar_vao.render(moderngl.TRIANGLES, instances=BARS)

    def render_waves(self, frame):
        for age, strength in self.waves:
            p = age / WAVE_LIFETIME
            set_uniforms(self.wave_prog, {
                **frame,
                "uScale": RADIUS + (1 - (1 - p) ** 3) * 9,       # fast at first, then easing out
                "uFloorY": FLOOR_Y,
                "uColor": self.wave_color,
                "uOpacity": (1 - p) ** 2 * strength,
            })
            self.wave_vao.render(moderngl.TRIANGLE_STRIP)
