"""Matrix helpers and an orbiting camera (replaces Three.js's PerspectiveCamera + OrbitControls).

Matrices here use the normal maths convention (row-major numpy arrays, column vectors);
render.shaders.set_uniforms() transposes them for OpenGL.
"""

import math

import numpy as np


def perspective(fov_deg, aspect, near, far):
    f = 1.0 / math.tan(math.radians(fov_deg) / 2)
    return np.array(
        [
            [f / aspect, 0, 0, 0],
            [0, f, 0, 0],
            [0, 0, (far + near) / (near - far), 2 * far * near / (near - far)],
            [0, 0, -1, 0],
        ],
        dtype=np.float32,
    )


def look_at(eye, target, up=(0.0, 1.0, 0.0)):
    eye, target, up = (np.asarray(v, dtype=np.float32) for v in (eye, target, up))
    f = target - eye
    f /= np.linalg.norm(f)
    s = np.cross(f, up)
    s /= np.linalg.norm(s)
    u = np.cross(s, f)
    m = np.identity(4, dtype=np.float32)
    m[0, :3], m[1, :3], m[2, :3] = s, u, -f
    m[:3, 3] = -m[:3, :3] @ eye
    return m


def rotation_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]], dtype=np.float32)


def rotation_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]], dtype=np.float32)


def rotation_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float32)


MAX_ELEVATION = 1.45    # radians; stops just short of straight up / down


class OrbitCamera:
    """Circles the origin. Mouse drag orbits, scroll zooms, and it slowly auto-rotates."""

    def __init__(self, distance=9.8, elevation=0.25, azimuth=0.0, fov=55.0):
        self.distance = self.target_distance = distance
        self.elevation = elevation
        self.azimuth = azimuth
        self.fov = fov
        self.auto_rotate_speed = 0.3   # same units as Three.js OrbitControls: 1.0 = one turn per 60 s

    def drag(self, dx, dy):
        self.azimuth -= dx * 0.006
        self.elevation = min(MAX_ELEVATION, max(-MAX_ELEVATION, self.elevation + dy * 0.006))

    def zoom(self, steps):
        self.target_distance = min(25.0, max(4.0, self.target_distance * 0.9 ** steps))

    def update(self, dt):
        self.azimuth += dt * self.auto_rotate_speed * 2 * math.pi / 60
        self.distance += (self.target_distance - self.distance) * (1 - math.exp(-dt * 8))

    def position(self):
        d, el, az = self.distance, self.elevation, self.azimuth
        return (d * math.cos(el) * math.sin(az), d * math.sin(el), d * math.cos(el) * math.cos(az))

    def view(self):
        return look_at(self.position(), (0.0, 0.0, 0.0))

    def projection(self, aspect):
        return perspective(self.fov, aspect, 0.1, 200.0)
