// 敌人：各种 Bug（实例化渲染 + 顶点着色器步态）、Boss、敌方子弹、空间网格
import * as THREE from 'three';
import { bugVoxels, buildVoxelGeometry } from './voxel.js';
import { ARENA } from './world.js';

export const TYPES = {
  bug:   { name: 'TypeError',      hp: 3,  speed: 2.7, r: 0.55, dmg: 7,  scale: 1.0,  tokens: 1, pal: { shell: '#4fbf6a', head: '#1c3324', eye: '#ff3b30', spot: '#c6ff7a' }, max: 260 },
  race:  { name: 'Race Condition', hp: 2,  speed: 5.4, r: 0.42, dmg: 5,  scale: 0.7,  tokens: 1, pal: { shell: '#f4c430', head: '#4a3800', eye: '#ff3b30', spot: '#fff3a0' }, max: 120 },
  leak:  { name: 'Memory Leak',    hp: 16, speed: 1.5, r: 1.0,  dmg: 12, scale: 1.85, tokens: 5, pal: { shell: '#9b59ff', head: '#2b1650', eye: '#ff3b30', spot: '#f0c8ff' }, max: 40 },
  flaky: { name: 'Flaky Test',     hp: 5,  speed: 2.2, r: 0.6,  dmg: 8,  scale: 1.15, tokens: 2, pal: { shell: '#2ee6d6', head: '#0d3b38', eye: '#ff3b30', spot: '#c0fffa' }, max: 60 },
};
const BOSSES = [
  { name: 'MERGE CONFLICT', sub: '<<<<<<< HEAD  ======= >>>>>>> main', pal: { shell: '#e5484d', head: '#2a0d0f', eye: '#fff36b', spot: '#46ff78' }, split: true },
  { name: 'HEISENBUG', sub: '你一看它，它就消失了', pal: { shell: '#4ec9ff', head: '#0b2a3d', eye: '#ff3b30', spot: '#ffffff' }, teleport: true },
  { name: 'PROD INCIDENT @ 3AM', sub: 'PagerDuty: 🔥🔥🔥', pal: { shell: '#ff7a1a', head: '#3a1400', eye: '#ffffff', spot: '#ff2a2a' }, siren: true },
  { name: 'LEGACY MONOLITH', sub: 'last commit: 2009 · no tests', pal: { shell: '#7d7368', head: '#2a2622', eye: '#ff3b30', spot: '#e0b84c' } },
];

function patchBugMaterial(mat, uniforms) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPart; attribute float aGlow; attribute float aFlash; attribute float aPhase;
        uniform float uTime; varying float vGlow; varying float vFlash;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = uTime * 17.0 + aPhase;
        if (aPart > 0.5) { float s = aPart < 1.5 ? sin(ph) : -sin(ph); transformed.y += max(s, 0.0) * 0.09; transformed.z += s * 0.07; }
        vGlow = aGlow; vFlash = aFlash;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n varying float vGlow; varying float vFlash;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFlash);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor * vGlow * 1.4 + vec3(1.0, 0.9, 0.85) * vFlash * 0.9;');
  };
}

function makeInstanced(geo, max, uniforms) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  patchBugMaterial(mat, uniforms);
  geo.setAttribute('aFlash', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
  const ph = new Float32Array(max); for (let i = 0; i < max; i++) ph[i] = Math.random() * 6.28;
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true; mesh.receiveShadow = false; mesh.count = 0; mesh.frustumCulled = false;
  return mesh;
}

