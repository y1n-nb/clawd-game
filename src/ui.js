// HUD / 界面：状态行加载动词、播报、气泡、权限弹窗式升级、暂停、结算
const $ = (id) => document.getElementById(id);

export const VERBS = [
  'Clauding', 'Flibbertigibbeting', 'Reticulating', 'Combobulating', 'Discombobulating', 'Moonwalking', 'Honking',
  'Schlepping', 'Noodling', 'Percolating', 'Marinating', 'Pondering', 'Smooshing', 'Wrangling', 'Vibing', 'Cogitating',
  'Finagling', 'Spelunking', 'Shimmying', 'Boondoggling', 'Bamboozling', 'Kerfuffling', 'Hullaballooing', 'Tomfoolering',
  'Scuttling', 'Sidestepping', 'Pinching', 'Molting', 'Clawding',
];
const GLYPHS = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];

export const PRAISE = [
  "You're absolutely right!", "You're absolutely correct!", 'Perfect!', 'Excellent question!', 'Brilliant catch!',
  "That's a great idea!", 'Absolutely!', "You're right to push back!", 'Great point!',
];
export const HURT_QUOTES = [
  "You're absolutely right! I made an error.", "You're absolutely right, that was a bug.", 'Great catch! Let me fix that.',
  'I apologize for the confusion.', "You're right, I should have tested that.", 'Ah, I see the issue now.',
];
const TIPS = [
  'Tip: Clawd 是螃蟹 🦀，不是章鱼，更不是龙虾 🦞',
  "Tip: Claude → Claw'd → Clawdbot → Moltbot → OpenClaw，一只 🦀 就这样变成了 🦞",
  "Tip: 被 bug 咬了，Clawd 只会说 \"You're absolutely right!\"",
  'Tip: 捡到红色的 --dangerously-skip-permissions 会进入 YOLO 模式',
  'Tip: 上下文满了会自动 /compact，顺手把满屏 bug 一起压缩掉',
  'Tip: 输入 ultrathink 真的会变彩虹色',
  'Tip: 螃蟹天生横着走，Space 横冲期间无敌',
  'Tip: Task(subagent) 会召唤 Opus / Sonnet / Haiku / Fable 配色的小蟹帮你打',
];
const GO_QUIPS = [
  "You're absolutely right! I should have dodged that.",
  'I apologize. The bugs were not, in fact, all fixed.',
  'Upgrade to Max for 20x more usage. (这一局的用量真的花光了)',
  'Compacting conversation… 失败：额度不足',
];

