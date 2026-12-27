// 入口：渲染器 / 场景 / 相机 / 主循环
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createDebris, createSparks, createRings, createLightning, createPost } from './fx.js';
import { createUI } from './ui.js';
import { createGame } from './game.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 6, 9);

const world = createWorld(scene);
const fx = { debris: createDebris(scene), sparks: createSparks(scene), rings: createRings(scene), lightning: createLightning(scene) };
const post = createPost(renderer, scene, camera);
const ui = createUI();
const game = createGame({ scene, camera, world, fx, post, ui });
window.__clawd = { game, scene, renderer };

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
let t = 0, lastRaf = performance.now();
function tick() {
  const dt = Math.min(clock.getDelta(), 1 / 30);
  t += dt;
  game.update(dt, t);
  post.composer.render();
}
function rafLoop() { lastRaf = performance.now(); tick(); requestAnimationFrame(rafLoop); }
requestAnimationFrame(rafLoop);
// 兜底：某些嵌入式/后台环境不触发 rAF 时，改用定时器驱动
setInterval(() => { if (performance.now() - lastRaf > 250) tick(); }, 16);
window.__clawd.post = post;