export function createEnemies(scene, hooks) {
  const uniforms = { uTime: { value: 0 } };
  const meshes = {};
  for (const [k, T] of Object.entries(TYPES)) { meshes[k] = makeInstanced(buildVoxelGeometry(bugVoxels(T.pal), 0.1, [0, 0, 0], { jitter: 0.08 }), T.max, uniforms); scene.add(meshes[k]); }

  // 敌方子弹
  const BMAX = 700;
  const bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.5, 0.4) }), BMAX);
  bulletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bulletMesh.count = 0; bulletMesh.frustumCulled = false;
  scene.add(bulletMesh);
  const bullets = [];

  const list = [];
  let boss = null, bossMesh = null, bossCount = 0;
  const grid = new Map(), CELL = 2;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);

  function spawn(type, x, z, extra = {}) {
    const T = TYPES[type];
    if (list.filter((e) => e.type === type).length >= T.max) return null;
    const hpScale = 1 + hooks.difficulty() * 0.9;
    const e = { type, T, x, z, vx: 0, vz: 0, kx: 0, kz: 0, hp: T.hp * hpScale, maxHp: T.hp * hpScale, r: T.r * (extra.scale || 1),
      scale: T.scale * (extra.scale || 1), flash: 0, age: 0, rot: 0, shootT: 1 + Math.random() * 2, zig: Math.random() * 6, dead: false, ...extra };
    list.push(e); return e;
  }

  function spawnAround(p, type, dmin = 18, dmax = 24) {
    const a = Math.random() * Math.PI * 2, d = dmin + Math.random() * (dmax - dmin);
    const x = THREE.MathUtils.clamp(p.x + Math.cos(a) * d, -ARENA + 1, ARENA - 1);
    const z = THREE.MathUtils.clamp(p.z + Math.sin(a) * d, -ARENA + 1, ARENA - 1);
    return spawn(type, x, z);
  }

  function rebuildGrid() {
    grid.clear();
    for (let i = 0; i < list.length; i++) {
      const e = list[i]; const k = (Math.floor(e.x / CELL) + 100) * 1000 + (Math.floor(e.z / CELL) + 100);
      let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(e);
    }
  }

  function query(x, z, r, cb) {
    const x0 = Math.floor((x - r - 1) / CELL), x1 = Math.floor((x + r + 1) / CELL);
    const z0 = Math.floor((z - r - 1) / CELL), z1 = Math.floor((z + r + 1) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const c = grid.get((i + 100) * 1000 + (j + 100)); if (!c) continue;
      for (const e of c) { if (e.dead) continue; const dx = e.x - x, dz = e.z - z, rr = r + e.r; if (dx * dx + dz * dz < rr * rr) if (cb(e) === false) return; }
    }
    if (boss && !boss.dead) { const dx = boss.x - x, dz = boss.z - z, rr = r + boss.r; if (dx * dx + dz * dz < rr * rr) cb(boss); }
  }

  function nearest(x, z, maxD = 30) {
    let best = null, bd = maxD * maxD;
    for (const e of list) { if (e.dead) continue; const d = (e.x - x) ** 2 + (e.z - z) ** 2; if (d < bd) { bd = d; best = e; } }
    if (boss && !boss.dead) { const d = (boss.x - x) ** 2 + (boss.z - z) ** 2; if (d < bd * 1.4) best = boss; }
    return best;
  }

  function damage(e, dmg, dx = 0, dz = 0, kb = 1) {
    if (e.dead) return false;
    e.hp -= dmg; e.flash = 1;
    if (!e.isBoss) { const l = Math.hypot(dx, dz) || 1; e.kx += (dx / l) * 5 * kb / e.scale; e.kz += (dz / l) * 5 * kb / e.scale; }
    if (e.hp <= 0) { e.dead = true; hooks.onKill(e); return true; }
    return false;
  }

  function fireBullet(x, z, ang, speed = 7, life = 4) { if (bullets.length < BMAX) bullets.push({ x, z, vx: Math.cos(ang) * speed, vz: Math.sin(ang) * speed, life }); }

  /* ---------------- Boss ---------------- */
  function spawnBoss(p) {
    const def = BOSSES[bossCount % BOSSES.length];
    const vox = bugVoxels(def.pal).map((v) => (def.split && v.x >= 0 && v.color === def.pal.shell ? { ...v, color: '#46a758' } : v));
    const geo = buildVoxelGeometry(vox, 0.1, [0, 0, 0], { jitter: 0.08 });
    if (bossMesh) { scene.remove(bossMesh); bossMesh.geometry.dispose(); }
    bossMesh = makeInstanced(geo, 1, uniforms); bossMesh.count = 1; scene.add(bossMesh);
    const a = Math.random() * Math.PI * 2;
    const hp = 320 * (1 + bossCount * 0.9) * (1 + hooks.difficulty() * 0.5);
    boss = { isBoss: true, def, name: def.name, x: THREE.MathUtils.clamp(p.x + Math.cos(a) * 14, -ARENA + 3, ARENA - 3), z: THREE.MathUtils.clamp(p.z + Math.sin(a) * 14, -ARENA + 3, ARENA - 3),
      hp, maxHp: hp, r: 2.2, scale: 4.2, flash: 0, rot: 0, age: 0, state: 'enter', st: 0, atk: 0, spiral: 0, dashVx: 0, dashVz: 0, dead: false, T: { dmg: 18, tokens: 60, pal: def.pal } };
    bossCount++;
    hooks.onBossSpawn(boss);
    return boss;
  }

  function updateBoss(dt, t, p, slow) {
    const b = boss; if (!b) return;
    b.age += dt; b.st += dt; b.flash = Math.max(0, b.flash - dt * 5);
    const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1;
    const sdt = dt * slow;
    if (b.state === 'enter') { if (b.st > 1.2) { b.state = 'chase'; b.st = 0; } }
    else if (b.state === 'chase') {
      b.x += (dx / d) * 1.9 * sdt; b.z += (dz / d) * 1.9 * sdt;
      if (b.st > (b.hp < b.maxHp * 0.5 ? 1.5 : 2.2)) { b.state = ['ring', 'spiral', 'telegraph', 'summon'][b.atk++ % 4]; b.st = 0; }
    } else if (b.state === 'ring') {
      const n = b.hp < b.maxHp * 0.5 ? 32 : 22, off = Math.random();
      for (let i = 0; i < n; i++) fireBullet(b.x, b.z, (i / n + off) * Math.PI * 2, 6.5);
      hooks.onBossAttack(b, 'ring'); b.state = 'chase'; b.st = 0;
    } else if (b.state === 'spiral') {
      b.spiral += sdt;
      if (b.spiral > 0.07) { b.spiral = 0; for (let k = 0; k < 3; k++) fireBullet(b.x, b.z, b.st * 5 + (k * Math.PI * 2) / 3, 7.5); hooks.onBossAttack(b, 'shot'); }
      if (b.st > 1.8) { b.state = 'chase'; b.st = 0; }
    } else if (b.state === 'telegraph') {
      if (b.st === sdt || b.st < dt * 1.01) { hooks.onBossAttack(b, 'telegraph'); }
      b.rot += Math.sin(b.st * 40) * 0.05;
      if (b.st > 0.7) {
        if (b.def.teleport) { const a = Math.random() * Math.PI * 2; hooks.onBossAttack(b, 'blink'); b.x = THREE.MathUtils.clamp(p.x + Math.cos(a) * 6, -ARENA + 3, ARENA - 3); b.z = THREE.MathUtils.clamp(p.z + Math.sin(a) * 6, -ARENA + 3, ARENA - 3); hooks.onBossAttack(b, 'blink'); b.state = 'ring'; }
        else { b.dashVx = (dx / d) * 18; b.dashVz = (dz / d) * 18; b.state = 'dash'; }
        b.st = 0;
      }
    } else if (b.state === 'dash') {
      b.x += b.dashVx * sdt; b.z += b.dashVz * sdt;
      if (Math.random() < 0.5) hooks.onBossAttack(b, 'trail');
      if (b.st > 0.55) { b.state = 'chase'; b.st = 0; hooks.onBossAttack(b, 'slam'); }
    } else if (b.state === 'summon') {
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; spawn(i % 2 ? 'race' : 'bug', b.x + Math.cos(a) * 3.5, b.z + Math.sin(a) * 3.5); }
      hooks.onBossAttack(b, 'summon'); b.state = 'chase'; b.st = 0;
    }
    b.x = THREE.MathUtils.clamp(b.x, -ARENA + 2, ARENA - 2); b.z = THREE.MathUtils.clamp(b.z, -ARENA + 2, ARENA - 2);
    const target = Math.atan2(dx, dz);
    b.rot += Math.atan2(Math.sin(target - b.rot), Math.cos(target - b.rot)) * Math.min(1, dt * 4);
    if (d < b.r + 0.5) hooks.onPlayerHit(b.T.dmg, b);
    const rise = b.state === 'enter' ? Math.min(1, b.st / 1.2) : 1;
    const pulse = b.def.siren ? 1 + Math.sin(t * 20) * 0.03 : 1;
    _q.setFromAxisAngle(_y, b.rot);
    _m.compose(_p.set(b.x, (rise - 1) * 3 + Math.abs(Math.sin(t * 6)) * 0.15, b.z), _q, _s.setScalar(b.scale * pulse));
    bossMesh.setMatrixAt(0, _m); bossMesh.instanceMatrix.needsUpdate = true;
    bossMesh.geometry.attributes.aFlash.array[0] = b.flash; bossMesh.geometry.attributes.aFlash.needsUpdate = true;
  }

  /* ---------------- 主更新 ---------------- */
  function update(dt, t, p, slow = 1) {
    uniforms.uTime.value = t;
    const sdt = dt * slow;
    // AI
    for (const e of list) {
      if (e.dead) continue;
      e.age += dt; e.flash = Math.max(0, e.flash - dt * 6);
      const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz) || 1;
      let mx = dx / d, mz = dz / d, sp = e.T.speed;
      if (e.type === 'race') { e.zig += dt * 6; const s = Math.sin(e.zig) * 0.9; const ox = -mz * s, oz = mx * s; mx += ox; mz += oz; }
      if (e.type === 'flaky') {
        if (d < 8) { mx = -mx; mz = -mz; sp *= 0.7; } else if (d < 11) sp = 0.3;
        e.shootT -= sdt;
        if (e.shootT <= 0 && d < 16) { e.shootT = 2.2 + Math.random(); fireBullet(e.x, e.z, Math.atan2(dz, dx), 7); hooks.onBossAttack(e, 'shot'); }
      }
      e.vx = mx * sp; e.vz = mz * sp;
      e.x += (e.vx + e.kx) * sdt; e.z += (e.vz + e.kz) * sdt;
      const kd = Math.exp(-8 * dt); e.kx *= kd; e.kz *= kd;
      e.x = THREE.MathUtils.clamp(e.x, -ARENA + 0.5, ARENA - 0.5); e.z = THREE.MathUtils.clamp(e.z, -ARENA + 0.5, ARENA - 0.5);
      const target = Math.atan2(e.vx, e.vz);
      e.rot += Math.atan2(Math.sin(target - e.rot), Math.cos(target - e.rot)) * Math.min(1, dt * 10);
      if (d < e.r + 0.55) hooks.onPlayerHit(e.T.dmg, e);
    }
    // 清理死亡
    for (let i = list.length - 1; i >= 0; i--) if (list[i].dead) { list[i] = list[list.length - 1]; list.pop(); }
    rebuildGrid();
    // 分离（防止叠成一坨）
    for (const c of grid.values()) {
      for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
        const a = c[i], b = c[j]; const dx = b.x - a.x, dz = b.z - a.z, rr = (a.r + b.r) * 0.85, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), push = (rr - d) * 0.5; const ux = dx / d, uz = dz / d; a.x -= ux * push; a.z -= uz * push; b.x += ux * push; b.z += uz * push; }
      }
    }
    // 渲染矩阵
    const counts = {};
    for (const k in meshes) counts[k] = 0;
    for (const e of list) {
      const mesh = meshes[e.type], i = counts[e.type]++;
      const pop = Math.min(1, e.age * 3);
      let y = Math.abs(Math.sin(t * 14 + e.zig)) * 0.04;
      let s = e.scale * (0.3 + pop * 0.7);
      if (e.type === 'flaky' && Math.sin(t * 13 + e.zig * 3) > 0.85) { y += 0.3; s *= 1.08; } // glitch 抖动
      _q.setFromAxisAngle(_y, e.rot);
      _m.compose(_p.set(e.x, y, e.z), _q, _s.setScalar(s));
      mesh.setMatrixAt(i, _m);
      mesh.geometry.attributes.aFlash.array[i] = e.flash;
    }
    for (const k in meshes) { const m = meshes[k]; m.count = counts[k]; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aFlash.needsUpdate = true; }

    if (boss) { if (boss.dead) { scene.remove(bossMesh); boss = null; } else updateBoss(dt, t, p, slow); }

    // 子弹
    let n = 0;
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i]; b.life -= sdt;
      b.x += b.vx * sdt; b.z += b.vz * sdt;
      if (b.life <= 0 || Math.abs(b.x) > ARENA + 2 || Math.abs(b.z) > ARENA + 2) { bullets[i] = bullets[bullets.length - 1]; bullets.pop(); continue; }
      if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 < 0.5) { if (hooks.onPlayerHit(9, b)) { bullets[i] = bullets[bullets.length - 1]; bullets.pop(); continue; } }
    }
    for (const b of bullets) {
      _q.setFromAxisAngle(_y, t * 8 + b.x);
      _m.compose(_p.set(b.x, 0.6, b.z), _q, _s.setScalar(1));
      bulletMesh.setMatrixAt(n++, _m);
    }
    bulletMesh.count = n; bulletMesh.instanceMatrix.needsUpdate = true;
  }

  function clear() {
    list.length = 0; bullets.length = 0; grid.clear();
    if (bossMesh) scene.remove(bossMesh);
    boss = null; bossCount = 0;
    for (const k in meshes) meshes[k].count = 0; bulletMesh.count = 0;
  }

  return {
    list, bullets, spawn, spawnAround, spawnBoss, query, nearest, damage, update, clear,
    get boss() { return boss; }, get bossCount() { return bossCount; },
    clearBullets() { bullets.length = 0; },
  };
}
