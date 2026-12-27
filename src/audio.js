// Web Audio 合成音效 + 芯片风背景音乐（无任何音频文件）
let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
let muted = false, musicOn = false, nextNote = 0, step = 0, intensity = 0;
const lastPlay = {};

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  master = ctx.createGain(); master.gain.value = 0.55;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  loadSamples();
}

export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.55; return muted; }
export function setIntensity(v) { intensity = v; }

function throttle(name, ms) {
  const now = performance.now();
  if (lastPlay[name] && now - lastPlay[name] < ms) return true;
  lastPlay[name] = now; return false;
}

function tone({ type = 'square', f0 = 440, f1 = null, dur = 0.1, vol = 0.2, at = 0, bus = sfxBus, attack = 0.003 }) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.3, f0 = 2000, f1 = 200, q = 1, at = 0, type = 'lowpass', bus = sfxBus }) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.05);
}

export const sfx = {
  shoot() { if (throttle('shoot', 55)) return; tone({ type: 'square', f0: 880 + Math.random() * 200, f1: 440, dur: 0.06, vol: 0.05 }); },
  hit() { if (throttle('hit', 30)) return; noise({ dur: 0.06, vol: 0.12, f0: 4000, f1: 800, type: 'bandpass', q: 2 }); },
  kill(big = false) {
    if (throttle('kill', 25)) return;
    noise({ dur: big ? 0.6 : 0.22, vol: big ? 0.5 : 0.22, f0: big ? 3000 : 5000, f1: 120 });
    tone({ type: 'triangle', f0: big ? 180 : 320, f1: 40, dur: big ? 0.5 : 0.16, vol: big ? 0.4 : 0.14 });
  },
  pickup(n = 0) { if (throttle('pickup', 28)) return; const f = 660 * Math.pow(2, (n % 24) / 12); tone({ type: 'sine', f0: f, f1: f * 1.5, dur: 0.08, vol: 0.07 }); },
  hurt() { tone({ type: 'square', f0: 300, f1: 70, dur: 0.3, vol: 0.2 }); noise({ dur: 0.25, vol: 0.3, f0: 1500, f1: 100 }); },
  dash() { noise({ dur: 0.22, vol: 0.18, f0: 600, f1: 5000, type: 'bandpass', q: 3 }); },
  select() { tone({ type: 'square', f0: 660, dur: 0.05, vol: 0.08 }); tone({ type: 'square', f0: 990, dur: 0.08, vol: 0.08, at: 0.05 }); },
  levelup() { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone({ type: 'square', f0: 392 * Math.pow(2, s / 12), dur: 0.14, vol: 0.09, at: i * 0.06 })); },
  compact() {
    noise({ dur: 1.4, vol: 0.5, f0: 200, f1: 8000, type: 'bandpass', q: 1.5 });
    tone({ type: 'sine', f0: 50, f1: 30, dur: 1.4, vol: 0.7, at: 0.55, attack: 0.01 });
    noise({ dur: 1.2, vol: 0.6, f0: 6000, f1: 80, at: 0.55 });
  },
  ultra() { [0, 7, 12, 16, 19, 24, 28, 31].forEach((s, i) => tone({ type: 'sawtooth', f0: 220 * Math.pow(2, s / 12), dur: 0.5, vol: 0.06, at: i * 0.05 })); noise({ dur: 1.2, vol: 0.25, f0: 300, f1: 9000, type: 'bandpass', q: 2 }); },
  laser() { if (throttle('laser', 90)) return; tone({ type: 'sawtooth', f0: 1400, f1: 900, dur: 0.08, vol: 0.03 }); },
  zap() { if (throttle('zap', 60)) return; noise({ dur: 0.1, vol: 0.15, f0: 8000, f1: 2000, type: 'highpass' }); },
  boss() { for (let i = 0; i < 4; i++) { tone({ type: 'sawtooth', f0: 220, f1: 110, dur: 0.35, vol: 0.12, at: i * 0.45 }); tone({ type: 'square', f0: 233, f1: 116, dur: 0.35, vol: 0.08, at: i * 0.45 }); } },
  yolo() { tone({ type: 'sawtooth', f0: 110, f1: 880, dur: 0.6, vol: 0.15 }); noise({ dur: 0.6, vol: 0.3, f0: 100, f1: 4000, type: 'bandpass', q: 4 }); },
  announce() { tone({ type: 'triangle', f0: 523, dur: 0.1, vol: 0.12 }); tone({ type: 'triangle', f0: 784, dur: 0.18, vol: 0.12, at: 0.09 }); },
  bossShot() { if (throttle('bshot', 80)) return; tone({ type: 'square', f0: 200, f1: 600, dur: 0.12, vol: 0.06 }); },
  gameover() { [12, 7, 3, 0, -5].forEach((s, i) => tone({ type: 'triangle', f0: 330 * Math.pow(2, s / 12), dur: 0.35, vol: 0.14, at: i * 0.22 })); },
};

