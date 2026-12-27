// 特效：体素碎片、加法混合火花、冲击环、闪电、残影、后期处理
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

/* ---------------- 体素碎片（受光照、有阴影、会弹跳） ---------------- */
export function createDebris(scene, max = 2600) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.0 });
  // 让碎片颜色本身也微微发光
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.35;');
  };
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.castShadow = true; mesh.count = 0; mesh.frustumCulled = false;
  scene.add(mesh);
  const P = [];
  const col = new THREE.Color();
  return {
    burst(pos, color, n = 20, { speed = 6, up = 6, size = 0.12, life = 1.4, spread = 0.4 } = {}) {
      for (let i = 0; i < n && P.length < max; i++) {
        const a = Math.random() * Math.PI * 2, s = rnd(0.3, 1) * speed;
        P.push({
          x: pos.x + rnd(-spread, spread), y: pos.y + rnd(0, spread), z: pos.z + rnd(-spread, spread),
          vx: Math.cos(a) * s, vy: rnd(0.4, 1) * up, vz: Math.sin(a) * s,
          rx: rnd(0, 6), ry: rnd(0, 6), wr: rnd(-12, 12), size: size * rnd(0.6, 1.4), life: life * rnd(0.6, 1.2), age: 0,
          color: col.set(Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color).clone(),
        });
      }
    },
    update(dt) {
      let n = 0;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i]; p.age += dt;
        if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
        p.vy -= 24 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.size * 0.5) { p.y = p.size * 0.5; p.vy *= -0.42; p.vx *= 0.72; p.vz *= 0.72; p.wr *= 0.7; }
        p.rx += p.wr * dt; p.ry += p.wr * 0.7 * dt;
        const k = p.age > p.life * 0.7 ? 1 - (p.age - p.life * 0.7) / (p.life * 0.3) : 1;
        _q.setFromEuler(_e.set(p.rx, p.ry, 0));
        _m.compose(_p.set(p.x, p.y, p.z), _q, _s.setScalar(p.size * k));
        mesh.setMatrixAt(n, _m); mesh.setColorAt(n, p.color); n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    clear() { P.length = 0; mesh.count = 0; },
  };
}

/* ---------------- 加法混合火花（GPU 点精灵） ---------------- */
export function createSparks(scene, max = 6000) {
  const pos = new Float32Array(max * 3), colr = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(colr, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: window.innerHeight * 0.5 } },
    vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale;
      void main() { vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main() { vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;
        float core = smoothstep(0.5, 0.0, r); float sq = step(max(abs(d.x), abs(d.y)), 0.22);
        gl_FragColor = vec4(vC * (core * core * 1.6 + sq * 0.9), vA * core); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  const P = [];
  const c = new THREE.Color();
  window.addEventListener('resize', () => { mat.uniforms.uScale.value = window.innerHeight * 0.5; });
  return {
    emit(p, color, n = 10, { speed = 5, size = 0.35, life = 0.6, gravity = 0, drag = 2.5, up = 0, spread = 0.1, dir = null, cone = 1 } = {}) {
      for (let i = 0; i < n && P.length < max; i++) {
        let vx, vy, vz;
        if (dir) {
          const a = Math.atan2(dir.z, dir.x) + rnd(-cone, cone), s = rnd(0.4, 1) * speed;
          vx = Math.cos(a) * s; vz = Math.sin(a) * s; vy = rnd(0, 1) * up;
        } else {
          const th = Math.random() * Math.PI * 2, ph = Math.acos(rnd(-1, 1)), s = rnd(0.3, 1) * speed;
          vx = Math.sin(ph) * Math.cos(th) * s; vy = Math.abs(Math.cos(ph)) * s * 0.7 + up * Math.random(); vz = Math.sin(ph) * Math.sin(th) * s;
        }
        c.set(Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color);
        P.push({ x: p.x + rnd(-spread, spread), y: p.y + rnd(-spread, spread), z: p.z + rnd(-spread, spread), vx, vy, vz, r: c.r, g: c.g, b: c.b,
          size: size * rnd(0.5, 1.3), life: life * rnd(0.6, 1.3), age: 0, gravity, drag });
      }
    },
    update(dt) {
      let n = 0;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i]; p.age += dt;
        if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
        const dr = Math.exp(-p.drag * dt);
        p.vx *= dr; p.vy = p.vy * dr - p.gravity * dt; p.vz *= dr;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.5; }
        const t = p.age / p.life;
        pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
        colr[n * 3] = p.r; colr[n * 3 + 1] = p.g; colr[n * 3 + 2] = p.b;
        size[n] = p.size * (1 - t * 0.6); alpha[n] = 1 - t * t;
        n++;
      }
      geo.setDrawRange(0, n);
      for (const k of ['position', 'color', 'size', 'alpha']) geo.attributes[k].needsUpdate = true;
    },
    clear() { P.length = 0; },
  };
}

