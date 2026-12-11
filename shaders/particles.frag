#version 330

uniform float uHue;

in float vBand;
in float vEnergy;

out vec4 fragColor;

#include "palette.glsl"

void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;                       // round dots instead of squares
    float a = smoothstep(0.5, 0.05, d);
    vec3 col = palette(uHue + vBand * 1.0) * (0.04 + pow(vEnergy, 1.5) * 0.9);
    fragColor = vec4(col * a, 1.0);
}
