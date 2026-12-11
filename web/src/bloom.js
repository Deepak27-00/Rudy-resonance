// Bloom + tone mapping: a port of render/bloom.py and its shaders (bright.frag, blur.frag,
// composite.frag), so the glow matches the Python version. It replaces Three.js's
// UnrealBloomPass + OutputPass, whose wider blur gives a hazier glow.
//
//     image (HDR) -> bright pass (1/2 res) -> blur 1/2 -> blur 1/4 -> ... -> blur 1/32
//     screen  <-  sRGB <- ACES tone map <- image + strength * (weighted sum of all blur levels)
//
// Each smaller level is blurred from the one before it, so the glow gets wider at each step.
// Use it as the last pass of an EffectComposer.

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const LEVELS = 5;
const FACTORS = [1.0, 0.8, 0.6, 0.4, 0.2];   // weight of each level, as in UnrealBloomPass

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Bloom step 1: keep only pixels brighter than the threshold.
const brightShader = /* glsl */ `
uniform sampler2D uInput;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uInput, vUv);
  float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  gl_FragColor = c * smoothstep(uThreshold, uThreshold + 0.01, luma);
}`;

// Bloom step 2: 9-tap Gaussian blur along one direction (run twice: horizontal, then vertical).
const blurShader = /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uDirection;   // one texel step, along x or y
varying vec2 vUv;
void main() {
  const float SIGMA = 3.0;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    float w = exp(-float(i * i) / (2.0 * SIGMA * SIGMA));
    sum += texture2D(uInput, vUv + uDirection * float(i) * 1.5) * w;
    total += w;
  }
  gl_FragColor = sum / total;
}`;

// Bloom step 3: image + weighted blur levels, then ACES tone mapping and sRGB output.
const compositeShader = /* glsl */ `
uniform sampler2D uImage;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform sampler2D uBloom4;
uniform float uWeights[5];
varying vec2 vUv;

vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 acesFilmic(vec3 color) {
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777));
  const mat3 ACESOutputMat = mat3(
    vec3(1.60475, -0.10208, -0.00327),
    vec3(-0.53108, 1.10813, -0.07276),
    vec3(-0.07367, -0.00605, 1.07602));
  color /= 0.6;
  color = RRTAndODTFit(ACESInputMat * color);
  return clamp(ACESOutputMat * color, 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}

void main() {
  vec3 color = texture2D(uImage, vUv).rgb;
  color += texture2D(uBloom0, vUv).rgb * uWeights[0];
  color += texture2D(uBloom1, vUv).rgb * uWeights[1];
  color += texture2D(uBloom2, vUv).rgb * uWeights[2];
  color += texture2D(uBloom3, vUv).rgb * uWeights[3];
  color += texture2D(uBloom4, vUv).rgb * uWeights[4];
  color = acesFilmic(color);
  // Tone mapping fades bright colours towards white; push them back out a little.
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = clamp(mix(vec3(luma), color, 1.25), 0.0, 1.0);
  gl_FragColor = vec4(linearToSrgb(color), 1.0);
}`;

const material = (fragmentShader, uniforms) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false });

export class BloomPass extends Pass {
  constructor({ strength = 0.16, radius = 0.6, threshold = 0.2, type = THREE.HalfFloatType } = {}) {
    super();
    this.strength = strength;
    this.radius = radius;
    this.threshold = threshold;

    this.bright = material(brightShader, { uInput: { value: null }, uThreshold: { value: threshold } });
    this.blur = material(blurShader, { uInput: { value: null }, uDirection: { value: new THREE.Vector2() } });
    const uniforms = { uImage: { value: null }, uWeights: { value: new Array(LEVELS).fill(0) } };
    for (let i = 0; i < LEVELS; i++) uniforms[`uBloom${i}`] = { value: null };
    this.composite = material(compositeShader, uniforms);
    this.quad = new FullScreenQuad();

    // A ping-pong pair per level: horizontal blur a -> b, vertical b -> a.
    const target = () => new THREE.WebGLRenderTarget(1, 1, {
      type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.levels = Array.from({ length: LEVELS }, () => ({ a: target(), b: target() }));
  }

  setSize(width, height) {
    this.levels.forEach((level, i) => {
      const w = Math.max(1, width >> (i + 1));
      const h = Math.max(1, height >> (i + 1));
      level.a.setSize(w, h);
      level.b.setSize(w, h);
    });
  }

  _draw(renderer, mat, target) {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer, writeBuffer, readBuffer) {
    const image = readBuffer.texture;

    // 1. keep only bright pixels (written at half resolution)
    this.bright.uniforms.uInput.value = image;
    this.bright.uniforms.uThreshold.value = this.threshold;
    this._draw(renderer, this.bright, this.levels[0].a);

    // 2. blur each level, each one starting from the previous (larger) level
    let src = this.levels[0].a.texture;
    for (const level of this.levels) {
      const tx = 1 / level.a.width;
      const ty = 1 / level.a.height;
      this.blur.uniforms.uInput.value = src;
      this.blur.uniforms.uDirection.value.set(tx, 0);
      this._draw(renderer, this.blur, level.b);
      this.blur.uniforms.uInput.value = level.b.texture;
      this.blur.uniforms.uDirection.value.set(0, ty);
      this._draw(renderer, this.blur, level.a);
      src = level.a.texture;
    }

    // 3. image + bloom -> tone map -> screen (or the next pass)
    const u = this.composite.uniforms;
    u.uImage.value = image;
    this.levels.forEach((level, i) => { u[`uBloom${i}`].value = level.a.texture; });
    u.uWeights.value = FACTORS.map((f) => (f + (1.2 - f - f) * this.radius) * this.strength);  // mix(f, 1.2 - f, radius)
    this._draw(renderer, this.composite, this.renderToScreen ? null : writeBuffer);
  }

  dispose() {
    for (const level of this.levels) { level.a.dispose(); level.b.dispose(); }
    for (const m of [this.bright, this.blur, this.composite]) m.dispose();
    this.quad.dispose();
  }
}
