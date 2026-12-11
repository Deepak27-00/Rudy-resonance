"""Four small level meters (bass / low-mid / mid / high) in the bottom-left corner."""

import moderngl
import numpy as np

from .shaders import program, set_uniforms

ACCENT = (0.608, 0.482, 1.0)   # #9b7bff, drawn after tone mapping so it's already sRGB


class Hud:
    def __init__(self, ctx):
        self.ctx = ctx
        self.prog = program(ctx, "hud.vert", "hud.frag")
        quad = np.array([(0, 0), (1, 0), (0, 1), (1, 1)], dtype=np.float32)
        self.vao = ctx.vertex_array(self.prog, [(ctx.buffer(quad.tobytes()), "2f", "in_position")])

    def render(self, fbo, levels, size, scale=1.0):
        w, h = size
        bar_w, gap, bar_h, margin = 6 * scale, 4 * scale, 34 * scale, 16 * scale
        fbo.use()
        self.ctx.enable(moderngl.BLEND)
        self.ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA
        for i, v in enumerate(levels):
            x = margin + i * (bar_w + gap)
            height = bar_h * (0.03 + 0.97 * v)
            # pixels -> normalised device coordinates (-1..1)
            rect = (x / w * 2 - 1, margin / h * 2 - 1, bar_w / w * 2, height / h * 2)
            set_uniforms(self.prog, {"uRect": rect, "uColor": (*ACCENT, 0.85)})
            self.vao.render(moderngl.TRIANGLE_STRIP)
        self.ctx.disable(moderngl.BLEND)
