// 体素工具：把 {x,y,z,color} 体素列表合并成一个带 AO 的 BufferGeometry（只生成外露面）
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PALETTE = {
  clawd: '#d77757', ink: '#1f1e1d', ivory: '#faf9f5', slate: '#141413',
  opus: '#9b7fd4', sonnet: '#5fb8b0', haiku: '#8fcf6a', fable: '#e0b84c',
};

// 6 个面：法线 + 4 个角（逆时针）
const FACES = [
  { n: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];
const AO_CURVE = [0.5, 0.68, 0.84, 1.0];

function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * voxels: [{x,y,z,color?:hex|THREE.Color, part?:number, glow?:number}]
 * occ: 可选，用于 AO 判断的“占用”集合（默认就是 voxels 本身）
 */
export function buildVoxelGeometry(voxels, size = 0.1, origin = [0, 0, 0], { jitter = 0.07, occ = null } = {}) {
  const key = (x, y, z) => `${x},${y},${z}`;
  const own = new Map();
  for (const v of voxels) own.set(key(v.x, v.y, v.z), v);
  const occupied = occ || own;
  const has = (x, y, z) => occupied.has(key(x, y, z));

  const pos = [], nor = [], col = [], part = [], glow = [], idx = [];
  const tmp = new THREE.Color();
  for (const v of voxels) {
    tmp.set(v.color ?? 0xffffff);
    const j = 1 + (hash3(v.x, v.y, v.z) - 0.5) * 2 * jitter;
    for (const f of FACES) {
      const [nx, ny, nz] = f.n;
      if (own.has(key(v.x + nx, v.y + ny, v.z + nz))) continue; // 同一部件内被遮挡的面
      const base = pos.length / 3;
      // 两个切线轴
      const axes = [0, 1, 2].filter((a) => f.n[a] === 0);
      for (const c of f.c) {
        pos.push((v.x + c[0] - origin[0]) * size, (v.y + c[1] - origin[1]) * size, (v.z + c[2] - origin[2]) * size);
        nor.push(nx, ny, nz);
        // 经典体素 AO
        const p = [v.x + nx, v.y + ny, v.z + nz];
        const d1 = [0, 0, 0], d2 = [0, 0, 0];
        d1[axes[0]] = c[axes[0]] ? 1 : -1;
        d2[axes[1]] = c[axes[1]] ? 1 : -1;
        const s1 = has(p[0] + d1[0], p[1] + d1[1], p[2] + d1[2]) ? 1 : 0;
        const s2 = has(p[0] + d2[0], p[1] + d2[1], p[2] + d2[2]) ? 1 : 0;
        const cc = has(p[0] + d1[0] + d2[0], p[1] + d1[1] + d2[1], p[2] + d1[2] + d2[2]) ? 1 : 0;
        const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + cc);
        const k = AO_CURVE[ao] * j;
        col.push(tmp.r * k, tmp.g * k, tmp.b * k);
        part.push(v.part ?? 0);
        glow.push(v.glow ?? 0);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function box(list, x0, x1, y0, y1, z0, z1, extra = {}) {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) list.push({ x, y, z, ...extra });
  return list;
}

/* ================= Clawd =================
 * 依据官方终端图纸：
 *   ▐▛███▜▌      身体 12 宽，两只竖条眼（1×2）
 *  ▝▜█████▛▘     两侧各伸出 2 格的手
 *    ▘▘ ▝▝       4 条腿（前后两排 = 8 条，正面看是 4 条）
 * 体素坐标：身体 x0..11  y2..9  z0..6（前方 = +z）
 */
export const CLAWD_VOXEL = 0.125;
const C_ORIGIN = [6, 0, 3.5];

export function clawdGeometries() {
  const S = CLAWD_VOXEL;
  const eyeSet = new Set(['2,6', '2,7', '9,6', '9,7']);
  const body = box([], 0, 11, 2, 9, 0, 6).filter((v) => !(v.z === 6 && eyeSet.has(`${v.x},${v.y}`)));
  const eyes = [];
  for (const k of eyeSet) { const [x, y] = k.split(',').map(Number); eyes.push({ x, y, z: 6 }); }
  const armL = box([], -2, -1, 4, 5, 2, 4);
  const armR = box([], 12, 13, 4, 5, 2, 4);
  const legsA = [], legsB = [];
  [[1, 5], [3, 1], [8, 5], [10, 1]].forEach(([x, z]) => box(legsA, x, x, 0, 1, z, z));
  [[1, 1], [3, 5], [8, 1], [10, 5]].forEach(([x, z]) => box(legsB, x, x, 0, 1, z, z));

  // 共享占用表 → 部件之间也有 AO
  const all = new Map();
  for (const v of [...body, ...eyes, ...armL, ...armR, ...legsA, ...legsB]) all.set(`${v.x},${v.y},${v.z}`, v);
  const opt = { occ: all, jitter: 0.06 };
  return {
    body: buildVoxelGeometry(body, S, C_ORIGIN, opt),
    eyeL: buildVoxelGeometry([{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], S, [0.5, 1, 0], { jitter: 0 }),
    armL: buildVoxelGeometry(armL, S, [0, 5, 3.5], opt), // 枢轴在身体左侧
    armR: buildVoxelGeometry(armR, S, [12, 5, 3.5], opt),
    legsA: buildVoxelGeometry(legsA, S, C_ORIGIN, opt),
    legsB: buildVoxelGeometry(legsB, S, C_ORIGIN, opt),
  };
}

let _clawdGeo = null;
/** 生成一个可动画的 Clawd：返回 group 与各部件 */
export function makeClawd(color = PALETTE.clawd, scale = 1) {
  _clawdGeo ||= clawdGeometries();
  const G = _clawdGeo, S = CLAWD_VOXEL;
  const mat = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.55, metalness: 0.05, emissive: new THREE.Color(color), emissiveIntensity: 0.08 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.3, emissive: 0x000000 });
  const root = new THREE.Group();     // 位置/朝向
  const rig = new THREE.Group();      // 弹跳/倾斜
  root.add(rig);
  const mk = (geo, m = mat) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = true; rig.add(o); return o; };
  const body = mk(G.body);
  const legsA = mk(G.legsA), legsB = mk(G.legsB);
  const armL = mk(G.armL); armL.position.set((0 - 6) * S, 5 * S, 0);
  const armR = mk(G.armR); armR.position.set((12 - 6) * S, 5 * S, 0);
  const eyes = [2, 9].map((x) => { const e = mk(G.eyeL, eyeMat); e.position.set((x + 0.5 - 6) * S, 7 * S, (6 - 3.5) * S + 0.002); return e; });
  root.scale.setScalar(scale);
  return { root, rig, body, legsA, legsB, armL, armR, eyes, mat, eyeMat, blinkT: 2 + Math.random() * 3 };
}

/** 通用 Clawd 动画：walk 0..1 表示移动强度 */
export function animateClawd(c, t, dt, walk = 0, extra = {}) {
  const step = Math.sin(t * 18);
  c.legsA.position.y = walk * Math.max(0, step) * 0.07;
  c.legsB.position.y = walk * Math.max(0, -step) * 0.07;
  c.rig.position.y = Math.abs(Math.sin(t * (walk > 0.1 ? 18 : 3.2))) * (walk > 0.1 ? 0.05 : 0.03);
  const wave = extra.cheer ? Math.sin(t * 22) * 0.9 : Math.sin(t * 9) * 0.25 * walk;
  c.armL.rotation.z = (extra.cheer ? 0.9 : 0) + wave;
  c.armR.rotation.z = -(extra.cheer ? 0.9 : 0) - wave;
  c.rig.rotation.z = (extra.lean || 0);
  c.blinkT -= dt;
  let eyeS = 1;
  if (c.blinkT < 0) { eyeS = 0.15; if (c.blinkT < -0.12) c.blinkT = 2 + Math.random() * 4; }
  if (extra.squint) eyeS = 0.5;
  for (const e of c.eyes) e.scale.y = eyeS;
}

/* ================= Bug（敌人）=================
 * part: 0 身体, 1 腿组A, 2 腿组B（顶点着色器里做三角步态）
 * glow: 1 = 自发光（眼睛 / 花纹）
 */
export function bugVoxels({ shell, head, eye, spot }) {
  const v = [];
  for (let x = -4; x <= 3; x++) for (let z = -5; z <= 2; z++) for (let y = 1; y <= 4; y++) {
    const dx = (x + 0.5) / 4.2, dz = (z + 1.5) / 4.2, dy = (y - 0.5) / 3.6;
    if (dx * dx + dz * dz + dy * dy > 1) continue;
    const seam = (x === -1 || x === 0) && y >= 3;
    const isSpot = spot && ((x === -3 && z === -2) || (x === 2 && z === -2) || (x === -2 && z === -4) || (x === 1 && z === -4)) && y >= 2;
    v.push({ x, y, z, color: isSpot ? spot : seam ? new THREE.Color(shell).multiplyScalar(0.62) : shell, glow: isSpot ? 1 : 0 });
  }
  box(v, -2, 1, 1, 3, 3, 5, { color: head });
  v.push({ x: -2, y: 3, z: 6, color: eye, glow: 1 }, { x: 1, y: 3, z: 6, color: eye, glow: 1 });
  // 触角
  v.push({ x: -2, y: 4, z: 6, color: head }, { x: -3, y: 5, z: 7, color: head }, { x: 1, y: 4, z: 6, color: head }, { x: 2, y: 5, z: 7, color: head });
  // 6 条腿（三角步态分组）
  const legs = [[-1, -3, 1], [1, -1, 2], [-1, 1, 1], [1, -3, 2], [-1, -1, 2], [1, 1, 1]];
  for (const [side, z, part] of legs) {
    const x0 = side < 0 ? -5 : 4, x1 = side < 0 ? -6 : 5;
    v.push({ x: x0, y: 1, z, color: head, part }, { x: x0, y: 0, z, color: head, part }, { x: x1, y: 0, z, color: head, part });
  }
  return v;
}

export function bugGeometry(pal, size = 0.1) {
  return buildVoxelGeometry(bugVoxels(pal), size, [0, 0, 0], { jitter: 0.08 });
}

/* ================= 小道具 ================= */
// ✻ 投射物：三根交叉的条，躺在 XZ 平面
export function starGeometry(r = 0.36, t = 0.09) {
  const parts = [0, 1, 2].map((i) => { const g = new THREE.BoxGeometry(r * 2, t, t * 1.4); g.rotateY((i * Math.PI) / 3); return g; });
  return mergeGeometries(parts);
}

// ☑ TodoWrite 环绕方块
export function checkboxGeometry(size = 0.1) {
  const v = [];
  for (let x = 0; x < 7; x++) for (let z = 0; z < 7; z++) {
    const border = x === 0 || z === 0 || x === 6 || z === 6;
    v.push({ x, y: 0, z, color: border ? PALETTE.ivory : '#2a2826' });
  }
  [[1, 3], [2, 4], [3, 3], [4, 2], [5, 1]].forEach(([x, z]) => v.push({ x, y: 1, z, color: '#8fcf6a', glow: 1 }));
  return buildVoxelGeometry(v, size, [3.5, 0.5, 3.5], { jitter: 0.04 });
}
