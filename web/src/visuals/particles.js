import * as THREE from 'three';
import { palette } from './glsl.js';

const COUNT = 9000;

// A galaxy disk where radius encodes frequency: inner rings = bass, outer rings = treble.
// Each particle samples its own slice of the spectrum, so bands light up as concentric rings.
const vertexShader = /* glsl */ `
attribute float aRadius;
attribute float aAngle;
attribute float aHeight;
attribute float aBand;
attribute float aSeed;

uniform float uFlow;
uniform float uBass;
uniform float uMid;
uniform float uBeat;
uniform float uPointScale;
uniform sampler2D uSpectrum;

varying float vBand;
varying float vEnergy;

void main() {
  float spec = texture2D(uSpectrum, vec2(0.02 + aBand * 0.9, 0.5)).r;
  float ang = aAngle + uFlow * (0.6 / aRadius + 0.02);
  float r = aRadius * (1.0 + uBass * 0.14 + uBeat * 0.12) + spec * 0.5;
  float wave = sin(ang * 4.0 - uFlow * 1.5 + aRadius * 0.8) * (0.06 + uMid * 0.8);
  float h = aHeight * (1.0 + spec * 4.5) + wave * 0.4;

  vec4 mv = modelViewMatrix * vec4(cos(ang) * r, h, sin(ang) * r, 1.0);
  float size = (1.3 + pow(spec, 1.5) * 7.5 + uBeat * 2.0) * (0.6 + aSeed * 0.8);
  gl_PointSize = size * uPointScale * (10.0 / -mv.z);   // uPointScale keeps sizes the same at any resolution
  gl_Position = projectionMatrix * mv;

  vBand = aBand;
  vEnergy = spec;
}
`;

const fragmentShader = /* glsl */ `
uniform float uHue;

varying float vBand;
varying float vEnergy;

${palette}

void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  vec3 col = palette(uHue + vBand * 1.0) * (0.04 + pow(vEnergy, 1.5) * 0.9);
  gl_FragColor = vec4(col * a, 1.0);
}
`;

const gaussian = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

/** pointScale: drawing-buffer height / 800, as in the Python version. */
export function createParticles(shared, pointScale) {
  const geo = new THREE.BufferGeometry();
  const radius = new Float32Array(COUNT);
  const angle = new Float32Array(COUNT);
  const height = new Float32Array(COUNT);
  const band = new Float32Array(COUNT);
  const seed = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    const b = Math.random();
    band[i] = b;
    radius[i] = 3.0 + b * 7.0 + (Math.random() - 0.5) * 0.6;
    angle[i] = Math.random() * Math.PI * 2;
    height[i] = gaussian() * (0.08 + b * 0.35);
    seed[i] = Math.random();
  }

  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  geo.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
  geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
  geo.setAttribute('aHeight', new THREE.BufferAttribute(height, 1));
  geo.setAttribute('aBand', new THREE.BufferAttribute(band, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const uPointScale = { value: pointScale };
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uPointScale },
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  points.frustumCulled = false; // positions are computed on the GPU

  return {
    object: points,
    setPointScale(s) { uPointScale.value = s; },
  };
}

export function createStars() {
  const n = 1500;
  const pos = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.randomDirection().multiplyScalar(40 + Math.random() * 50);
    v.toArray(pos, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.25, color: 0x8c85b0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  );
}
