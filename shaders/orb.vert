#version 330
// Pushes each vertex of the sphere outwards. The spectrum is wrapped on by latitude:
// bass at the equator, treble at the poles. Noise breaks up the symmetry.

in vec3 in_position;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;
uniform float uFlow;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uRadius;
uniform float uAmount;
uniform sampler2D uSpectrum;

out vec3 vViewPos;
out float vDisp;
out float vBand;

#include "noise.glsl"

void main() {
    vec3 dir = normalize(in_position);
    float lat = acos(clamp(dir.y, -1.0, 1.0)) / 3.14159265;   // 0 at top, 1 at bottom
    float lon = atan(dir.z, dir.x + 1e-5);
    float band = abs(lat - 0.5) * 2.0;                         // 0 at equator, 1 at poles

    float spec = texture(uSpectrum, vec2(0.02 + band * 0.9, 0.5)).r;
    float ripple = 0.6 + 0.4 * sin(lon * 6.0 + lat * 14.0 - uFlow * 2.0);
    float n1 = snoise(dir * (1.1 + uMid * 1.6) + vec3(0.0, uFlow * 0.35, 0.0));
    float n2 = snoise(dir * 3.5 - vec3(uFlow * 0.6)) * (0.2 + uHigh);

    float disp = n1 * (0.08 + uBass * 0.5)      // big blobs, bigger with bass
               + pow(spec, 1.6) * ripple * 0.95 // the frequency pattern
               + n2 * 0.08                      // fine detail, driven by highs
               + uBeat * 0.2;                   // whole orb pulses on beats
    disp *= uAmount;

    vDisp = disp;
    vBand = band;
    vec4 mv = uView * uModel * vec4(dir * (uRadius + disp), 1.0);
    vViewPos = mv.xyz;
    gl_Position = uProjection * mv;
}
