import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';

import { AudioEngine } from './audio.js';
import { BloomPass } from './bloom.js';
import { THEMES, getTheme } from './themes.js';
import { paletteUniforms, palettePeriod, useTheme } from './visuals/glsl.js';
import { createOrb } from './visuals/orb.js';
import { createParticles, createStars } from './visuals/particles.js';
import { createSpectrumRing } from './visuals/ring.js';

const $ = (id) => document.getElementById(id);

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
// Tone mapping happens in the last post-processing pass (BloomPass), as in the Python version.
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05040a);

const BASE_FOV = 55;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 9.8 * Math.sin(0.25), 9.8 * Math.cos(0.25));   // as render/camera.py

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.3;
controls.minDistance = 4;
controls.maxDistance = 25;

// ---------- Audio + shared uniforms ----------
const audio = new AudioEngine();

// 8-bit, because 32-bit float textures can't be smoothly filtered on every device.
const spectrumTex = new THREE.DataTexture(audio.spectrumBytes, audio.spectrumBytes.length, 1, THREE.RedFormat);
spectrumTex.minFilter = THREE.LinearFilter;
spectrumTex.magFilter = THREE.LinearFilter;
spectrumTex.needsUpdate = true;

const uniforms = {
  uTime: { value: 0 },
  uFlow: { value: 0 },      // time that runs faster when the music is louder
  uBass: { value: 0 },
  uMid: { value: 0 },
  uHigh: { value: 0 },
  uLevel: { value: 0 },
  uBeat: { value: 0 },
  uHue: { value: 0 },
  uSpectrum: { value: spectrumTex },
  ...paletteUniforms,       // the colour theme, for every shader that uses palette()
};

const orb = createOrb(uniforms);
const pointScale = () => renderer.getDrawingBufferSize(new THREE.Vector2()).y / 800;
const particles = createParticles(uniforms, pointScale());
const ring = createSpectrumRing();
scene.add(orb.object, particles.object, ring.object, createStars());

// ---------- Post-processing ----------
// HDR (half-float) images with 4x multisampling, as the Python version draws. Devices that can't
// render to float textures fall back to 8-bit, which still works but clips the brightest glow.
const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
const imageType = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
if (!hdr) console.warn('No float render targets on this device: using 8-bit images (weaker glow).');
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: imageType, samples: 4 }));
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
// Glow and tone mapping, ported from the Python version (src/bloom.js).
const bloom = new BloomPass({ strength: 0.16, radius: 0.6, threshold: 0.2, type: imageType });
composer.addPass(bloom);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  particles.setPointScale(pointScale());
});

// ---------- Frame loop ----------
const meters = [...document.querySelectorAll('#meters span')];
const clock = new THREE.Clock();
let hue = 0.62;
let flow = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  audio.update(dt);
  spectrumTex.needsUpdate = true;

  const { bass, lowMid, mid, high, level } = audio.bands;
  const beat = audio.beatPulse;

  flow += dt * (0.3 + level * 2.4);
  // Wrap at the palette's period (1.0 by default) so the colours never jump.
  hue = (hue + dt * (0.015 + level * 0.06) + (audio.beat ? 0.06 : 0)) % palettePeriod();

  uniforms.uTime.value = clock.elapsedTime;
  uniforms.uFlow.value = flow;
  uniforms.uBass.value = bass;
  uniforms.uMid.value = mid;
  uniforms.uHigh.value = high;
  uniforms.uLevel.value = level;
  uniforms.uBeat.value = beat;
  uniforms.uHue.value = hue;

  orb.update(dt, audio.bands);
  ring.update(dt, audio.spectrum, hue, audio);

  bloom.strength = 0.16 + bass * 0.26 + beat * 0.3;
  controls.update();

  composer.render();

  [bass, lowMid, mid, high].forEach((v, i) => { meters[i].style.transform = `scaleY(${0.03 + v * 0.97})`; });
});

// ---------- Colour theme ----------
const themeSelect = $('theme-select');
const themeEl = $('theme');
let themeName = 'default';

