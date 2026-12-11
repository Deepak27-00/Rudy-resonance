#version 330
// Galaxy disk. Distance from the centre encodes frequency (inner = bass, outer = treble),
// so each band lights up as its own ring. Positions are computed here, never on the CPU.

in float in_radius;
in float in_angle;
in float in_height;
in float in_band;
in float in_seed;

uniform mat4 uProjection;
uniform mat4 uView;
uniform float uFlow;
uniform float uBass;
uniform float uMid;
uniform float uBeat;
uniform float uPointScale;
uniform sampler2D uSpectrum;

out float vBand;
out float vEnergy;

void main() {
    float spec = texture(uSpectrum, vec2(0.02 + in_band * 0.9, 0.5)).r;
    float ang = in_angle + uFlow * (0.6 / in_radius + 0.02);          // inner rings orbit faster
    float r = in_radius * (1.0 + uBass * 0.14 + uBeat * 0.12) + spec * 0.5;
    float wave = sin(ang * 4.0 - uFlow * 1.5 + in_radius * 0.8) * (0.06 + uMid * 0.8);
    float h = in_height * (1.0 + spec * 4.5) + wave * 0.4;

    vec4 mv = uView * vec4(cos(ang) * r, h, sin(ang) * r, 1.0);
    float size = (1.3 + pow(spec, 1.5) * 7.5 + uBeat * 2.0) * (0.6 + in_seed * 0.8);
    gl_PointSize = size * uPointScale * (10.0 / -mv.z);               // smaller when further away
    gl_Position = uProjection * mv;

    vBand = in_band;
    vEnergy = spec;
}
