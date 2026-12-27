// 场景：会起伏的体素地板（冲击波涟漪）、边界柱子、漂浮的 ✻ 字符星空、地面上的巨型提示词
import * as THREE from 'three';

export const ARENA = 30; // 半边长
const N = 64;            // 地砖 N×N
const MAX_WAVES = 10;

function glyphTexture(ch = '✻', size = 128, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${size * 0.8}px "Segoe UI Symbol", "Cascadia Code", sans-serif`;
  g.shadowColor = color; g.shadowBlur = size * 0.12;
  g.fillText(ch, size / 2, size / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function textTexture(lines, { w = 2048, h = 256, font = 92, color = '#faf9f5' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.font = `600 ${font}px "Cascadia Code", Consolas, monospace`;
  g.textBaseline = 'middle';
  let y = h / (lines.length + 1);
  for (const ln of lines) {
    let x = 30;
    for (const [txt, col] of ln) { g.fillStyle = col || color; g.fillText(txt, x, y); x += g.measureText(txt).width; }
    y += h / (lines.length + 1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function createWorld(scene) {
  scene.background = new THREE.Color(0x0a0908);
  scene.fog = new THREE.FogExp2(0x0a0908, 0.02);

  /* ---------- 灯光 ---------- */
  const hemi = new THREE.HemisphereLight(0xa9b8ff, 0x3a2216, 0.5);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff1e0, 1.9);
  key.position.set(8, 18, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 60;
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const playerLight = new THREE.PointLight(0xff8a5c, 7, 9, 1.5);
  playerLight.position.set(0, 2, 0);
  scene.add(playerLight);

  /* ---------- 地板 ---------- */
  const tileGeo = new THREE.BoxGeometry(0.94, 0.5, 0.94);
  tileGeo.translate(0, -0.25, 0);
  const uniforms = {
    uTime: { value: 0 },
    uWaves: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uPlayer: { value: new THREE.Vector3() },
    uUltra: { value: 0 },
    uDanger: { value: 0 },
  };
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.2 });
  floorMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec4 uWaves[${MAX_WAVES}];
        varying float vGlow; varying vec3 vIP; varying vec2 vUv2;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float disp = 0.0, glow = 0.0;
        for (int i = 0; i < ${MAX_WAVES}; i++) {
          vec4 w = uWaves[i]; float age = uTime - w.z;
          if (age < 0.0 || age > 2.2 || w.w <= 0.0) continue;
          float r = age * 15.0; float d = distance(ip.xz, w.xy);
          float band = exp(-pow((d - r) * 0.8, 2.0)) * (1.0 - age / 2.2) * w.w;
          disp += band; glow += band;
        }
        disp += sin(ip.x * 0.31 + uTime * 1.1) * cos(ip.z * 0.27 + uTime * 0.8) * 0.05;
        transformed.y += disp * 0.85;
        vGlow = glow; vIP = ip; vUv2 = uv;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec3 uPlayer; uniform float uUltra; uniform float uDanger;
        varying float vGlow; varying vec3 vIP; varying vec2 vUv2;
        vec3 rainbow(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = max(abs(vUv2.x - 0.5), abs(vUv2.y - 0.5)) * 2.0;
        float line = smoothstep(0.80, 0.97, edge);
        float pd = distance(vIP.xz, uPlayer.xz);
        float near = exp(-pd * pd * 0.018);
        vec3 baseCol = mix(vec3(1.0, 0.47, 0.3), rainbow(vIP.x * 0.04 + vIP.z * 0.03 - uTime * 0.6), uUltra);
        baseCol = mix(baseCol, vec3(1.0, 0.1, 0.08), uDanger);
        float scan = pow(0.5 + 0.5 * sin((vIP.z + vIP.x) * 0.25 - uTime * 2.0), 18.0);
        totalEmissiveRadiance += baseCol * (vGlow * (0.5 + line * 2.4));
        totalEmissiveRadiance += baseCol * line * (0.012 + near * 0.32 + scan * 0.1 + uUltra * 0.25);`);
  };
  const floor = new THREE.InstancedMesh(tileGeo, floorMat, N * N);
  floor.receiveShadow = true;
  const m = new THREE.Matrix4(), col = new THREE.Color();
  let k = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = i - N / 2 + 0.5, z = j - N / 2 + 0.5;
    const out = Math.abs(x) > ARENA || Math.abs(z) > ARENA;
    m.makeTranslation(x, out ? -0.6 - Math.random() * 1.5 : 0, z);
    floor.setMatrixAt(k, m);
    const r = Math.random();
    const v = out ? 0.008 : r < 0.05 ? 0.035 : 0.011 + Math.random() * 0.008;
    col.setRGB(v * 1.05, v, v * 0.92);
    if (!out && r > 0.985) col.setRGB(0.12, 0.04, 0.02);
    floor.setColorAt(k, col);
    k++;
  }
  scene.add(floor);

  /* ---------- 边界柱子 ---------- */
  const pillarGeo = new THREE.BoxGeometry(1, 1, 1); pillarGeo.translate(0, 0.5, 0);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 0.7 });
  const capMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.1, 0.7) });
  const spots = [];
  for (let a = -ARENA; a <= ARENA; a += 2) spots.push([a, -ARENA - 1], [a, ARENA + 1], [-ARENA - 1, a], [ARENA + 1, a]);
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, spots.length);
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.02, 0.18, 1.02), capMat, spots.length);
  const capBase = [];
  spots.forEach(([x, z], i) => {
    const h = 0.6 + Math.random() * 3.2;
    m.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
    pillars.setMatrixAt(i, m);
    capBase.push([x, h, z]);
    m.makeTranslation(x, h + 0.09, z); caps.setMatrixAt(i, m);
  });
  pillars.castShadow = true; pillars.receiveShadow = true;
  scene.add(pillars, caps);

  /* ---------- 漂浮 ✻ 星空 ---------- */
  const STAR_N = 1400;
  const sp = new Float32Array(STAR_N * 3), sc2 = new Float32Array(STAR_N * 3);
  const palette = [new THREE.Color('#d77757'), new THREE.Color('#faf9f5'), new THREE.Color('#e0b84c'), new THREE.Color('#8a8780')];
  for (let i = 0; i < STAR_N; i++) {
    const a = Math.random() * Math.PI * 2, r = 34 + Math.random() * 60;
    sp[i * 3] = Math.cos(a) * r; sp[i * 3 + 1] = -14 + Math.random() * 60; sp[i * 3 + 2] = Math.sin(a) * r;
    const c = palette[(Math.random() * palette.length) | 0];
    sc2[i * 3] = c.r; sc2[i * 3 + 1] = c.g; sc2[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(sc2, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.4, map: glyphTexture('✻'), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
  scene.add(stars);

  /* ---------- 地面巨型提示词 ---------- */
  const decalTex = textTexture([[['> ', '#d77757'], ['fix all the bugs. ', '#faf9f5'], ['make no mistakes.', '#d77757']]], { w: 2048, h: 200, font: 88 });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(28, 2.75), new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  decal.rotation.x = -Math.PI / 2; decal.position.set(1.5, 0.02, -9);
  scene.add(decal);

  const art = textTexture([[[' ▐▛███▜▌', '#d77757']], [['▝▜█████▛▘', '#d77757']], [['  ▘▘ ▝▝', '#d77757']]], { w: 1024, h: 512, font: 120 });
  const artDecal = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), new THREE.MeshBasicMaterial({ map: art, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
  artDecal.rotation.x = -Math.PI / 2; artDecal.position.set(-14, 0.02, 12);
  scene.add(artDecal);

  let waveIdx = 0;
  return {
    floor, key, playerLight, hemi, uniforms,
    addWave(x, z, strength = 1) {
      const w = uniforms.uWaves.value[waveIdx]; w.set(x, z, uniforms.uTime.value, strength);
      waveIdx = (waveIdx + 1) % MAX_WAVES;
    },
    update(t, dt, p, { ultra = 0, danger = 0, beat = 0 } = {}) {
      uniforms.uTime.value = t;
      uniforms.uPlayer.value.copy(p);
      uniforms.uUltra.value += (ultra - uniforms.uUltra.value) * Math.min(1, dt * 4);
      uniforms.uDanger.value += (danger - uniforms.uDanger.value) * Math.min(1, dt * 4);
      key.position.set(p.x + 8, 18, p.z + 10); key.target.position.copy(p);
      playerLight.position.set(p.x, 3.4, p.z + 1.6);
      stars.rotation.y = t * 0.01;
      const u = uniforms.uUltra.value;
      if (u > 0.01) capMat.color.setHSL((t * 0.4) % 1, 1, 0.5).multiplyScalar(2.5);
      else capMat.color.setRGB(2.0 + beat * 1.5, 0.9 + beat * 0.6, 0.55 + beat * 0.3);
      decal.material.opacity = 0.18 + beat * 0.08;
    },
  };
}