/* ---------------- 冲击环 / 光柱 ---------------- */
export function createRings(scene, max = 40) {
  const geo = new THREE.RingGeometry(0.82, 1, 96, 1); geo.rotateX(-Math.PI / 2);
  const pool = [];
  for (let i = 0; i < max; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color() }, uA: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uA; varying vec2 vUv; void main(){ gl_FragColor = vec4(uColor * 2.2, uA); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; scene.add(m);
    pool.push({ m, age: 0, life: 1, r0: 0, r1: 1, on: false, thick: 1 });
  }
  const pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true); pillarGeo.translate(0, 0.5, 0);
  const pillars = [];
  for (let i = 0; i < 10; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(pillarGeo, mat); m.visible = false; scene.add(m);
    pillars.push({ m, age: 0, life: 1, on: false, r: 1 });
  }
  return {
    ring(pos, color, { r0 = 0.2, r1 = 6, life = 0.6, y = 0.08, thick = 1 } = {}) {
      const r = pool.find((p) => !p.on) || pool[0];
      Object.assign(r, { age: 0, life, r0, r1, on: true, thick });
      r.m.position.set(pos.x, y, pos.z); r.m.material.uniforms.uColor.value.set(color); r.m.visible = true;
    },
    pillar(pos, color, { r = 0.8, h = 14, life = 0.7 } = {}) {
      const p = pillars.find((q) => !q.on) || pillars[0];
      Object.assign(p, { age: 0, life, on: true, r });
      p.m.position.set(pos.x, 0, pos.z); p.m.scale.set(r, h, r); p.m.material.color.set(color).multiplyScalar(1.8); p.m.visible = true;
    },
    update(dt) {
      for (const r of pool) {
        if (!r.on) continue;
        r.age += dt; const t = r.age / r.life;
        if (t >= 1) { r.on = false; r.m.visible = false; continue; }
        const e = 1 - Math.pow(1 - t, 3);
        const s = r.r0 + (r.r1 - r.r0) * e;
        r.m.scale.set(s, 1, s);
        r.m.material.uniforms.uA.value = (1 - t) * r.thick;
      }
      for (const p of pillars) {
        if (!p.on) continue;
        p.age += dt; const t = p.age / p.life;
        if (t >= 1) { p.on = false; p.m.visible = false; continue; }
        p.m.material.opacity = (1 - t) * 0.8;
        const w = p.r * (1 - t * 0.7); p.m.scale.x = p.m.scale.z = w;
      }
    },
  };
}

/* ---------------- 闪电（MCP 链式） ---------------- */
export function createLightning(scene, maxSeg = 600) {
  const pos = new Float32Array(maxSeg * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(1.2, 2.2, 3.0), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat); lines.frustumCulled = false; scene.add(lines);
  const bolts = [];
  return {
    bolt(a, b, life = 0.18) {
      const pts = [], n = 8;
      for (let i = 0; i <= n; i++) {
        const t = i / n, j = i === 0 || i === n ? 0 : 0.45;
        pts.push(new THREE.Vector3(a.x + (b.x - a.x) * t + rnd(-j, j), a.y + (b.y - a.y) * t + rnd(-j, j) * 0.6, a.z + (b.z - a.z) * t + rnd(-j, j)));
      }
      bolts.push({ pts, age: 0, life });
    },
    update(dt) {
      let s = 0;
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i]; b.age += dt;
        if (b.age > b.life) { bolts.splice(i, 1); continue; }
        for (let k = 0; k < b.pts.length - 1 && s < maxSeg; k++, s++) {
          const p = b.pts[k], q = b.pts[k + 1];
          pos.set([p.x, p.y, p.z, q.x, q.y, q.z], s * 6);
        }
      }
      geo.setDrawRange(0, s * 2); geo.attributes.position.needsUpdate = true;
    },
  };
}