/* ---------- 真实录音（可选） ----------
 * assets/sfx/manifest.json 里登记的音效会优先用录音文件播放；没登记或没加载完就回退到上面的合成音。
 * 格式：{ "hit": { "files": ["hit_01.ogg", "hit_02.ogg"], "gain": 0.8, "rate": 0.08, "minGap": 30 } }
 * 键名 = 上面 sfx 里的函数名；"killBig" 专门给大怪/Boss 的击杀。rate = 随机变调幅度，minGap = 最小间隔(毫秒)。 */
const samples = {};
let samplesLoading = false;

export async function loadSamples(base = './assets/sfx/') {
  if (!ctx || samplesLoading) return 0;
  samplesLoading = true;
  try {
    const res = await fetch(base + 'manifest.json', { cache: 'no-store' });
    if (!res.ok) return 0;
    const man = await res.json();
    await Promise.all(Object.entries(man).map(async ([name, def]) => {
      const files = Array.isArray(def) ? def : def.files || [];
      const bufs = [];
      for (const f of files) {
        try {
          const data = await (await fetch(base + f)).arrayBuffer();
          bufs.push(await ctx.decodeAudioData(data));
        } catch (e) { console.warn('[audio] 无法加载', f, e.message); }
      }
      if (bufs.length) samples[name] = { bufs, gain: def.gain ?? 0.8, rate: def.rate ?? 0.06, minGap: def.minGap ?? 30, last: 0, prev: -1 };
    }));
  } catch (e) { console.warn('[audio] 采样清单读取失败，继续使用合成音', e.message); }
  return Object.keys(samples).length;
}
export const sampleNames = () => Object.keys(samples);

function playSample(key) {
  const s = samples[key];
  if (!s || !ctx) return false;
  const now = performance.now();
  if (now - s.last < s.minGap) return true; // 太密了：跳过，但不回退到合成音
  s.last = now;
  let i = (Math.random() * s.bufs.length) | 0;
  if (s.bufs.length > 1 && i === s.prev) i = (i + 1) % s.bufs.length; // 同一个不连播两次
  s.prev = i;
  const src = ctx.createBufferSource();
  src.buffer = s.bufs[i];
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * s.rate;
  const g = ctx.createGain(); g.gain.value = s.gain;
  src.connect(g); g.connect(sfxBus); src.start();
  return true;
}

const synthSfx = { ...sfx };
for (const k of Object.keys(synthSfx)) {
  sfx[k] = (...a) => {
    if (k === 'kill' && a[0] && playSample('killBig')) return;
    if (playSample(k)) return;
    synthSfx[k](...a);
  };
}

/* ---------- 背景音乐：Am - F - C - G，132 BPM ---------- */
const BPM = 132, STEP = 60 / BPM / 4;
const ROOTS = [57, 53, 48, 55]; // A3 F3 C3 G3
const ARP = [0, 3, 7, 12, 7, 3, 7, 10];
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function startMusic() { if (!ctx || musicOn) return; musicOn = true; nextNote = ctx.currentTime + 0.1; step = 0; scheduler(); }
export function stopMusic() { musicOn = false; }

function scheduler() {
  if (!musicOn || !ctx) return;
  while (nextNote < ctx.currentTime + 0.12) { playStep(step, nextNote - ctx.currentTime); step++; nextNote += STEP; }
  setTimeout(scheduler, 25);
}

function playStep(s, at) {
  const bar = Math.floor(s / 16) % 4, i = s % 16, root = ROOTS[bar];
  const minor = bar === 0 ? 3 : 4;
  // kick
  if (i % 4 === 0) tone({ type: 'sine', f0: 140, f1: 40, dur: 0.18, vol: 0.5, at, bus: musicBus });
  // hat
  if (i % 2 === 1) noise({ dur: 0.04, vol: 0.08, f0: 9000, f1: 7000, type: 'highpass', at, bus: musicBus });
  // snare
  if (i === 4 || i === 12) noise({ dur: 0.14, vol: 0.18, f0: 3000, f1: 900, type: 'bandpass', at, bus: musicBus });
  // bass
  if (i % 2 === 0) tone({ type: 'square', f0: midi(root - 12 + (i % 8 === 6 ? 12 : 0)), dur: STEP * 1.6, vol: 0.09, at, bus: musicBus });
  // arp (强度越高越密)
  if (intensity > 0.2 || i % 2 === 0) {
    const n = ARP[i % 8]; const off = n === 3 ? minor : n;
    tone({ type: intensity > 0.8 ? 'sawtooth' : 'square', f0: midi(root + 12 + off), dur: STEP * 0.9, vol: 0.035 + intensity * 0.02, at, bus: musicBus });
  }
  if (intensity > 0.6 && i % 4 === 2) tone({ type: 'triangle', f0: midi(root + 24 + 7), dur: STEP * 2, vol: 0.03, at, bus: musicBus });
}
