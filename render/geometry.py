"""Meshes built with numpy (Three.js provided these as IcosahedronGeometry, BoxGeometry, RingGeometry)."""

import numpy as np


def icosphere(detail):
    """A unit sphere made by subdividing each of the 20 icosahedron faces into (detail+1)^2 triangles.

    Returns (vertices float32 (N, 3), indices uint32 (M, 3)).
    """
    t = (1 + 5 ** 0.5) / 2
    corners = np.array(
        [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t),
         (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)],
        dtype=np.float64,
    )
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4),
             (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8),
             (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    n = detail + 1
    verts, tris = [], []
    for a, b, c in faces:
        A, B, C = corners[a], corners[b], corners[c]
        base = len(verts)
        index = {}
        # Row i runs from A towards the B-C edge; point j slides from the B side to the C side.
        for i in range(n + 1):
            for j in range(i + 1):
                index[i, j] = base + len(index)
                verts.append(A * (1 - i / n) + B * ((i - j) / n) + C * (j / n))
        for i in range(n):
            for j in range(i + 1):
                tris.append((index[i, j], index[i + 1, j], index[i + 1, j + 1]))
                if j < i:
                    tris.append((index[i, j], index[i + 1, j + 1], index[i, j + 1]))
    v = np.array(verts)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    return v.astype(np.float32), np.array(tris, dtype=np.uint32)


def box_bottom_origin():
    """A 1x1x1 box with its base at y=0 (so scaling y makes it grow upwards), as 36 triangle vertices."""
    p = np.array([[x, y, z] for x in (-0.5, 0.5) for y in (0.0, 1.0) for z in (-0.5, 0.5)], dtype=np.float32)
    # corner index = x*4 + y*2 + z
    quads = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    idx = [i for a, b, c, d in quads for i in (a, b, c, a, c, d)]
    return p[idx]


def annulus(inner, outer, segments):
    """A flat ring in the XZ plane, as a triangle strip."""
    a = np.linspace(0, 2 * np.pi, segments + 1)
    ring = []
    for ang in a:
        c, s = np.cos(ang), np.sin(ang)
        ring += [(c * outer, 0, s * outer), (c * inner, 0, s * inner)]
    return np.array(ring, dtype=np.float32)


def fullscreen_triangle():
    """One triangle that covers the whole screen; used by every post-processing pass."""
    return np.array([(-1, -1), (3, -1), (-1, 3)], dtype=np.float32)