/* ---------------- 残影（横冲时） ---------------- */
export function createAfterimages(scene, clawd, max = 10) {
  const parts = [clawd.body, clawd.legsA, clawd.legsB, clawd.armL, clawd.armR];
  const pool = [];
  for (let i = 0; i < max; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const g = new THREE.Group();
    for (const p of parts) g.add(new THREE.Mesh(p.geometry, mat));
    g.visible = false; scene.add(g);
    pool.push({ g, mat, age: 0, life: 0.35, on: false });
  }
  let idx = 0;
  return {
    spawn(color = '#ff9a70', life = 0.35) {
      const a = pool[idx]; idx = (idx + 1) % max;
      clawd.root.updateMatrixWorld(true);
      a.g.children.forEach((m, i) => { m.matrixAutoUpdate = false; m.matrix.copy(parts[i].matrixWorld); });
      a.g.visible = true; a.on = true; a.age = 0; a.life = life; a.mat.color.set(color).multiplyScalar(1.6);
    },
    update(dt) {
      for (const a of pool) {
        if (!a.on) continue;
        a.age += dt; const t = a.age / a.life;
        if (t >= 1) { a.on = false; a.g.visible = false; continue; }
        a.mat.opacity = (1 - t) * 0.55;
      }
    },
  };
}

/* ---------------- 后期处理 ---------------- */
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uAberr: { value: 0.15 }, uRainbow: { value: 0 }, uRed: { value: 0 },
    uFlash: { value: 0 }, uShock: { value: new THREE.Vector4(0.5, 0.5, 0, 0) }, uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uAberr, uRainbow, uRed, uFlash; uniform vec4 uShock; uniform vec2 uRes;
    varying vec2 vUv;
    vec3 hueRot(vec3 c, float h){ const vec3 k = vec3(0.57735); float ca = cos(h); return c*ca + cross(k,c)*sin(h) + k*dot(k,c)*(1.0-ca); }
    void main(){
      vec2 uv = vUv;
      vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      vec2 d = (uv - uShock.xy) * asp; float dist = length(d);
      float ring = uShock.w * exp(-pow((dist - uShock.z) * 14.0, 2.0));
      uv -= normalize(d + 1e-5) / asp * ring * 0.04;
      vec2 c = uv - 0.5;
      float ab = uAberr * (0.3 + dot(c, c) * 2.5) + ring * 0.8;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ab * 0.025).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ab * 0.025).b;
      if (uRainbow > 0.001) {
        vec3 h = hueRot(col, (uv.x * 3.0 + uv.y * 2.0 - uTime * 2.0) * 1.3);
        col = mix(col, h * 1.2 + 0.03, uRainbow * 0.6);
      }
      col += ring * vec3(1.0, 0.62, 0.42) * 0.5;
      col = mix(col, col * vec3(1.35, 0.6, 0.55), uRed);
      float v = smoothstep(1.0, 0.28, length(c * vec2(1.0, 1.2)));
      col *= mix(0.45, 1.0, v);
      col += uRed * (1.0 - v) * vec3(0.4, 0.0, 0.0);
      col *= 0.965 + 0.035 * sin(vUv.y * uRes.y * 1.4);
      float n = fract(sin(dot(vUv * uRes + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.03;
      col += uFlash;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.8, 0.12, 0.9);
  composer.addPass(bloom);
  const final = new ShaderPass(FinalShader);
  composer.addPass(final);
  composer.addPass(new OutputPass());
  const resize = () => {
    composer.setSize(window.innerWidth, window.innerHeight);
    final.uniforms.uRes.value.set(window.innerWidth, window.innerHeight);
  };
  resize(); window.addEventListener('resize', resize);
  const shock = { t: 1, x: 0.5, y: 0.5, str: 0 };
  return {
    composer, bloom, final,
    shockAt(x, y, str = 1) { Object.assign(shock, { t: 0, x, y, str }); },
    update(dt, t, { aberr = 0.15, rainbow = 0, red = 0, flash = 0, bloomBoost = 0 } = {}) {
      const u = final.uniforms;
      u.uTime.value = t; u.uAberr.value = aberr; u.uRainbow.value = rainbow; u.uRed.value = red; u.uFlash.value = flash;
      shock.t += dt;
      u.uShock.value.set(shock.x, shock.y, shock.t * 1.1, shock.str * Math.max(0, 1 - shock.t / 1.1));
      bloom.strength = 0.75 + bloomBoost;
    },
  };
}
