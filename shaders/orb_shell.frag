#version 330

uniform float uHue;
uniform float uHigh;
uniform float uBeat;

in float vBand;

out vec4 fragColor;

#include "palette.glsl"

void main() {
    vec3 c = palette(uHue + 0.5 + vBand * 0.8);
    fragColor = vec4(c * (0.04 + uHigh * 0.3 + uBeat * 0.2), 1.0);
}
