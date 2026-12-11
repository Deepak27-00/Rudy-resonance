#version 330

uniform float uHue;
uniform float uHigh;
uniform float uBeat;

in vec3 vViewPos;
in float vDisp;
in float vBand;

out vec4 fragColor;

#include "palette.glsl"

void main() {
    // Flat normal from screen-space derivatives -> faceted, crystal-like look.
    vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
    vec3 v = normalize(-vViewPos);
    if (dot(n, v) < 0.0) n = -n;

    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);           // glow at grazing angles
    float diff = max(dot(n, normalize(vec3(0.4, 0.8, 0.5))), 0.0);

    vec3 base = palette(uHue + vBand * 0.7 + vDisp * 0.8);
    vec3 rim = palette(uHue + 0.45);
    vec3 col = base * (0.04 + diff * 0.3 + max(vDisp, 0.0) * 0.3);
    col += rim * fres * (0.2 + uHigh * 0.8);
    col += base * uBeat * 0.18;
    fragColor = vec4(col, 1.0);
}
