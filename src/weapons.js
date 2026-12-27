// 武器与道具：✻ 投射物、token、特殊掉落、子代理小蟹、TodoWrite 环绕块、ultrathink 激光
import * as THREE from 'three';
import { starGeometry, checkboxGeometry, makeClawd, animateClawd, PALETTE } from './voxel.js';
import { ARENA } from './world.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();

function labelSprite(text, color = '#faf9f5', bg = 'rgba(20,20,19,.85)') {
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  g.font = '600 44px "Cascadia Code", Consolas, monospace';
  const w = Math.ceil(g.measureText(text).width) + 40; c.width = w; c.height = 72;
  g.font = '600 44px "Cascadia Code", Consolas, monospace';
  g.fillStyle = bg; g.fillRect(0, 0, w, 72); g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, 68);
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 20, 38);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(w / 72 * 0.5, 0.5, 1); s.renderOrder = 10;
  return s;
}

export function createWeapons(scene, fx, enemies, sfx) {
  /* ---------- ✻ 投射物 ---------- */
  const PMAX = 900;
  const projMesh = new THREE.InstancedMesh(starGeometry(0.34, 0.1), new THREE.MeshBasicMaterial({ color: 0xffffff }), PMAX);
  projMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); projMesh.setColorAt(0, _c); projMesh.count = 0; projMesh.frustumCulled = false;
  scene.add(projMesh);
  const projs = [];

  function fire(x, z, ang, o) {
    if (projs.length >= PMAX) return;
    const sp = o.speed || 17;
    projs.push({ x, z, vx: Math.cos(ang) * sp, vz: Math.sin(ang) * sp, life: o.life || 1.2, dmg: o.dmg, pierce: o.pierce || 0, hit: new Set(),
      color: new THREE.Color(o.color || '#ff9a6a'), rainbow: !!o.rainbow, size: o.size || 1, spin: Math.random() * 6, chain: o.chain || 0, homing: o.homing || 0 });
  }

  function updateProjectiles(dt, t, onHit) {
    let n = 0;
    for (let i = projs.length - 1; i >= 0; i--) {
      const p = projs[i]; p.life -= dt;
      if (p.homing) {
        const tg = enemies.nearest(p.x, p.z, 6);
        if (tg) { const a = Math.atan2(tg.z - p.z, tg.x - p.x), cur = Math.atan2(p.vz, p.vx), sp = Math.hypot(p.vx, p.vz);
          const na = cur + Math.atan2(Math.sin(a - cur), Math.cos(a - cur)) * Math.min(1, dt * p.homing); p.vx = Math.cos(na) * sp; p.vz = Math.sin(na) * sp; }
      }
      p.x += p.vx * dt; p.z += p.vz * dt; p.spin += dt * 14;
      let dead = p.life <= 0 || Math.abs(p.x) > ARENA + 1 || Math.abs(p.z) > ARENA + 1;
      if (!dead) {
        enemies.query(p.x, p.z, 0.32 * p.size, (e) => {
          if (p.hit.has(e)) return true;
          p.hit.add(e); onHit(e, p);
          if (p.pierce-- <= 0) { dead = true; return false; }
          return true;
        });
      }
      if (p.rainbow) p.color.setHSL((t * 1.5 + p.spin * 0.05) % 1, 1, 0.6);
      if (Math.random() < 0.35 && p.life < 1.1) fx.sparks.emit({ x: p.x, y: 0.7, z: p.z }, p.color, 1, { speed: 0.6, size: 0.22 * p.size, life: 0.22, drag: 6 });
      if (dead) { projs[i] = projs[projs.length - 1]; projs.pop(); continue; }
    }
    for (const p of projs) {
      _q.setFromAxisAngle(_y, p.spin);
      _m.compose(_p.set(p.x, 0.7, p.z), _q, _s.setScalar(p.size));
      projMesh.setMatrixAt(n, _m);
      _c.copy(p.color).multiplyScalar(2.0); projMesh.setColorAt(n, _c); n++;
    }
    projMesh.count = n; projMesh.instanceMatrix.needsUpdate = true; if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;
  }

  /* ---------- Token（经验/上下文） ---------- */
  const TMAX = 1600;
  const tokMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }), TMAX);
  tokMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tokMesh.setColorAt(0, _c); tokMesh.count = 0; tokMesh.frustumCulled = false;
  scene.add(tokMesh);
  const toks = [];
  function dropTokens(x, z, n, big = false) {
    for (let i = 0; i < n && toks.length < TMAX; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * (big ? 7 : 2.5);
      toks.push({ x, z, y: 0.5, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 3 + Math.random() * 4, mag: false, val: big ? 3 : 1, age: 0, ph: Math.random() * 6 });
    }
  }
  function updateTokens(dt, t, player, magnetR, onCollect, vacuum = false) {
    let n = 0;
    for (let i = toks.length - 1; i >= 0; i--) {
      const k = toks[i]; k.age += dt;
      const dx = player.x - k.x, dz = player.z - k.z, d = Math.hypot(dx, dz);
      if (!k.mag && (d < magnetR || vacuum) && k.age > 0.3) k.mag = true;
      if (k.mag) {
        const sp = 9 + k.age * 14; k.vx += ((dx / d) * sp - k.vx) * Math.min(1, dt * 8); k.vz += ((dz / d) * sp - k.vz) * Math.min(1, dt * 8);
        if (d < 0.7) { onCollect(k.val); toks[i] = toks[toks.length - 1]; toks.pop(); continue; }
      } else { k.vx *= Math.exp(-3 * dt); k.vz *= Math.exp(-3 * dt); }
      k.vy -= 18 * dt; k.y += k.vy * dt; if (k.y < 0.3) { k.y = 0.3; k.vy = Math.abs(k.vy) * 0.4; }
      k.x += k.vx * dt; k.z += k.vz * dt;
    }
    for (const k of toks) {
      _q.setFromAxisAngle(_y, t * 3 + k.ph);
      _m.compose(_p.set(k.x, k.y + Math.sin(t * 4 + k.ph) * 0.08, k.z), _q, _s.setScalar(k.val > 1 ? 1.6 : 1));
      tokMesh.setMatrixAt(n, _m);
      _c.setRGB(1.7, 0.72, 0.38); if (k.val > 1) _c.setRGB(1.9, 1.4, 0.45);
      tokMesh.setColorAt(n, _c); n++;
    }
    tokMesh.count = n; tokMesh.instanceMatrix.needsUpdate = true; if (tokMesh.instanceColor) tokMesh.instanceColor.needsUpdate = true;
  }

  /* ---------- 特殊掉落 ---------- */
  const PICK_DEFS = {
    yolo: { color: '#ff3b30', label: '--dangerously-skip-permissions' },
    heal: { color: '#8fcf6a', label: '/usage reset' },
    magnet: { color: '#4ec9ff', label: 'WebFetch(*)' },
  };
  const pickups = [];
  function dropPickup(kind, x, z) {
    const D = PICK_DEFS[kind];
    const g = new THREE.Group();
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(D.color).multiplyScalar(2.2) }));
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(D.color), wireframe: true, transparent: true, opacity: 0.8 }));
    const lbl = labelSprite(D.label, D.color); lbl.position.y = 1.3;
    g.add(cube, shell, lbl); g.position.set(x, 0.8, z); scene.add(g);
    pickups.push({ kind, g, cube, shell, x, z, age: 0 });
    fx.rings.pillar({ x, z }, D.color, { r: 0.6, h: 10, life: 1 });
  }
  function updatePickups(dt, t, player, onPick) {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i]; p.age += dt;
      p.g.position.y = 0.8 + Math.sin(t * 3) * 0.15;
      p.cube.rotation.set(t * 1.3, t * 2, 0); p.shell.rotation.set(-t, -t * 0.7, 0);
      if (Math.random() < 0.3) fx.sparks.emit({ x: p.x, y: 0.8, z: p.z }, PICK_DEFS[p.kind].color, 1, { speed: 2, up: 3, size: 0.25, life: 0.6 });
      if ((player.x - p.x) ** 2 + (player.z - p.z) ** 2 < 1.4 || p.age > 30) {
        scene.remove(p.g); pickups.splice(i, 1);
        if (p.age <= 30) onPick(p.kind, p);
      }
    }
  }

  /* ---------- 子代理小蟹 Task(subagent) ---------- */
  const SUB_COLORS = [['haiku', PALETTE.haiku], ['sonnet', PALETTE.sonnet], ['opus', PALETTE.opus], ['fable', PALETTE.fable]];
  const subs = [];
  function addSubagent() {
    const [name, color] = SUB_COLORS[subs.length % SUB_COLORS.length];
    const c = makeClawd(color, 0.5);
    c.mat.emissiveIntensity = 0.35;
    const lbl = labelSprite(name, color); lbl.position.y = 1.5 / 0.5; lbl.scale.multiplyScalar(1.6);
    c.root.add(lbl);
    scene.add(c.root);
    subs.push({ c, name, color, fireT: Math.random(), ang: (subs.length / 4) * Math.PI * 2, x: 0, z: 0 });
    return name;
  }
  function updateSubagents(dt, t, player, stats) {
    subs.forEach((s, i) => {
      s.ang += dt * 1.4;
      const a = s.ang + (i / subs.length) * Math.PI * 2;
      const tx = player.x + Math.cos(a) * 2.3, tz = player.z + Math.sin(a) * 2.3;
      const px = s.x, pz = s.z;
      s.x += (tx - s.x) * Math.min(1, dt * 8); s.z += (tz - s.z) * Math.min(1, dt * 8);
      s.c.root.position.set(s.x, 0, s.z);
      animateClawd(s.c, t + i, dt, Math.min(1, Math.hypot(s.x - px, s.z - pz) / dt / 4));
      s.fireT -= dt;
      if (s.fireT <= 0) {
        const tg = enemies.nearest(s.x, s.z, 13);
        if (tg) { s.fireT = 0.55 / stats.fireMul; fire(s.x, s.z, Math.atan2(tg.z - s.z, tg.x - s.x), { dmg: stats.dmg * 0.7, color: s.color, size: 0.75, pierce: stats.pierce }); }
        else s.fireT = 0.2;
      }
    });
  }

  /* ---------- TodoWrite 环绕块 ---------- */
  const todoGeo = checkboxGeometry(0.09);
  const todoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0x222222 });
  const todos = [];
  function addTodo() { const m = new THREE.Mesh(todoGeo, todoMat); m.castShadow = true; scene.add(m); todos.push({ m, hitT: new Map() }); }
  function updateTodos(dt, t, player, dmg, onHit) {
    todos.forEach((o, i) => {
      const a = t * 2.6 + (i / todos.length) * Math.PI * 2, r = 3.1;
      const x = player.x + Math.cos(a) * r, z = player.z + Math.sin(a) * r;
      o.m.position.set(x, 0.75 + Math.sin(t * 5 + i) * 0.12, z);
      o.m.rotation.set(0.5, -a, 0.2);
      if (Math.random() < 0.4) fx.sparks.emit(o.m.position, '#8fcf6a', 1, { speed: 0.5, size: 0.22, life: 0.3 });
      enemies.query(x, z, 0.5, (e) => {
        const last = o.hitT.get(e) || -9;
        if (t - last > 0.4) { o.hitT.set(e, t); onHit(e, dmg, x, z); }
        return true;
      });
      if (o.hitT.size > 200) o.hitT.clear();
    });
  }

  /* ---------- ultrathink 激光 ---------- */
  const beamGeo = new THREE.BoxGeometry(1, 1, 1); beamGeo.translate(0.5, 0, 0);
  const beams = [0, 1, 2, 3, 4, 5].map(() => {
    const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; scene.add(m); return m;
  });
  let beamTick = 0;
  function updateBeams(dt, t, player, active, dmg, onHit) {
    const n = 6, len = 15;
    beams.forEach((b, i) => {
      b.visible = active;
      if (!active) return;
      const a = t * 1.7 + (i / n) * Math.PI * 2;
      b.position.set(player.x, 0.8, player.z);
      b.rotation.set(0, -a, 0);
      const w = 0.22 + Math.sin(t * 30 + i) * 0.06;
      b.scale.set(len, w, w);
      b.material.color.setHSL((t * 0.8 + i / n) % 1, 1, 0.6).multiplyScalar(1.7);
      if (Math.random() < 0.6) { const d = Math.random() * len; fx.sparks.emit({ x: player.x + Math.cos(a) * d, y: 0.8, z: player.z + Math.sin(a) * d }, b.material.color.clone().multiplyScalar(0.5), 1, { speed: 3, up: 2, size: 0.3, life: 0.4 }); }
    });
    if (!active) return;
    beamTick -= dt;
    if (beamTick > 0) return;
    beamTick = 0.1;
    sfx.laser();
    const angs = [...Array(n)].map((_, i) => t * 1.7 + (i / n) * Math.PI * 2);
    enemies.query(player.x, player.z, len, (e) => {
      const ea = Math.atan2(e.z - player.z, e.x - player.x), d = Math.hypot(e.x - player.x, e.z - player.z);
      for (const a of angs) { const da = Math.abs(Math.atan2(Math.sin(ea - a), Math.cos(ea - a))); if (da * d < e.r + 0.4) { onHit(e, dmg, player.x, player.z); break; } }
      return true;
    });
  }

  function clear() {
    projs.length = 0; toks.length = 0;
    for (const p of pickups) scene.remove(p.g); pickups.length = 0;
    for (const s of subs) scene.remove(s.c.root); subs.length = 0;
    for (const o of todos) scene.remove(o.m); todos.length = 0;
    projMesh.count = 0; tokMesh.count = 0; beams.forEach((b) => (b.visible = false));
  }

  return {
    fire, updateProjectiles, dropTokens, updateTokens, dropPickup, updatePickups, addSubagent, updateSubagents, addTodo, updateTodos, updateBeams, clear,
    get subCount() { return subs.length; }, get todoCount() { return todos.length; }, get tokenCount() { return toks.length; },
  };
}
