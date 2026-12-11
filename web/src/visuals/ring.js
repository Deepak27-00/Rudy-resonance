import * as THREE from 'three';
import { paletteColor } from './glsl.js';

const BARS = 96;
const RADIUS = 2.7;
const FLOOR_Y = -2.6;
const WAVES = 5;

/** A mirrored circular spectrum of bars, plus shockwave rings that fire on each beat. */
export function createSpectrumRing() {
  const group = new THREE.Group();

  const barGeo = new THREE.BoxGeometry(0.09, 1, 0.09);
  barGeo.translate(0, 0.5, 0);
  const bars = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial(), BARS);
  bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(bars);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const heights = new Float32Array(BARS).fill(0.04);
  for (let i = 0; i < BARS; i++) bars.setColorAt(i, color.setRGB(0, 0, 0));

  const waveGeo = new THREE.RingGeometry(0.985, 1, 128);
  waveGeo.rotateX(-Math.PI / 2);
  const waves = [];
  for (let i = 0; i < WAVES; i++) {
    const m = new THREE.Mesh(
      waveGeo,
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    m.position.y = FLOOR_Y;
    m.visible = false;
    m.userData.age = 0;
    group.add(m);
    waves.push(m);
  }
  let nextWave = 0;

  return {
    object: group,
    update(dt, spectrum, hue, audio) {
      const N = spectrum.length;
      const up = 1 - Math.exp(-dt * 40);
      const down = 1 - Math.exp(-dt * 8);

      for (let i = 0; i < BARS; i++) {
        // Mirror around the circle so the ring is continuous: bass at front & back, treble at sides.
        const t = Math.abs((i / BARS) * 2 - 1);
        const v = spectrum[Math.min(N - 1, Math.floor((0.02 + t * 0.9) * N))];
        const target = 0.04 + v ** 1.5 * 2.8;
        heights[i] += (target - heights[i]) * (target > heights[i] ? up : down);

        const a = (i / BARS) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * RADIUS, FLOOR_Y, Math.sin(a) * RADIUS);
        dummy.rotation.set(0, -a, 0);
        dummy.scale.set(1, heights[i], 1);
        dummy.updateMatrix();
        bars.setMatrixAt(i, dummy.matrix);

        paletteColor(hue + t * 1.0, color).multiplyScalar(0.2 + v * 1.3);
        bars.setColorAt(i, color);
      }
      bars.instanceMatrix.needsUpdate = true;
      bars.instanceColor.needsUpdate = true;

      if (audio.beat) {
        const w = waves[nextWave];
        nextWave = (nextWave + 1) % WAVES;
        w.userData.age = 0;
        w.userData.strength = 0.6 + audio.bands.bass * 1.0;
        w.visible = true;
      }
      for (const w of waves) {
        if (!w.visible) continue;
        w.userData.age += dt;
        const p = w.userData.age / 1.4;
        if (p >= 1) { w.visible = false; continue; }
        const s = RADIUS + (1 - (1 - p) ** 3) * 9;
        w.scale.setScalar(s);
        w.material.opacity = (1 - p) ** 2 * w.userData.strength;
        paletteColor(hue + 0.25, w.material.color);
      }
    },
  };
}