function setTheme(name) {
  try {
    useTheme(getTheme(name));
    themeName = name.trim().replace(/\s+/g, '+');
  } catch (err) {
    console.warn(`${err.message} - using the default theme`);
    useTheme(getTheme('default'));
    themeName = 'default';
  }
  hue %= palettePeriod();
  themeEl.textContent = `Theme: ${themeName}`;
  // A combined theme (e.g. ocean+slow, from the URL) isn't in the list yet: add it so it shows.
  if (![...themeSelect.options].some((o) => o.value === themeName)) themeSelect.add(new Option(themeName, themeName));
  themeSelect.value = themeName;
  const url = new URL(location.href);
  if (themeName === 'default') url.searchParams.delete('theme');
  else url.searchParams.set('theme', themeName);
  history.replaceState(null, '', url);
}

function nextTheme() {
  const names = Object.keys(THEMES);
  setTheme(names[(names.indexOf(themeName) + 1) % names.length]);   // a combined name restarts at 0
}

for (const name of Object.keys(THEMES)) themeSelect.add(new Option(name, name));
themeSelect.addEventListener('change', () => {
  setTheme(themeSelect.value);
  themeSelect.blur();      // so Space, C and the arrow keys go back to the visualizer
});

const params = new URLSearchParams(location.search);
setTheme(params.get('theme') || 'default');

// ---------- UI ----------
const startEl = $('start');
const hudEl = $('hud');
const errorEl = $('error');
const trackEl = $('track');
const fileInput = $('file-input');
const dropEl = $('drop');

function showPlaying() {
  startEl.hidden = true;
  hudEl.hidden = false;
  trackEl.textContent = audio.label + (audio.paused ? ' — paused' : '');
}

async function begin(start, describe) {
  errorEl.textContent = '';
  try {
    await start();
    showPlaying();
  } catch (err) {
    console.error(err);
    if (err?.name === 'NotAllowedError' && audio.kind === 'file') {
      // Autoplay blocked (e.g. a drop before any click) — the next click resumes it.
      showPlaying();
      trackEl.textContent = `Click anywhere to play ${audio.label}`;
      return;
    }
    errorEl.textContent = describe(err);
  }
}

const playFile = (file) =>
  begin(() => audio.playFile(file), () => "That file couldn't be played. Try MP3, WAV, OGG, M4A or FLAC.");

fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (file) playFile(file);
});

const useMic = () =>
  begin(() => audio.useMic(), (err) =>
    err?.name === 'NotAllowedError'
      ? 'Microphone access was blocked. Allow it in the browser and try again.'
      : 'No microphone was found.');
const playDemo = () => begin(() => audio.playDemo(), () => 'Could not start the demo.');

$('mic-btn').addEventListener('click', useMic);
$('demo-btn').addEventListener('click', playDemo);

$('source-btn').addEventListener('click', () => { startEl.hidden = false; });

addEventListener('pointerdown', () => {
  audio.resume().then(() => { if (audio.kind) trackEl.textContent = audio.label + (audio.paused ? ' — paused' : ''); }).catch(() => {});
});

addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLSelectElement) return;
  switch (e.code) {
    case 'Space':
      e.preventDefault();
      if (audio.kind) {
        audio.togglePause();
        trackEl.textContent = audio.label + (audio.paused ? ' — paused' : '');
      }
      break;
    case 'KeyH':
      document.body.classList.toggle('clean');
      break;
    case 'KeyF':
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
      break;
    case 'KeyO':
      fileInput.click();
      break;
    case 'KeyM':
      useMic();
      break;
    case 'KeyD':
      playDemo();
      break;
    case 'KeyC':
      nextTheme();
      break;
    case 'ArrowLeft':
      audio.seek(-5);
      break;
    case 'ArrowRight':
      audio.seek(5);
      break;
    case 'Escape':
      if (audio.kind) startEl.hidden = true;
      break;
  }
});

// Drag & drop anywhere
let dragDepth = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; dropEl.hidden = false; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropEl.hidden = true; } });
addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropEl.hidden = true;
  const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('audio/')) ?? e.dataTransfer?.files[0];
  if (file) playFile(file);
});

// ?start=demo or ?start=mic skips the start screen (browsers may still wait for a click before
// playing sound, and always ask before using the microphone).
if (params.get('start') === 'demo') playDemo();
else if (params.get('start') === 'mic') useMic();
