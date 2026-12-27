// 游戏核心：状态机、玩家、开火、升级、压缩、ultrathink、YOLO、导演系统、镜头
import * as THREE from 'three';
import { makeClawd, animateClawd, PALETTE } from './voxel.js';
import { ARENA } from './world.js';
import { createEnemies } from './enemies.js';
import { createWeapons } from './weapons.js';
import { createAfterimages } from './fx.js';
import { sfx, setIntensity, startMusic, initAudio, toggleMute } from './audio.js';
import { PRAISE, HURT_QUOTES } from './ui.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const CLAWD_COL = new THREE.Color(PALETTE.clawd);

export function createGame({ scene, camera, world, fx, post, ui }) {
  const clawd = makeClawd();
  scene.add(clawd.root);
  const ghosts = createAfterimages(scene, clawd);
  const P = new THREE.Vector3(), V = new THREE.Vector3();
  const keys = new Set();
  let S = null, trauma = 0, clock = 0, titleWaveT = 0;
  const camPos = new THREE.Vector3(0, 6, 9), camLook = new THREE.Vector3();
  const CAM_OFF = new THREE.Vector3(0, 12.5, 9.5);

  const hooks = {
    difficulty: () => (S ? S.time / 60 * 0.35 + S.level * 0.04 : 0),
    onKill, onPlayerHit, onBossSpawn, onBossAttack,
  };
  const enemies = createEnemies(scene, hooks);
  const weapons = createWeapons(scene, fx, enemies, sfx);

  /* ================= 升级池（权限弹窗里的“工具调用”） ================= */
  const UPGRADES = [
    { id: 'sub', tool: 'Task(spawn subagent)', max: 4, desc: () => `召唤子代理小蟹（${['haiku', 'sonnet', 'opus', 'fable'][weapons.subCount]} 配色），绕着你自动开火`, apply: () => { const n = weapons.addSubagent(); ui.toast(`Task(spawn ${n}-clawd)`, 'Subagent online · 正在并行修 bug'); } },
    { id: 'multi', tool: 'Bash(fork)', max: 6, desc: () => '每次多发射 1 颗 ✻', apply: () => S.stats.multishot++ },
    { id: 'rate', tool: 'Edit(fire_rate.ts)', max: 8, desc: () => '射速 +22%', apply: () => (S.stats.fireMul *= 1.22) },
    { id: 'dmg', tool: '/model opus', max: 8, desc: () => '伤害 +30%（更聪明地修 bug）', apply: () => (S.stats.dmg *= 1.3) },
    { id: 'pierce', tool: 'Grep(--pierce)', max: 5, desc: () => '✻ 可多穿透 1 只 bug', apply: () => S.stats.pierce++ },
    { id: 'magnet', tool: 'WebFetch(tokens/*)', max: 4, desc: () => 'token 吸取范围 +50%', apply: () => (S.stats.magnet *= 1.5) },
    { id: 'todo', tool: 'TodoWrite', max: 6, desc: () => '新增一个环绕的 ☑ 待办方块，碰到 bug 就勾掉', apply: () => weapons.addTodo() },
    { id: 'chain', tool: 'MCP(lightning-server)', max: 4, desc: () => '命中时有几率触发链式闪电', apply: () => S.stats.chain++ },
    { id: 'hooks', tool: 'Hooks(PostToolUse: explode)', max: 4, desc: () => 'bug 死亡时爆炸，连锁波及周围', apply: () => S.stats.hooks++ },
    { id: 'fast', tool: '/fast', max: 4, desc: () => '移速 +12%，横冲冷却 -15%', apply: () => { S.stats.speed *= 1.12; S.stats.dashCd *= 0.85; } },
    { id: 'plan', tool: 'Plan mode', max: 4, desc: () => 'ultrathink 充能速度 +35%', apply: () => (S.stats.plan *= 1.35) },
    { id: 'homing', tool: 'Read(bug_locations.md)', max: 3, desc: () => '✻ 获得追踪能力', apply: () => (S.stats.homing += 2.5) },
    { id: 'heal', tool: 'Sleep(5h)', max: 99, desc: () => '等额度重置：立刻恢复 40% 用量', apply: () => (S.usage = Math.max(0, S.usage - 40)) },
  ];

  function rollUpgrades() {
    const pool = UPGRADES.filter((u) => (S.ranks[u.id] || 0) < u.max && (u.id !== 'heal' || S.usage > 25));
    const out = [];
    if (S.usage > 60 && pool.some((u) => u.id === 'heal')) out.push(pool.find((u) => u.id === 'heal'));
    while (out.length < 3 && out.length < pool.length) { const u = pick(pool); if (!out.includes(u)) out.push(u); }
    return out.map((u) => ({ ...u, desc: u.desc(), rank: (S.ranks[u.id] || 0) + 1 }));
  }

  /* ================= 状态 ================= */
  function freshState() {
    return {
      mode: 'title', time: 0, usage: 0, ctx: 0, ctxMax: 36, level: 1, kills: 0, tokens: 0, combo: 0, comboT: 0, maxCombo: 0,
      ultraCharge: 0, ultraActive: false, ultraLeft: 0, yolo: 0, compacts: 0, bosses: 0, rights: 0,
      fireT: 0, inv: 0, dashT: 0, dashCdT: 0, dashDx: 1, dashDz: 0, ghostT: 0, yoloFireT: 0, yoloAng: 0, hitFlash: 0, armT: 0,
      spawnAcc: 0, nextBoss: 80, nextSwarm: 38, lastPickup: 0, timeScale: 1, slowTarget: 1, compactT: 0, boomed: false, deathT: 0, introT: 0,
      autoSkip: false, explosions: [], bossBoom: null,
      stats: { fireRate: 3.2, fireMul: 1, dmg: 1.5, multishot: 1, pierce: 0, magnet: 2.6, speed: 6.4, chain: 0, hooks: 0, plan: 1, homing: 0, dashCd: 0.9 },
      ranks: {},
    };
  }
  S = freshState();

  /* ================= 工具函数 ================= */
  const shake = (a) => { trauma = Math.min(1, trauma + a); };
  const _v = new THREE.Vector3();
  function toScreen(x, y, z) { _v.set(x, y, z).project(camera); return { x: (_v.x + 1) / 2, y: (_v.y + 1) / 2, px: ((_v.x + 1) / 2) * innerWidth, py: ((1 - _v.y) / 2) * innerHeight }; }
  function shockwave(x, z, str = 1) { const s = toScreen(x, 0, z); post.shockAt(s.x, s.y, str); }

  function praise(rainbow = false, sub = '') { ui.announce(pick(PRAISE), { rainbow, sub }); S.rights++; sfx.announce(); }

  /* ================= 敌人回调 ================= */
  function onKill(e) {
    if (e.isBoss) return bossDeath(e);
    const T = e.T, pos = { x: e.x, y: 0.5 * e.scale, z: e.z };
    S.kills++; S.combo++; S.comboT = 2.6; S.maxCombo = Math.max(S.maxCombo, S.combo);
    if (!S.ultraActive) S.ultraCharge = Math.min(1, S.ultraCharge + 0.011 * S.stats.plan);
    fx.debris.burst(pos, [T.pal.shell, T.pal.shell, T.pal.head, T.pal.spot], Math.round(10 * e.scale + 6), { speed: 4 + e.scale * 2, up: 5 + e.scale * 2, size: 0.1 * Math.max(1, e.scale * 0.8) });
    fx.sparks.emit(pos, [T.pal.spot, '#ffffff', '#ffb38a'], 14, { speed: 7, size: 0.4, life: 0.5 });
    fx.rings.ring(pos, T.pal.spot, { r1: 1.6 * e.scale, life: 0.35 });
    weapons.dropTokens(e.x, e.z, T.tokens);
    sfx.kill(e.type === 'leak');
    if (e.type === 'leak') { for (let i = 0; i < 3; i++) enemies.spawn('bug', e.x + rnd(-1, 1), e.z + rnd(-1, 1), { age: 0.2 }); world.addWave(e.x, e.z, 0.5); shake(0.15); }
    if (S.stats.hooks) S.explosions.push({ x: e.x, z: e.z, r: 1.4 + 0.4 * S.stats.hooks, dmg: S.stats.dmg * (0.8 + 0.5 * S.stats.hooks), d: 0.08 });
    if (S.combo % 30 === 0) praise(S.ultraActive, `combo ×${S.combo}`);
    // 掉落
    const since = S.time - S.lastPickup;
    if (since > 25 && Math.random() < 0.012) { S.lastPickup = S.time; weapons.dropPickup(pick(['yolo', 'yolo', 'heal', 'magnet']), e.x, e.z); }
  }

  function onPlayerHit(dmg, src) {
    if (S.mode !== 'play' || S.inv > 0 || S.dashT > 0 || S.yolo > 0) return false;
    S.usage += dmg; S.inv = 0.8; S.hitFlash = 1; S.combo = 0;
    const dx = P.x - src.x, dz = P.z - src.z, d = Math.hypot(dx, dz) || 1;
    V.x += (dx / d) * 9; V.z += (dz / d) * 9;
    shake(0.45); sfx.hurt(); ui.flash(0.25);
    fx.sparks.emit({ x: P.x, y: 0.8, z: P.z }, ['#ff5a4e', '#ffffff'], 24, { speed: 8, size: 0.45, life: 0.5 });
    ui.say(pick(HURT_QUOTES)); S.rights++;
    if (S.usage >= 100) { S.usage = 100; die(); }
    return true;
  }

  function onBossSpawn(b) {
    sfx.boss(); shake(0.6);
    ui.announce(`⚠ ${b.name}`, { sub: b.def.sub });
    ui.toast('Bash(npm test)', '✗ 1 critical failure · boss 出现');
    fx.rings.pillar(b, '#ff3b30', { r: 3, h: 24, life: 1.6 });
    world.addWave(b.x, b.z, 2); shockwave(b.x, b.z, 1);
    ui.setVerb('Panicking…');
  }

  function onBossAttack(b, kind) {
    const pos = { x: b.x, y: 1, z: b.z };
    if (kind === 'ring') { sfx.bossShot(); fx.rings.ring(pos, '#ff3b30', { r1: 5, life: 0.5 }); }
    else if (kind === 'shot') sfx.bossShot();
    else if (kind === 'telegraph') { fx.rings.ring(pos, '#ff3b30', { r0: 6, r1: 2, life: 0.7, thick: 1.5 }); }
    else if (kind === 'slam') { shake(0.5); world.addWave(b.x, b.z, 1.6); fx.rings.ring(pos, '#ffb14e', { r1: 8, life: 0.6 }); fx.debris.burst(pos, ['#3a3633', '#5a524b'], 30, { speed: 7, up: 9 }); sfx.kill(true); }
    else if (kind === 'summon') { fx.sparks.emit(pos, ['#ff3b30', '#ffcc33'], 60, { speed: 9, size: 0.5, life: 0.8 }); }
    else if (kind === 'blink') { fx.sparks.emit(pos, ['#4ec9ff', '#ffffff'], 80, { speed: 10, size: 0.5, life: 0.7 }); fx.rings.ring(pos, '#4ec9ff', { r1: 5, life: 0.4 }); sfx.zap(); }
    else if (kind === 'trail') fx.sparks.emit(pos, ['#ff3b30', '#ffb14e'], 3, { speed: 2, size: 0.6, life: 0.5 });
  }

  function bossDeath(b) {
    S.bosses++; S.timeScale = 0.2; S.bossBoom = { x: b.x, z: b.z, t: 0, n: 0 };
    weapons.dropTokens(b.x, b.z, 40, true);
    weapons.dropPickup('heal', b.x + 2, b.z); weapons.dropPickup('yolo', b.x - 2, b.z);
    enemies.clearBullets();
    ui.boss(null);
    ui.announce("You're absolutely right!", { rainbow: true, sub: `${b.name} resolved ✓  ·  1 file changed, 9999 deletions(-)` });
    S.rights++; sfx.announce();
    ui.toast('Bash(git merge --continue)', 'Merged · all checks passed');
    S.ultraCharge = Math.min(1, S.ultraCharge + 0.5);
  }

  /* ================= 投射物命中 ================= */
  function hitEnemy(e, dmg, fromX, fromZ, color = '#ffb38a') {
    enemies.damage(e, dmg, e.x - fromX, e.z - fromZ);
    fx.sparks.emit({ x: e.x, y: 0.6, z: e.z }, [color, '#ffffff'], 4, { speed: 4, size: 0.3, life: 0.25 });
    sfx.hit();
    if (e.isBoss && Math.random() < 0.1) S.ultraCharge = Math.min(1, S.ultraCharge + 0.01);
  }
  function onProjHit(e, p) {
    hitEnemy(e, p.dmg, p.x - p.vx, p.z - p.vz, p.color);
    if (S.stats.chain && Math.random() < 0.18 + 0.07 * S.stats.chain) chainLightning(e, 2 + S.stats.chain);
  }
  function chainLightning(from, n) {
    const hit = new Set([from]); let cur = from;
    for (let k = 0; k < n; k++) {
      let best = null, bd = 1e9;
      enemies.query(cur.x, cur.z, 5.5, (e) => { if (!hit.has(e)) { const d = (e.x - cur.x) ** 2 + (e.z - cur.z) ** 2; if (d < bd) { bd = d; best = e; } } return true; });
      if (!best) break;
      fx.lightning.bolt({ x: cur.x, y: 0.7, z: cur.z }, { x: best.x, y: 0.7, z: best.z });
      fx.sparks.emit({ x: best.x, y: 0.7, z: best.z }, ['#9fe0ff', '#ffffff'], 8, { speed: 5, size: 0.35, life: 0.3 });
      hit.add(best); hitEnemy(best, S.stats.dmg * 0.9, cur.x, cur.z, '#9fe0ff'); cur = best;
    }
    sfx.zap();
  }

  /* ================= 特殊能力 ================= */
  function activateUltra() {
    S.ultraActive = true; S.ultraLeft = 8; S.ultraCharge = 0;
    ui.announce('ultrathink', { rainbow: true, sub: 'Thinking harder… (effort: max)' });
    sfx.ultra(); ui.flash(0.5); shake(0.4); setIntensity(1);
    fx.rings.ring(P, '#ffffff', { r1: 14, life: 0.8, thick: 2 }); fx.rings.pillar(P, '#ffffff', { r: 1.5, h: 20, life: 1 });
    world.addWave(P.x, P.z, 1.8); shockwave(P.x, P.z, 1.2);
    ui.setVerb('Ultrathinking…');
  }
  function activateYolo() {
    S.yolo = 7; S.autoSkip = true;
    ui.announce('⚠ YOLO MODE', { sub: '--dangerously-skip-permissions · 下次升级将自动批准' });
    sfx.yolo(); ui.flash(0.4); shake(0.5);
    fx.rings.ring(P, '#ff3b30', { r1: 10, life: 0.6, thick: 2 });
    ui.toast('Bash(claude --dangerously-skip-permissions)', 'Permissions bypassed · 无敌 7 秒');
    ui.say('YOLO! 🦀');
  }

  function triggerCompact() {
    S.mode = 'compacting'; S.compactT = 0; S.boomed = false;
    ui.announce('Compacting conversation…', { sub: 'Context left until auto-compact: 0%' });
    ui.setVerb('Compacting…');
    sfx.compact(); S.slowTarget = 0.35;
  }

  function compactBoom() {
    S.boomed = true;
    ui.flash(0.85); shake(1); setTimeout(() => shake(0.4), 250);
    shockwave(P.x, P.z, 2);
    world.addWave(P.x, P.z, 3); setTimeout(() => world.addWave(P.x, P.z, 2), 180); setTimeout(() => world.addWave(P.x, P.z, 1.2), 380);
    fx.rings.ring(P, '#ffffff', { r1: 30, life: 1.1, thick: 3 }); fx.rings.ring(P, '#d77757', { r1: 22, life: 0.9, thick: 2 });
    fx.rings.pillar(P, '#ffd2bf', { r: 2.5, h: 30, life: 1.2 });
    fx.sparks.emit({ x: P.x, y: 1, z: P.z }, ['#ffffff', '#d77757', '#ffd2bf'], 400, { speed: 26, size: 0.6, life: 1.1, drag: 1.8 });
    for (const e of [...enemies.list]) if ((e.x - P.x) ** 2 + (e.z - P.z) ** 2 < 26 * 26) enemies.damage(e, 99999, e.x - P.x, e.z - P.z, 3);
    if (enemies.boss) enemies.damage(enemies.boss, enemies.boss.maxHp * 0.12);
    enemies.clearBullets();
    sfx.kill(true);
  }

  async function openLevelup() {
    S.mode = 'levelup';
    const opts = rollUpgrades();
    const auto = S.autoSkip; S.autoSkip = false;
    const i = await ui.levelup(opts, S.level, { auto });
    const u = opts[i];
    S.ranks[u.id] = (S.ranks[u.id] || 0) + 1;
    UPGRADES.find((x) => x.id === u.id).apply();
    sfx.select(); sfx.levelup();
    if (u.id !== 'sub') ui.toast(u.tool, auto ? 'Auto-approved (permissions skipped)' : 'Approved · ' + u.desc);
    ui.show('hud');
    S.mode = 'play'; S.inv = 1.5; S.slowTarget = 1;
    // 蜕壳特效
    fx.debris.burst({ x: P.x, y: 0.7, z: P.z }, [PALETTE.clawd, '#f0a07e', '#b5573a'], 60, { speed: 7, up: 9, size: 0.13 });
    fx.rings.ring(P, '#d77757', { r1: 7, life: 0.6, thick: 2 }); fx.rings.pillar(P, '#ffb38a', { r: 1, h: 16, life: 0.8 });
    ui.say(pick(['Molted! 还是 🦀 不是 🦞', "You're absolutely right! 这个升级很棒", 'Great choice!']));
  }

  function die() {
    S.mode = 'dying'; S.deathT = 0; S.slowTarget = 0.25; S.timeScale = 0.25;
    sfx.gameover(); shake(0.8); ui.flash(0.6);
    fx.debris.burst({ x: P.x, y: 0.7, z: P.z }, [PALETTE.clawd, '#b5573a'], 50, { speed: 5, up: 7 });
    ui.say("You've hit your usage limit…", 3);
    ui.setVerb('Rate-limited…');
  }

  /* ================= 开始 / 重开 ================= */
  function startGame() {
    initAudio(); startMusic();
    enemies.clear(); weapons.clear(); fx.debris.clear(); fx.sparks.clear();
    S = freshState(); S.mode = 'intro'; S.introT = 0;
    P.set(0, 0, 0); V.set(0, 0, 0);
    clawd.root.rotation.set(0, 0, 0);
    ui.show('hud'); ui.boss(null); ui.hideBubble();
    setIntensity(0);
  }

  /* ================= 输入 ================= */
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (S.mode === 'levelup') { ui.levelKey(e); return; }
    keys.add(k);
    if (k === 'm') toggleMute();
    if (S.mode === 'title' && (k === 'enter' || k === ' ')) { startGame(); return; }
    if (S.mode === 'over' && k === 'enter') { startGame(); return; }
    if (k === 'escape') {
      if (S.mode === 'play') { S.mode = 'paused'; ui.show(['hud', 'pause']); }
      else if (S.mode === 'paused') { S.mode = 'play'; ui.show('hud'); }
    }
    if (S.mode !== 'play') return;
    if (k === ' ' && S.dashCdT <= 0) dash();
    if (k === 'q' && S.ultraCharge >= 1 && !S.ultraActive) activateUltra();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  document.getElementById('go-retry').addEventListener('click', () => S.mode === 'over' && startGame());
  document.getElementById('title').addEventListener('click', () => S.mode === 'title' && startGame());

  function inputDir() {
    let x = 0, z = 0;
    if (keys.has('a') || keys.has('arrowleft')) x -= 1;
    if (keys.has('d') || keys.has('arrowright')) x += 1;
    if (keys.has('w') || keys.has('arrowup')) z -= 1;
    if (keys.has('s') || keys.has('arrowdown')) z += 1;
    const l = Math.hypot(x, z); return l ? { x: x / l, z: z / l } : null;
  }

  function dash() {
    const d = inputDir() || { x: Math.sign(V.x) || 1, z: 0 };
    S.dashDx = d.x; S.dashDz = d.z; S.dashT = 0.2; S.dashCdT = S.stats.dashCd;
    sfx.dash(); shake(0.12);
    fx.rings.ring(P, '#ffb38a', { r1: 2.4, life: 0.3 });
    fx.sparks.emit({ x: P.x, y: 0.4, z: P.z }, ['#ffb38a', '#ffffff'], 20, { speed: 5, size: 0.35, life: 0.4, dir: { x: -d.x, z: -d.z }, cone: 0.7 });
  }

  /* ================= 每帧逻辑 ================= */
  function updatePlayer(dt, t) {
    const st = S.stats;
    S.inv = Math.max(0, S.inv - dt); S.dashCdT -= dt; S.hitFlash = Math.max(0, S.hitFlash - dt * 4); S.armT -= dt;
    S.usage = Math.max(0, S.usage - dt * 0.25);
    const d = inputDir();
    if (S.dashT > 0) {
      S.dashT -= dt;
      V.set(S.dashDx * 24, 0, S.dashDz * 24);
      S.ghostT -= dt; if (S.ghostT <= 0) { S.ghostT = 0.025; ghosts.spawn(S.ultraActive ? `hsl(${(t * 300) % 360},100%,65%)` : '#ff9a70'); }
    } else {
      const tx = d ? d.x * st.speed : 0, tz = d ? d.z * st.speed : 0;
      const k = 1 - Math.exp(-14 * dt);
      V.x += (tx - V.x) * k; V.z += (tz - V.z) * k;
    }
    P.x = THREE.MathUtils.clamp(P.x + V.x * dt, -ARENA + 0.7, ARENA - 0.7);
    P.z = THREE.MathUtils.clamp(P.z + V.z * dt, -ARENA + 0.7, ARENA - 0.7);
    clawd.root.position.copy(P);
    const speed = Math.hypot(V.x, V.z);
    animateClawd(clawd, t, dt, Math.min(1, speed / 4), { lean: -V.x * 0.035, cheer: S.armT > 0 || S.ultraActive, squint: S.hitFlash > 0.3 });
    clawd.rig.rotation.x = V.z * 0.025;
    if (speed > 2 && Math.random() < 0.3) fx.sparks.emit({ x: P.x, y: 0.1, z: P.z }, '#6b5a50', 1, { speed: 1, size: 0.3, life: 0.4 });
    // 闪烁（无敌）
    clawd.root.visible = !(S.inv > 0 && S.inv < 0.8 && Math.floor(t * 20) % 2 === 0);

    // 自动开火
    S.fireT -= dt;
    if (S.fireT <= 0) {
      const tg = enemies.nearest(P.x, P.z, 15);
      if (tg) {
        S.fireT = 1 / (st.fireRate * st.fireMul * (S.ultraActive ? 2.5 : 1));
        const base = Math.atan2(tg.z - P.z, tg.x - P.x), n = st.multishot + (S.ultraActive ? 2 : 0);
        for (let i = 0; i < n; i++) weapons.fire(P.x, P.z, base + (i - (n - 1) / 2) * 0.15, { dmg: st.dmg, pierce: st.pierce + (S.ultraActive ? 3 : 0), rainbow: S.ultraActive, homing: st.homing });
        sfx.shoot(); S.armT = 0.1;
        fx.sparks.emit({ x: P.x + Math.cos(base) * 1.1, y: 0.7, z: P.z + Math.sin(base) * 1.1 }, ['#ffb38a'], 2, { speed: 4, size: 0.2, life: 0.15, dir: { x: Math.cos(base), z: Math.sin(base) }, cone: 0.5 });
      } else S.fireT = 0.05;
    }
    // YOLO 全方位弹幕
    if (S.yolo > 0) {
      S.yolo -= dt; S.yoloFireT -= dt;
      if (S.yoloFireT <= 0) { S.yoloFireT = 0.09; S.yoloAng += 0.23; for (let i = 0; i < 14; i++) weapons.fire(P.x, P.z, S.yoloAng + (i / 14) * Math.PI * 2, { dmg: st.dmg, color: '#ff3b30', pierce: 1, speed: 15 }); sfx.shoot(); }
      if (S.yolo <= 0) ui.toast('Permissions restored', '欢迎回到安全模式');
    }
    // ultrathink 计时
    if (S.ultraActive) { S.ultraLeft -= dt; if (S.ultraLeft <= 0) { S.ultraActive = false; setIntensity(0.4); ui.toast('ultrathink', 'Thought for 8s'); } }
    // 连击超时
    if (S.combo > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }
  }

  function updateClawdLook(t) {
    const m = clawd.mat;
    if (S.ultraActive) { m.color.setHSL((t * 0.6) % 1, 0.85, 0.62); m.emissive.copy(m.color); m.emissiveIntensity = 0.55; }
    else if (S.yolo > 0) { const k = 0.5 + 0.5 * Math.sin(t * 25); m.color.copy(CLAWD_COL).lerp(new THREE.Color('#ff2a2a'), k); m.emissive.set('#ff2a2a'); m.emissiveIntensity = 0.3 + k * 0.6; }
    else { m.color.copy(CLAWD_COL); m.emissive.copy(CLAWD_COL); m.emissiveIntensity = 0.08; }
    if (S.hitFlash > 0) { m.emissive.set('#ff6a5a'); m.emissiveIntensity = S.hitFlash * 0.7; }
    clawd.eyeMat.emissive.set(S.ultraActive ? '#ffffff' : '#000000'); clawd.eyeMat.emissiveIntensity = S.ultraActive ? 2 : 0;
  }

  function director(dt) {
    const t = S.time;
    const rate = (1.1 + t * 0.028 + S.level * 0.12) * (enemies.boss ? 0.4 : 1);
    S.spawnAcc += rate * dt;
    while (S.spawnAcc >= 1) {
      S.spawnAcc -= 1;
      if (enemies.list.length > 230) break;
      const r = Math.random();
      const type = t > 50 && r < 0.07 ? 'leak' : t > 30 && r < 0.27 ? 'race' : t > 65 && r < 0.36 ? 'flaky' : 'bug';
      enemies.spawnAround(P, type);
    }
    if (t > S.nextSwarm) {
      S.nextSwarm = t + 40;
      const n = 18 + S.level * 2;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; enemies.spawn(i % 3 ? 'bug' : 'race', THREE.MathUtils.clamp(P.x + Math.cos(a) * 13, -ARENA + 1, ARENA - 1), THREE.MathUtils.clamp(P.z + Math.sin(a) * 13, -ARENA + 1, ARENA - 1)); }
      ui.toast('Bash(npm test)', `✗ ${n} tests failing · 一圈 bug 正在包围你`);
      ui.setVerb('Panicking…');
    }
    if (t > S.nextBoss && !enemies.boss) { S.nextBoss = t + 100; const b = enemies.spawnBoss(P); }
  }

  function onCollect(val) {
    S.ctx += val; S.tokens += val * Math.round(rnd(800, 2400));
    sfx.pickup(Math.min(24, S.combo));
    fx.sparks.emit({ x: P.x, y: 0.9, z: P.z }, ['#ffb38a', '#ffe0c8'], 2, { speed: 2, size: 0.3, life: 0.3 });
    if (S.mode === 'play' && S.ctx >= S.ctxMax) triggerCompact();
  }

  function onPick(kind, p) {
    fx.rings.ring(p, kind === 'yolo' ? '#ff3b30' : kind === 'heal' ? '#8fcf6a' : '#4ec9ff', { r1: 4, life: 0.5, thick: 2 });
    if (kind === 'yolo') activateYolo();
    else if (kind === 'heal') { S.usage = Math.max(0, S.usage - 35); ui.toast('/usage', 'Limit reset · 用量 -35%'); sfx.levelup(); ui.say('额度重置了！'); }
    else if (kind === 'magnet') { S.vacuum = 1.2; ui.toast('WebFetch(*)', 'Fetched all tokens on screen'); sfx.select(); }
  }

  function updateExplosions(dt) {
    for (let i = S.explosions.length - 1; i >= 0; i--) {
      const x = S.explosions[i]; x.d -= dt; if (x.d > 0) continue;
      S.explosions.splice(i, 1);
      fx.rings.ring(x, '#ffb14e', { r1: x.r * 1.3, life: 0.35 });
      fx.sparks.emit({ x: x.x, y: 0.5, z: x.z }, ['#ffb14e', '#ff5a4e', '#ffffff'], 18, { speed: 8, size: 0.45, life: 0.4 });
      enemies.query(x.x, x.z, x.r, (e) => { if (!e.isBoss) enemies.damage(e, x.dmg, e.x - x.x, e.z - x.z, 1.5); else enemies.damage(e, x.dmg * 0.3); return true; });
      if (S.explosions.length > 60) S.explosions.length = 60;
    }
  }

  function updateBossBoom(dt) {
    const B = S.bossBoom; if (!B) return;
    B.t += dt;
    if (B.t > B.n * 0.09 && B.n < 12) {
      B.n++;
      const pos = { x: B.x + rnd(-2.5, 2.5), y: rnd(0.5, 2.5), z: B.z + rnd(-2.5, 2.5) };
      fx.debris.burst(pos, ['#e5484d', '#46a758', '#ffcc33', '#2a0d0f'], 40, { speed: 9, up: 12, size: 0.18 });
      fx.sparks.emit(pos, ['#ffffff', '#ffb14e', '#ff3b30'], 50, { speed: 12, size: 0.6, life: 0.7 });
      fx.rings.ring(pos, '#ffb14e', { r1: 6, life: 0.5 }); sfx.kill(true); shake(0.3);
    }
    if (B.n >= 12 && !B.final) {
      B.final = true;
      ui.flash(0.9); shake(1); shockwave(B.x, B.z, 2.2); world.addWave(B.x, B.z, 3);
      fx.rings.ring(B, '#ffffff', { r1: 28, life: 1.2, thick: 3 }); fx.rings.pillar(B, '#ffffff', { r: 4, h: 40, life: 1.4 });
      fx.debris.burst({ x: B.x, y: 1, z: B.z }, ['#e5484d', '#46a758', '#ffcc33', '#faf9f5'], 300, { speed: 16, up: 18, size: 0.2, life: 2.2 });
      fx.sparks.emit({ x: B.x, y: 1, z: B.z }, ['#ffffff', '#ffd2bf', '#ffb14e'], 500, { speed: 30, size: 0.7, life: 1.2, drag: 1.6 });
      S.bossBoom = null;
    }
  }

  function updateCamera(dt, t) {
    let tgt, look;
    if (S.mode === 'title') {
      const a = Math.sin(t * 0.3) * 0.9;
      tgt = _v.set(Math.sin(a) * 10, 3 + Math.sin(t * 0.4) * 0.4, Math.cos(a) * 10).clone();
      look = new THREE.Vector3(0, -0.2, 0);
      camPos.lerp(tgt, 1 - Math.exp(-3 * dt));
    } else {
      const zoom = S.ultraActive ? 0.82 : S.mode === 'compacting' ? 0.9 : 1;
      tgt = P.clone().addScaledVector(CAM_OFF, zoom);
      look = P.clone().add(new THREE.Vector3(0, 0, -1));
      const k = S.mode === 'intro' ? 1 - Math.exp(-2.5 * dt) : 1 - Math.exp(-6 * dt);
      camPos.lerp(tgt, k);
    }
    camLook.lerp(look, 1 - Math.exp(-6 * dt));
    trauma = Math.max(0, trauma - dt * 1.6);
    const sh = trauma * trauma;
    camera.position.set(camPos.x + Math.sin(t * 47) * sh * 0.9, camPos.y + Math.sin(t * 59 + 1) * sh * 0.6, camPos.z + Math.sin(t * 53 + 2) * sh * 0.9);
    camera.lookAt(camLook);
    camera.rotation.z += Math.sin(t * 37) * sh * 0.03;
  }

  /* ================= 主循环 ================= */
  function update(rawDt, t) {
    clock = t;
    S.timeScale += (S.slowTarget - S.timeScale) * Math.min(1, rawDt * 3);
    const dt = rawDt * S.timeScale;
    const mode = S.mode;

    if (mode === 'title') {
      P.set(0, 0, 0); clawd.root.position.set(0, 0, 0); clawd.root.scale.setScalar(1.6);
      animateClawd(clawd, t, rawDt, 0, { cheer: Math.sin(t * 0.8) > 0.6 });
      titleWaveT -= rawDt;
      if (titleWaveT <= 0) { titleWaveT = 2.2; world.addWave(0, 0, 0.9); fx.rings.ring({ x: 0, z: 0 }, '#d77757', { r1: 9, life: 1.2 }); }
      if (Math.random() < 0.5) fx.sparks.emit({ x: rnd(-6, 6), y: 0.1, z: rnd(-6, 6) }, ['#d77757', '#faf9f5', '#e0b84c'], 1, { speed: 0.5, up: 3, size: 0.35, life: 2, drag: 0.5 });
    } else if (mode === 'intro') {
      S.introT += rawDt;
      const k = Math.min(1, S.introT / 1.1);
      clawd.root.scale.setScalar(1.6 - 0.6 * k);
      animateClawd(clawd, t, rawDt, 0, { cheer: true });
      if (k >= 1) {
        S.mode = 'play'; S.slowTarget = 1;
        world.addWave(0, 0, 1.5); fx.rings.ring(P, '#d77757', { r1: 8, life: 0.6, thick: 2 }); shake(0.3);
        ui.say("You're absolutely right! Let me fix all the bugs.", 2.6); S.rights++;
        ui.toast('Read(src/**/*.ts)', 'Found 9,999+ bugs');
      }
    } else if (mode === 'play' || mode === 'compacting' || mode === 'dying') {
      if (mode !== 'dying') { S.time += dt; director(dt); }
      if (mode !== 'dying') updatePlayer(dt, t);
      else {
        S.deathT += rawDt;
        clawd.rig.rotation.z += (Math.PI / 2 - clawd.rig.rotation.z) * Math.min(1, rawDt * 3);
        if (S.deathT > 1.8) { S.mode = 'over'; S.slowTarget = 1; ui.gameover(S); }
      }
      const slow = S.ultraActive ? 0.5 : mode === 'compacting' ? 0.15 : 1;
      enemies.update(dt, t, P, slow);
      weapons.updateProjectiles(dt, t, onProjHit);
      if (S.vacuum > 0) S.vacuum -= dt;
      weapons.updateTokens(dt, t, P, S.stats.magnet, onCollect, mode === 'compacting' && S.boomed || S.vacuum > 0);
      weapons.updatePickups(dt, t, P, onPick);
      weapons.updateSubagents(dt, t, P, S.stats);
      weapons.updateTodos(dt, t, P, S.stats.dmg * 1.2, (e, d, x, z) => hitEnemy(e, d, x, z, '#8fcf6a'));
      weapons.updateBeams(dt, t, P, S.ultraActive, S.stats.dmg * 1.6, (e, d, x, z) => hitEnemy(e, d, x, z, '#ffffff'));
      updateExplosions(dt); updateBossBoom(dt);
      ui.boss(enemies.boss && !enemies.boss.dead ? enemies.boss : null);

      if (mode === 'compacting') {
        S.compactT += rawDt;
        if (!S.boomed) {
          for (const e of enemies.list) { const dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz); if (d > 2 && d < 24) { e.x += (dx / d) * rawDt * (6 + d * 0.8); e.z += (dz / d) * rawDt * (6 + d * 0.8); } }
          for (let i = 0; i < 12; i++) { const a = Math.random() * 6.28, r = rnd(8, 16); fx.sparks.emit({ x: P.x + Math.cos(a) * r, y: 0.6, z: P.z + Math.sin(a) * r }, ['#ffd2bf', '#d77757'], 1, { speed: r * 2.2, size: 0.4, life: 0.45, drag: 0.2, dir: { x: -Math.cos(a), z: -Math.sin(a) }, cone: 0.05 }); }
          if (S.compactT > 0.75) compactBoom();
        }
        if (S.compactT > 1.6) {
          S.ctx = 0; S.ctxMax = Math.round(S.ctxMax * 1.38 + 8); S.level++; S.compacts++;
          openLevelup();
        }
      }
    }
    // 外观
    updateClawdLook(t);
    ghosts.update(rawDt);
    fx.debris.update(mode === 'levelup' || mode === 'paused' ? 0 : dt);
    fx.sparks.update(mode === 'levelup' || mode === 'paused' ? 0 : dt);
    fx.rings.update(rawDt); fx.lightning.update(rawDt);

    const danger = S.yolo > 0 ? 1 : S.usage > 75 && mode === 'play' ? 0.35 + Math.sin(t * 6) * 0.15 : 0;
    const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * (132 / 60) / 2)), 8);
    world.update(t, rawDt, mode === 'title' ? new THREE.Vector3(0, 0, 0) : P, { ultra: S.ultraActive ? 1 : 0, danger, beat });
    post.update(rawDt, t, {
      aberr: 0.12 + trauma * 1.2 + (S.hitFlash || 0) * 0.8 + (S.ultraActive ? 0.25 : 0),
      rainbow: S.ultraActive ? 0.7 : 0, red: S.yolo > 0 ? 0.25 : S.usage > 75 ? 0.15 : 0, flash: 0, bloomBoost: S.ultraActive ? 0.25 : mode === 'compacting' ? 0.5 : 0,
    });
    updateCamera(rawDt, t);
    ui.tick(rawDt);

    if (mode !== 'title') {
      ui.hud(S); ui.spinner(rawDt, S);
      const s = toScreen(P.x, 2.0, P.z); ui.bubbleAt(s.px, s.py, rawDt);
    }
  }

  return { update, get state() { return S; } };
}
