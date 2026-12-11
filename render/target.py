"""The off-screen image the visuals are drawn into, before bloom and the screen.

The image is HDR (16-bit float) so colours can exceed 1.0 before bloom and tone mapping.
Drawing happens with 4x multisampling to smooth edges, then the samples are resolved into it.
"""

import moderngl


class HdrTarget:
    def __init__(self, ctx):
        self.ctx = ctx
        self.size = None
        self._objects = []

    def resize(self, size):
        size = (max(1, size[0]), max(1, size[1]))
        if size == self.size:
            return
        for obj in self._objects:
            obj.release()
        self._objects = []
        self.size = size

        self.texture = self.ctx.texture(size, 4, dtype="f2")
        self.texture.repeat_x = self.texture.repeat_y = False
        depth = self.ctx.depth_renderbuffer(size)
        self.fbo = self.ctx.framebuffer([self.texture], depth)
        self._objects += [self.texture, depth, self.fbo]

        self.msaa = None
        samples = min(4, self.ctx.max_samples)
        if samples > 1:
            color = self.ctx.renderbuffer(size, 4, samples=samples, dtype="f2")
            depth = self.ctx.depth_renderbuffer(size, samples=samples)
            self.msaa = self.ctx.framebuffer([color], depth)
            self._objects += [color, depth, self.msaa]

    @property
    def framebuffer(self):
        """The framebuffer draw calls go to: the multisampled one when available."""
        return self.msaa or self.fbo

    def begin(self, background):
        """Clear the image and switch on depth testing; draw calls after this land in the image."""
        self.framebuffer.use()
        self.framebuffer.clear(*background, 1.0, depth=1.0)
        self.ctx.enable(moderngl.DEPTH_TEST | moderngl.PROGRAM_POINT_SIZE)

    def end(self):
        """Reset the GPU state the drawing changed and return the finished image's texture."""
        ctx = self.ctx
        ctx.disable(moderngl.BLEND | moderngl.DEPTH_TEST)
        self.framebuffer.depth_mask = True
        if self.msaa:
            ctx.copy_framebuffer(self.fbo, self.msaa)    # resolve the 4x samples
        return self.texture
