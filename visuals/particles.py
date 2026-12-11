"""The particle galaxy (radius = frequency) and the distant background stars."""

import moderngl
import numpy as np

from render.shaders import program, set_uniforms

COUNT = 9000


class Particles:
    def __init__(self, ctx, seed=1):
        rng = np.random.default_rng(seed)
        band = rng.random(COUNT)                                         # 0 = bass ... 1 = treble
        radius = 3.0 + band * 7.0 + (rng.random(COUNT) - 0.5) * 0.6     # so inner rings are bass
        angle = rng.random(COUNT) * 2 * np.pi
        gaussian = (rng.random(COUNT) + rng.random(COUNT) + rng.random(COUNT) - 1.5) / 1.5
        height = gaussian * (0.08 + band * 0.35)
        seed_ = rng.random(COUNT)

        # One row per particle: radius, angle, height, band, seed. Fixed forever; the GPU animates them.
        data = np.column_stack([radius, angle, height, band, seed_]).astype(np.float32)
        self.prog = program(ctx, "particles.vert", "particles.frag")
        self.vao = ctx.vertex_array(
            self.prog,
            [(ctx.buffer(data.tobytes()), "1f 1f 1f 1f 1f", "in_radius", "in_angle", "in_height", "in_band", "in_seed")],
        )

    def render(self, frame):
        set_uniforms(self.prog, frame)
        self.vao.render(moderngl.POINTS)


class Stars:
    def __init__(self, ctx, count=1500, seed=2):
        rng = np.random.default_rng(seed)
        directions = rng.normal(size=(count, 3))
        directions /= np.linalg.norm(directions, axis=1, keepdims=True)
        positions = directions * rng.uniform(40, 90, size=(count, 1))
        self.prog = program(ctx, "stars.vert", "stars.frag")
        self.vao = ctx.vertex_array(
            self.prog, [(ctx.buffer(positions.astype(np.float32).tobytes()), "3f", "in_position")]
        )

    def render(self, frame):
        set_uniforms(self.prog, frame)
        self.vao.render(moderngl.POINTS)
