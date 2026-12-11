"""The central orb: a solid, spectrum-displaced sphere plus a glowing wireframe shell.

Both use shaders/orb.vert; only the fragment shader (colouring) differs.
"""

import moderngl

from render.camera import rotation_x, rotation_y
from render.geometry import icosphere
from render.shaders import program, set_uniforms


class Orb:
    def __init__(self, ctx):
        self.ctx = ctx
        self.core_prog = program(ctx, "orb.vert", "orb_core.frag")
        self.shell_prog = program(ctx, "orb.vert", "orb_shell.frag")
        self.core_vao = self._mesh(self.core_prog, detail=48)    # ~48k triangles
        self.shell_vao = self._mesh(self.shell_prog, detail=10)  # coarse, drawn as wireframe
        self.spin = 0.0
        self.shell_tilt = 0.0

    def _mesh(self, prog, detail):
        verts, tris = icosphere(detail)
        return self.ctx.vertex_array(
            prog,
            [(self.ctx.buffer(verts.tobytes()), "3f", "in_position")],
            index_buffer=self.ctx.buffer(tris.tobytes()),
            index_element_size=4,
        )

    def update(self, dt, bands): #audio reactive parameters ; bands determine the audio frequency bands (low, mid, high) for the visualizer
        self.spin += dt * (0.08 + bands["mid"] * 1.0)
        self.shell_tilt += dt * (0.03 + bands["high"] * 0.2)

    def render_core(self, frame):
        set_uniforms(self.core_prog, {**frame, "uModel": rotation_y(self.spin), "uRadius": 1.6, "uAmount": 1.0})
        self.core_vao.render(moderngl.TRIANGLES)

    def render_shell(self, frame):
        model = rotation_y(self.spin) @ rotation_x(self.shell_tilt)
        set_uniforms(self.shell_prog, {**frame, "uModel": model, "uRadius": 2.5, "uAmount": 1.4})
        self.ctx.wireframe = True
        self.shell_vao.render(moderngl.TRIANGLES)
        self.ctx.wireframe = False