export function createUI() {
  const els = {
    hud: $('hud'), title: $('title'), levelup: $('levelup'), pause: $('pause'), gameover: $('gameover'),
    usageFill: $('usage-fill'), usagePct: $('usage-pct'), ctxFill: $('ctx-fill'), ctxPct: $('ctx-pct'), ctxLevel: $('ctx-level'),
    kills: $('st-kills'), time: $('st-time'), combo: $('st-combo'),
    boss: $('hud-boss'), bossName: $('boss-name'), bossFill: $('boss-fill'),
    ultra: $('hud-ultra'), ultraFill: $('ultra-fill'),
    glyph: $('spin-glyph'), verb: $('spin-verb'), meta: $('spin-meta'), modeline: $('modeline'),
    toasts: $('toasts'), announce: $('announce'), bubble: $('bubble'), flash: $('flash'),
  };
  let glyphI = 0, glyphT = 0, verbT = 0, bubbleT = 0, tipI = 0, flashA = 0;
  let lv = null; // 当前升级弹窗状态

  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.floor(n)));

  // 标题页：打字机效果的提示词 + 轮播 tip
  const promptText = 'fix all the bugs. make no mistakes.';
  let typed = 0;
  setInterval(() => { if (!els.title.classList.contains('hidden')) { typed = (typed + 1) % (promptText.length + 30); $('prompt-text').textContent = promptText.slice(0, Math.min(typed, promptText.length)); } }, 70);
  const nextTip = () => { $('tip').textContent = TIPS[tipI++ % TIPS.length]; };
  nextTip(); setInterval(nextTip, 3800);

  return {
    els, fmtTok,
    show(name) { for (const k of ['hud', 'title', 'levelup', 'pause', 'gameover']) els[k].classList.toggle('hidden', !(Array.isArray(name) ? name.includes(k) : name === k)); },

    hud(s) {
      els.usageFill.style.width = `${Math.min(100, s.usage)}%`;
      els.usagePct.textContent = `${Math.floor(s.usage)}%`;
      const left = Math.max(0, 100 - (s.ctx / s.ctxMax) * 100);
      els.ctxFill.style.width = `${100 - left}%`;
      els.ctxPct.textContent = `${Math.ceil(left)}%`;
      els.ctxLevel.textContent = `Lv ${s.level}`;
      els.kills.textContent = s.kills;
      els.time.textContent = fmtTime(s.time);
      els.combo.textContent = s.combo > 1 ? `×${s.combo}` : '0';
      els.ultraFill.style.width = `${s.ultraCharge * 100}%`;
      els.ultra.classList.toggle('ready', s.ultraCharge >= 1 && !s.ultraActive);
      els.ultraFill.style.backgroundPosition = `${(s.time * 60) % 200}% 0`;
      if (s.yolo > 0) { els.modeline.className = 'yolo'; els.modeline.textContent = `⏵⏵ bypass permissions on · ${s.yolo.toFixed(1)}s`; }
      else if (s.ultraActive) { els.modeline.className = 'ultra'; els.modeline.textContent = `✻ ultrathink · effort: max · ${s.ultraLeft.toFixed(1)}s`; }
      else { els.modeline.className = ''; els.modeline.textContent = s.ultraCharge >= 1 ? '按 Q 输入 ultrathink' : '? for shortcuts'; }
    },

    spinner(dt, s) {
      glyphT += dt; verbT += dt;
      if (glyphT > 0.12) { glyphT = 0; glyphI = (glyphI + 1) % GLYPHS.length; els.glyph.textContent = GLYPHS[glyphI]; }
      if (verbT > 3.2) { verbT = 0; els.verb.textContent = VERBS[(Math.random() * VERBS.length) | 0] + '…'; }
      els.meta.textContent = `(${fmtTime(s.time)} · ↑ ${fmtTok(s.tokens)} tokens · esc to interrupt)`;
    },
    setVerb(v) { els.verb.textContent = v; verbT = 0; },

    boss(b) {
      if (!b) { els.boss.classList.add('hidden'); return; }
      els.boss.classList.remove('hidden');
      els.bossName.textContent = b.name;
      els.bossFill.style.width = `${Math.max(0, b.hp / b.maxHp) * 100}%`;
    },

    announce(text, { sub = '', rainbow = false } = {}) {
      els.announce.innerHTML = '';
      const d = document.createElement('div');
      d.innerHTML = `<span class="a ${rainbow ? 'rainbow' : ''}"></span>${sub ? '<span class="sub"></span>' : ''}`;
      d.querySelector('.a').textContent = text;
      if (sub) d.querySelector('.sub').textContent = sub;
      els.announce.appendChild(d);
    },

    toast(title, sub = 'Done') {
      const t = document.createElement('div'); t.className = 'toast';
      t.innerHTML = '<div><span class="dot">⏺</span> <span class="t"></span></div><div class="sub"></div>';
      t.querySelector('.t').textContent = title; t.querySelector('.sub').textContent = '⎿  ' + sub;
      els.toasts.prepend(t);
      setTimeout(() => t.remove(), 3800);
      while (els.toasts.children.length > 5) els.toasts.lastChild.remove();
    },

    say(text, dur = 1.8) { els.bubble.textContent = text; els.bubble.classList.remove('hidden'); bubbleT = dur; },
    bubbleAt(x, y, dt) {
      if (bubbleT <= 0) return;
      bubbleT -= dt;
      els.bubble.style.left = `${x}px`; els.bubble.style.top = `${y}px`;
      if (bubbleT <= 0) els.bubble.classList.add('hidden');
    },
    hideBubble() { bubbleT = 0; els.bubble.classList.add('hidden'); },

    flash(alpha = 0.6) { flashA = Math.max(flashA, alpha); },
    tick(dt) {
      if (flashA <= 0) return;
      flashA = Math.max(0, flashA - dt * 2.4);
      els.flash.style.opacity = flashA.toFixed(3);
    },

    /* 权限弹窗式升级：返回 Promise<选中的下标> */
    levelup(options, level, { auto = false } = {}) {
      const box = $('lv-opts'); box.innerHTML = '';
      const prefixes = ['Yes', "Yes, and don't ask again", 'Yes, allow all edits during this session'];
      $('lv-sub').textContent = auto
        ? '⚠ --dangerously-skip-permissions：权限已跳过，自动选择中…'
        : `Clawd molted! (Lv ${level}) 还是一只 🦀，不是 🦞`;
      options.forEach((o, i) => {
        const d = document.createElement('div'); d.className = 'opt' + (i === 0 ? ' sel' : '');
        d.innerHTML = `<div><span class="arrow">❯</span>${i + 1}. ${prefixes[i]} · <span class="tool"></span> <span class="m lvl"></span></div><div class="desc"></div>`;
        d.querySelector('.tool').textContent = o.tool;
        d.querySelector('.lvl').textContent = o.rank ? `(rank ${o.rank})` : '';
        d.querySelector('.desc').textContent = o.desc;
        d.addEventListener('mouseenter', () => lv && lv.select(i));
        d.addEventListener('click', () => lv && lv.choose(i));
        box.appendChild(d);
      });
      this.show(['hud', 'levelup']);
      return new Promise((resolve) => {
        lv = {
          sel: 0,
          select(i) { this.sel = i; [...box.children].forEach((c, k) => c.classList.toggle('sel', k === i)); },
          choose(i) { lv = null; resolve(i); },
        };
        if (auto) {
          const pick = (Math.random() * options.length) | 0;
          setTimeout(() => lv && lv.select(pick), 350);
          setTimeout(() => lv && lv.choose(pick), 1100);
        }
      });
    },
    levelKey(e) {
      if (!lv) return false;
      if (['1', '2', '3'].includes(e.key)) { const i = Number(e.key) - 1; if (i < $('lv-opts').children.length) lv.choose(i); return true; }
      const n = $('lv-opts').children.length;
      if (e.key === 'ArrowUp' || e.key === 'w') { lv.select((lv.sel + n - 1) % n); return true; }
      if (e.key === 'ArrowDown' || e.key === 's') { lv.select((lv.sel + 1) % n); return true; }
      if (e.key === 'Enter' || e.key === ' ') { lv.choose(lv.sel); return true; }
      return true;
    },

    gameover(s) {
      $('go-quip').textContent = GO_QUIPS[(Math.random() * GO_QUIPS.length) | 0];
      const rows = [
        ['Bugs fixed', s.kills], ['Tokens', fmtTok(s.tokens)], ['Time', fmtTime(s.time)], ['Level', s.level],
        ['Max combo', `×${s.maxCombo}`], ['Auto-compacts', s.compacts], ['Bosses merged', s.bosses], ['"absolutely right"', `${s.rights} 次`],
      ];
      $('go-stats').innerHTML = rows.map(([k, v]) => `<span class="m">${k}</span><span class="o">${v}</span>`).join('');
      this.show(['hud', 'gameover']);
    },
  };
}
