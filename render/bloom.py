"""Bloom + tone mapping (replaces Three.js's UnrealBloomPass + OutputPass).

    image (HDR) -> bright pass (1/2 res) -> blur 1/2 -> blur 1/4 -> ... -> blur 1/32
    screen  <-  sRGB <- ACES tone map <- image + strength * (weighted sum of all blur levels)

Each smaller level is blurred from the one before it, so the glow gets wider at each step
without needing a huge blur kernel.
"""

import moderngl

from .geometry import fullscreen_triangle
from .shaders import program, set_uniforms

LEVELS = 5
FACTORS = [1.0, 0.8, 0.6, 0.4, 0.2]   # weight of each level, as in UnrealBloomPass


class Bloom:
    def __init__(self, ctx):
        self.ctx = ctx
        self.bright = program(ctx, "fullscreen.vert", "bright.frag")
        self.blur = program(ctx, "fullscreen.vert", "blur.frag")
        self.composite = program(ctx, "fullscreen.vert", "composite.frag")
        vbo = ctx.buffer(fullscreen_triangle().tobytes())
        self.vaos = {p: ctx.vertex_array(p, [(vbo, "2f", "in_position")]) for p in (self.bright, self.blur, self.composite)}
        self.levels = []

    def resize(self, size):
        for level in self.levels:
            for obj in level.values():
                obj.release()
        self.levels = []
        w, h = size
        for i in range(LEVELS):
            lw, lh = max(1, w >> (i + 1)), max(1, h >> (i + 1))
            level = {}
            for name in ("a", "b"):          # ping-pong pair: horizontal blur a->b, vertical b->a
                tex = self.ctx.texture((lw, lh), 4, dtype="f2")
                tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
                tex.repeat_x = tex.repeat_y = False
                level[name] = tex
                level[name + "_fbo"] = self.ctx.framebuffer([tex])
            self.levels.append(level)

    def _pass(self, prog, src, dst_fbo, **uniforms):
        dst_fbo.use()
        src.use(location=0)
        set_uniforms(prog, {"uInput": 0, **uniforms})
        self.vaos[prog].render(moderngl.TRIANGLES)

    def render(self, image_tex, screen_fbo, strength, radius=0.6, threshold=0.2):
        # 1. keep only bright pixels (written at half resolution)
        self._pass(self.bright, image_tex, self.levels[0]["a_fbo"], uThreshold=threshold)

        # 2. blur each level, each one starting from the previous (larger) level
        src = self.levels[0]["a"]
        for level in self.levels:
            texel = (1.0 / level["a"].width, 1.0 / level["a"].height)
            self._pass(self.blur, src, level["b_fbo"], uDirection=(texel[0], 0.0))
            self._pass(self.blur, level["b"], level["a_fbo"], uDirection=(0.0, texel[1]))
            src = level["a"]

        # 3. image + bloom -> tone map -> screen
        screen_fbo.use()
        image_tex.use(location=0)
        for i, level in enumerate(self.levels):
            level["a"].use(location=1 + i)
        weights = [f + (1.2 - f - f) * radius for f in FACTORS]   # mix(f, 1.2 - f, radius)
        set_uniforms(self.composite, {
            "uImage": 0,
            **{f"uBloom{i}": 1 + i for i in range(LEVELS)},
            "uWeights": tuple(w * strength for w in weights),
        })
        self.vaos[self.composite].render(moderngl.TRIANGLES)
