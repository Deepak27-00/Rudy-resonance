import * as THREE from 'three';
import { noise, palette } from './glsl.js';

// The spectrum is wrapped onto the sphere by latitude: bass at the equator, treble at the poles.
// Noise (driven by bass/mid/high) breaks the symmetry; a longitudinal ripple adds banding.
const vertexShader = /* glsl */ `
uniform float uFlow;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uRadius;
uniform float uAmount;
uniform sampler2D uSpectrum;

varying vec3 vViewPos;
varying float vDisp;
varying float vBand;

${noise}

void main() {
  vec3 dir = normalize(position);
  float lat = acos(clamp(dir.y, -1.0, 1.0)) / 3.14159265;
  float lon = atan(dir.z, dir.x + 1e-5);
  float band = abs(lat - 0.5) * 2.0;

  float spec = texture2D(uSpectrum, vec2(0.02 + band * 0.9, 0.5)).r;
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
  vec4 mv = modelViewMatrix * vec4(dir * (uRadius + disp), 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const coreFragment = /* glsl */ `
uniform float uHue;
uniform float uHigh;
uniform float uBeat;

varying vec3 vViewPos;
varying float vDisp;
varying float vBand;

${palette}

void main() {
  // Flat normals from screen-space derivatives -> faceted, crystalline look.
  vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
  vec3 v = normalize(-vViewPos);
  if (dot(n, v) < 0.0) n = -n;

  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float diff = max(dot(n, normalize(vec3(0.4, 0.8, 0.5))), 0.0);

  vec3 base = palette(uHue + vBand * 0.7 + vDisp * 0.8);
  vec3 rim = palette(uHue + 0.45);
  vec3 col = base * (0.04 + diff * 0.3 + max(vDisp, 0.0) * 0.3);
  col += rim * fres * (0.2 + uHigh * 0.8);
  col += base * uBeat * 0.18;
  gl_FragColor = vec4(col, 1.0);
}
`;

const shellFragment = /* glsl */ `
uniform float uHue;
uniform float uHigh;
uniform float uBeat;

varying float vBand;

${palette}

void main() {
  vec3 c = palette(uHue + 0.5 + vBand * 0.8);
  gl_FragColor = vec4(c * (0.04 + uHigh * 0.3 + uBeat * 0.2), 1.0);
}
`;

export function createOrb(shared) {
  const group = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 48),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uRadius: { value: 1.6 }, uAmount: { value: 1 } },
      vertexShader,
      fragmentShader: coreFragment,
    }),
  );

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 10),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uRadius: { value: 2.5 }, uAmount: { value: 1.4 } },
      vertexShader,
      fragmentShader: shellFragment,
      wireframe: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  group.add(core, shell);

  return {
    object: group,
    update(dt, bands) {
      group.rotation.y += dt * (0.08 + bands.mid * 1.0);
      shell.rotation.x += dt * (0.03 + bands.high * 0.2);
    },
  };
}
