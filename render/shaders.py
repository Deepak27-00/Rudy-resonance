"""Loading GLSL files and setting uniforms.

GLSL has no #include, so load() adds a tiny one: a line `#include "palette.glsl"`
is replaced by the contents of shaders/common/palette.glsl.
"""

import re
from pathlib import Path

import numpy as np

SHADER_DIR = Path(__file__).resolve().parent.parent / "shaders"
_INCLUDE = re.compile(r'^\s*#include\s+"(.+)"\s*$', re.MULTILINE)


def load(name):
    text = (SHADER_DIR / name).read_text(encoding="utf-8")
    return _INCLUDE.sub(lambda m: load(f"common/{m.group(1)}"), text)


def program(ctx, vertex, fragment):
    return ctx.program(vertex_shader=load(vertex), fragment_shader=load(fragment))


def set_uniforms(prog, values):
    """Set every uniform in `values` that this shader actually uses (unused ones are skipped).

    4x4 numpy matrices are transposed, because numpy stores rows but GLSL expects columns.
    """
    for name, value in values.items():
        uniform = prog.get(name, None)
        if uniform is None:
            continue
        if isinstance(value, np.ndarray):
            data = value.T if value.ndim == 2 else value
            uniform.write(np.ascontiguousarray(data, dtype="f4").tobytes())
        else:
            uniform.value = value
