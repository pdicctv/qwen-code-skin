/* ==========================================================================
   千问大小姐 · Ambient Engine  (ambientEngine.js)
   --------------------------------------------------------------------------
   进入主界面后让画面持续「活着」：
   · 背景层：主题物理微粒（星尘 / 珍珠 / 赛博光雨 / 樱瓣 / 金箔墨点 / 萤火）
     受光标排斥 + 光标速度风场扰动（qwen-skin.js 实际使用的效果）
   · 可选前景层：光标拖尾、主题能量爆发、连线。仅在调用方传入 `over`
     画布并通过 setFlags 开启 trail / bursts 时生效；qwen-skin.js 自己用
     #qwen-skin-fx 绘制鼠标光轨与点击涟漪，因此这里不传 over 画布。
   · 公开 API：init / configure / burst / setFlags / pause
   旧插件里的 [data-glow] / [data-magnetic] 微交互与 --px/--py 视差变量
   在当前集成里没有任何 CSS 消费方，已移除（视差由 qwen-skin.js 自己的
   --qs-px / --qs-py 引擎负责）。
   ========================================================================== */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[(Math.random() * arr.length) | 0];
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function hexRgb(hex) {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (hex, a) => { const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; };

  /* ---------------- sprite cache ---------------- */
  const cache = new Map();
  function spr(key, size, paint) {
    if (cache.has(key)) return cache.get(key);
    const c = document.createElement('canvas'); c.width = c.height = size;
    paint(c.getContext('2d'), size); cache.set(key, c); return c;
  }
  const glow = hex => spr('g' + hex, 48, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, rgba(hex, 0.9));
    gr.addColorStop(0.45, rgba(hex, 0.22)); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const soft = hex => spr('s' + hex, 48, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, rgba(hex, 0.75)); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const star = hex => spr('st' + hex, 48, (g, s) => {
    const c = s / 2;
    const gr = g.createRadialGradient(c, c, 0, c, c, c * 0.45);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = 'lighter';
    [[s, 1.8], [1.8, s]].forEach(([w, h]) => {
      const lg = w > h ? g.createLinearGradient(0, c, s, c) : g.createLinearGradient(c, 0, c, s);
      lg.addColorStop(0, rgba(hex, 0)); lg.addColorStop(0.5, 'rgba(255,255,255,0.95)'); lg.addColorStop(1, rgba(hex, 0));
      g.fillStyle = lg; g.fillRect(c - w / 2, c - h / 2, w, h);
    });
  });
  const petal = hex => spr('p' + hex, 32, (g, s) => {
    g.translate(s / 2, s / 2);
    const gr = g.createLinearGradient(0, -12, 0, 12);
    gr.addColorStop(0, '#fff4f8'); gr.addColorStop(0.6, hex); gr.addColorStop(1, rgba(hex, 0.7));
    g.fillStyle = gr; g.beginPath();
    g.moveTo(0, 12); g.bezierCurveTo(10, 5, 8, -8, 2.6, -12); g.lineTo(0, -9); g.lineTo(-2.6, -12); g.bezierCurveTo(-8, -8, -10, 5, 0, 12);
    g.fill();
  });
  const pearl = hex => spr('pe' + hex, 32, (g, s) => {
    const c = s / 2;
    const gr = g.createRadialGradient(c - 4, c - 5, 1, c, c, c * 0.85);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, rgba(hex, 0.9)); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, c * 0.85, 0, TAU); g.fill();
  });

  /* ---------------- presets ---------------- */
  const PRESETS = {
    stardust: { count: 74, blend: 'lighter' },
    pearls: { count: 44, blend: 'source-over' },
    cyber: { count: 64, blend: 'lighter' },
    sakura: { count: 40, blend: 'source-over' },
    inkgold: { count: 38, blend: 'source-over' },
    embers: { count: 56, blend: 'lighter' }
  };

  let root, under, over = null, ug, og = null, W = 0, H = 0, dpr = 1;
  let left = 0, top = 0, underDirty = false, overDirty = false;
  let cfg = null, preset = null;
  let parts = [], trail = [], fx = [], rings = [], cyberPath = [];
  let raf = 0, paused = false, last = 0;
  const flags = { particles: true, trail: true, bursts: true };
  const ptr = { x: -9999, y: -9999, vx: 0, vy: 0, inside: false };

  function resize() {
    if (!root) return;
    const r = root.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    left = r.left; top = r.top;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    (over ? [under, over] : [under]).forEach(c => {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      c.style.width = W + 'px'; c.style.height = H + 'px';
    });
    ug.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (og) og.setTransform(dpr, 0, 0, dpr, 0, 0);
    underDirty = false; overDirty = false;
  }

  function spawn(initial) {
    const t = cfg.type, cols = cfg.colors;
    const p = {
      x: Math.random() * W, y: initial ? Math.random() * H : 0,
      vx: 0, vy: 0, bx: 0, by: 0,
      r: 1, a: rand(0.25, 0.8), ph: Math.random() * TAU, rot: Math.random() * TAU, vr: rand(-1, 1),
      col: pick(cols), depth: rand(0.35, 1), kind: 0
    };
    switch (t) {
      case 'stardust':
        p.r = Math.random() < 0.88 ? rand(0.6, 1.8) : rand(2.4, 3.6); p.kind = p.r > 2.2 ? 1 : 0;
        p.bx = rand(-4, 4); p.by = rand(-10, -3); if (!initial) p.y = H + 10; break;
      case 'pearls':
        p.kind = Math.random() < 0.6 ? 0 : 1; p.r = p.kind ? rand(4, 7) : rand(1.6, 3.6);
        p.bx = rand(-6, 6); p.by = rand(5, 14); if (!initial) p.y = -10; break;
      case 'cyber':
        p.kind = Math.random() < 0.75 ? 0 : 1; p.r = p.kind ? rand(1.2, 2.4) : rand(8, 26);
        p.bx = 0; p.by = p.kind ? rand(-12, -4) : rand(60, 160); p.a = rand(0.12, 0.45);
        if (!initial) p.y = p.kind ? H + 10 : -30; break;
      case 'sakura':
        p.r = rand(5, 10); p.bx = rand(-28, -12); p.by = rand(12, 26);
        if (!initial) { p.y = -14; p.x = Math.random() * W * 1.3; } break;
      case 'inkgold':
        p.kind = Math.random() < 0.55 ? 0 : 1; p.r = p.kind ? rand(6, 16) : rand(0.8, 2.2);
        p.a = p.kind ? rand(0.05, 0.12) : rand(0.4, 0.9);
        p.bx = rand(3, 9); p.by = rand(-3, 3); if (!initial) p.x = -16; break;
      case 'embers':
        p.r = rand(1, 2.8); p.bx = rand(-4, 4); p.by = rand(-14, -5); if (!initial) p.y = H + 10; break;
    }
    p.vx = p.bx; p.vy = p.by;
    return p;
  }

  function configure(next) {
    cfg = next && next.type ? next : null;
    preset = cfg ? PRESETS[cfg.type] || PRESETS.stardust : null;
    parts = [];
    if (cfg && root) {
      resize();
      const n = Math.round((cfg.count || preset.count) * Math.min(1.4, (W * H) / (1200 * 800)));
      for (let i = 0; i < n; i++) parts.push(spawn(true));
    }
    root && root.setAttribute('data-ambient', cfg ? cfg.type : 'none');
    wake();
  }

  /* ---------------- interaction ---------------- */
  function onMove(e) {
    if (!root) return;
    /* Particles and the optional foreground trail are the only pointer
     * consumers; when both are off a pointer move costs nothing. */
    const pointerEffects = (flags.trail && og) || !!(cfg && flags.particles && parts.length);
    if (!pointerEffects) return;
    /* left/top come from the cached rect kept in resize(); reading layout on
     * every pointermove is unnecessary for a full-window fixed root. */
    const x = e.clientX - left, y = e.clientY - top;
    const inside = x >= 0 && y >= 0 && x <= W && y <= H;
    ptr.inside = inside;
    if (!inside) { ptr.x = ptr.y = -9999; ptr.vx = ptr.vy = 0; return; }
    const dx = x - (ptr.x < -999 ? x : ptr.x), dy = y - (ptr.y < -999 ? y : ptr.y);
    ptr.vx = dx; ptr.vy = dy; ptr.x = x; ptr.y = y;
    if (flags.trail && og && cfg && !paused && !reduce()) emitTrail(x, y, Math.hypot(dx, dy));
    wake();
  }
  function onLeave() { ptr.inside = false; ptr.vx = ptr.vy = 0; ptr.x = ptr.y = -9999; wake(); }

  function emitTrail(x, y, dist) {
    const t = cfg.type;
    const n = Math.min(4, Math.floor(dist / 7) + (Math.random() < 0.5 ? 1 : 0));
    if (t === 'cyber') {
      const lastP = cyberPath[cyberPath.length - 1];
      if (lastP && Math.hypot(lastP.x - x, lastP.y - y) > 90) cyberPath = [];
      cyberPath.push({ x, y, life: 0.42 }); if (cyberPath.length > 40) cyberPath.shift();
    }
    if (dist > 120) return;
    for (let i = 0; i < n; i++) {
      const f = i / Math.max(1, n);
      trail.push({
        x: x - ptr.vx * f + rand(-3, 3), y: y - ptr.vy * f + rand(-3, 3),
        vx: rand(-14, 14) - ptr.vx * 0.6, vy: rand(-14, 14) - ptr.vy * 0.6 + (t === 'embers' ? -18 : 0),
        life: rand(0.45, 0.85), max: 0, s: rand(5, 11), rot: Math.random() * TAU, vr: rand(-4, 4), col: pick(cfg.colors), kind: Math.random()
      });
      trail[trail.length - 1].max = trail[trail.length - 1].life;
    }
    if (trail.length > 260) trail.splice(0, trail.length - 260);
  }

  /** Theme energy burst at client coords (send button / mode switch / skin land). */
  function burst(clientX, clientY, opts = {}) {
    if (!root || !og || !cfg || !flags.bursts || reduce()) return;
    const r = root.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const power = opts.power || 1;
    rings.push({ x, y, r: 4, max: (opts.radius || 120) * power, life: 0.7, t: 0, col: cfg.colors[0] });
    if (power > 1.2) rings.push({ x, y, r: 2, max: 70 * power, life: 0.9, t: -0.08, col: cfg.colors[1] || cfg.colors[0] });
    const n = Math.round((opts.count || 26) * power);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rand(-0.2, 0.2), v = rand(80, 260) * Math.sqrt(power);
      fx.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.6, 1.1), max: 0, s: rand(5, 12), rot: Math.random() * TAU, vr: rand(-6, 6), col: pick(cfg.colors), kind: Math.random() });
      fx[fx.length - 1].max = fx[fx.length - 1].life;
    }
    wake();
  }

  /* ---------------- loop ---------------- */
  /* Only schedule a frame when there is something to advance: live particles
   * or a foreground trail/fx/burst.  With every effect off, wake() is a no-op. */
  function hasWork() {
    if (underDirty || (og && overDirty)) return true;
    if (cfg && flags.particles && parts.length && !reduce()) return true;
    return !!(og && cfg && (trail.length || fx.length || rings.length || cyberPath.length));
  }
  function wake() { if (!raf && root && !document.hidden && !paused && hasWork()) { last = performance.now(); raf = requestAnimationFrame(tick); } }

  function drawShape(g, p, s, a, type, isFx) {
    g.globalAlpha = a;
    switch (type) {
      case 'stardust': {
        const sp = (p.kind > 0.6 || isFx) ? star(p.col) : glow(p.col);
        g.drawImage(sp, p.x - s / 2, p.y - s / 2, s, s); break;
      }
      case 'pearls':
        if (p.kind > 0.55) {
          const c = Math.cos(p.rot), sn = Math.sin(p.rot);
          g.setTransform(dpr * c, dpr * sn, -dpr * sn * 0.6, dpr * c * 0.6, dpr * p.x, dpr * p.y);
          g.drawImage(petal(p.col), -s / 2, -s / 2, s, s); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else g.drawImage(pearl(p.col), p.x - s / 2, p.y - s / 2, s, s);
        break;
      case 'cyber':
        if (p.kind > 0.5) { g.fillStyle = p.col; g.fillRect(p.x - s * 0.18, p.y - s * 0.18, s * 0.36, s * 0.36); }
        else g.drawImage(glow(p.col), p.x - s / 2, p.y - s / 2, s, s);
        break;
      case 'sakura': {
        const c = Math.cos(p.rot), sn = Math.sin(p.rot), flip = 0.35 + 0.65 * Math.abs(Math.sin(p.rot * 0.7));
        g.setTransform(dpr * c * flip, dpr * sn * flip, -dpr * sn, dpr * c, dpr * p.x, dpr * p.y);
        g.drawImage(petal(p.col), -s / 2, -s / 2, s, s); g.setTransform(dpr, 0, 0, dpr, 0, 0); break;
      }
      case 'inkgold':
        if (p.kind > 0.6) { g.drawImage(soft('#24314f'), p.x - s / 2, p.y - s / 2, s, s); }
        else g.drawImage(glow(p.col), p.x - s / 3, p.y - s / 3, s / 1.5, s / 1.5);
        break;
      default:
        g.drawImage(glow(p.col), p.x - s / 2, p.y - s / 2, s, s);
    }
  }

  function tick(now) {
    raf = 0;
    if (!root || paused || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    let busy = false;

    // ---- under layer: ambient particles
    if (underDirty) { ug.clearRect(0, 0, W, H); underDirty = false; }
    if (cfg && flags.particles && !reduce() && parts.length) {
      busy = true;
      underDirty = true;
      const t = cfg.type, time = now / 1000;
      ug.globalCompositeOperation = preset.blend;
      const mx = ptr.inside ? ptr.x : -9999, my = ptr.inside ? ptr.y : -9999;
      const R = 130;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy);
        if (d < R && d > 0.1) {
          const f = Math.pow(1 - d / R, 2);
          p.vx += (dx / d) * f * 520 * dt + ptr.vx * f * 0.9;
          p.vy += (dy / d) * f * 520 * dt + ptr.vy * f * 0.9;
        }
        p.vx += (p.bx - p.vx) * Math.min(1, dt * 1.6);
        p.vy += (p.by - p.vy) * Math.min(1, dt * 1.6);
        const sway = t === 'sakura' || t === 'pearls' ? Math.sin(time * 1.3 + p.ph) * 14 : t === 'embers' ? Math.sin(time * 2.1 + p.ph) * 9 : 0;
        p.x += (p.vx + sway) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y < -30) { Object.assign(p, spawn(false)); p.y = H + 20; }
        else if (p.y > H + 30) { Object.assign(p, spawn(false)); }
        if (p.x < -40) p.x = W + 30; else if (p.x > W * 1.35 + 40) p.x = -30;
        let a = p.a, s;
        if (t === 'stardust') { a *= 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(time * (1.2 + p.depth) + p.ph), 2); s = p.r * (p.kind ? 7 : 5); }
        else if (t === 'embers') { a *= 0.5 + 0.5 * Math.sin(time * 3 + p.ph) * Math.sin(time * 1.7 + p.ph * 2); s = p.r * 6; }
        else if (t === 'cyber' && p.kind === 0) {
          ug.globalAlpha = a; ug.fillStyle = p.col;
          ug.fillRect(p.x, p.y - p.r, 1, p.r); continue;
        } else s = p.r * (t === 'sakura' ? 2 : t === 'pearls' ? 2.6 : t === 'inkgold' ? 2.4 : 5);
        const op = { x: p.x, y: p.y, kind: p.kind, rot: p.rot, col: p.col };
        drawShape(ug, op, s, Math.max(0, a), t, false);
      }
      ug.globalAlpha = 1; ug.globalCompositeOperation = 'source-over';
    }

    // ---- over layer: trail, bursts, rings
    if (og && overDirty) { og.clearRect(0, 0, W, H); overDirty = false; }
    if (og && cfg && (trail.length || fx.length || rings.length || cyberPath.length)) {
      busy = true;
      overDirty = true;
      const t = cfg.type;
      og.globalCompositeOperation = cfg.ground === 'dark' ? 'lighter' : 'source-over';
      if (cyberPath.length > 1) {
        og.lineCap = 'round';
        for (let i = 1; i < cyberPath.length; i++) {
          const a = cyberPath[i - 1], b = cyberPath[i];
          og.globalAlpha = clamp(b.life / 0.42) * 0.85;
          og.strokeStyle = i % 2 ? cfg.colors[0] : (cfg.colors[1] || cfg.colors[0]);
          og.lineWidth = 2.4 * clamp(b.life / 0.42);
          og.beginPath(); og.moveTo(a.x, a.y); og.lineTo(b.x, b.y); og.stroke();
        }
        cyberPath.forEach(p => { p.life -= dt; });
        cyberPath = cyberPath.filter(p => p.life > 0);
      }
      const step = (arr, drag, grav, isFx) => {
        for (let i = arr.length - 1; i >= 0; i--) {
          const p = arr[i];
          p.life -= dt;
          if (p.life <= 0) { arr.splice(i, 1); continue; }
          p.vx *= Math.pow(drag, dt * 60); p.vy = p.vy * Math.pow(drag, dt * 60) + grav * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
          const k = p.life / p.max;
          let s = p.s * (t === 'sakura' ? 1.4 : t === 'inkgold' && p.kind > 0.6 ? 1.6 + (1 - k) * 2.2 : 1) * (0.5 + 0.5 * k);
          drawShape(og, p, s, k * (isFx ? 1 : 0.85), t, isFx);
        }
      };
      const grav = t === 'embers' ? -40 : t === 'sakura' || t === 'pearls' ? 30 : t === 'stardust' ? 18 : 0;
      step(trail, 0.9, grav, false);
      step(fx, 0.93, grav * 1.4, true);
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; r.t += dt;
        if (r.t < 0) continue;
        const k = clamp(r.t / r.life);
        if (k >= 1) { rings.splice(i, 1); continue; }
        const e = 1 - Math.pow(1 - k, 3);
        og.globalAlpha = (1 - k) * 0.8;
        og.strokeStyle = r.col; og.lineWidth = 2.2 * (1 - k) + 0.5;
        og.beginPath(); og.arc(r.x, r.y, 4 + e * r.max, 0, TAU); og.stroke();
        if (t === 'cyber') { og.strokeRect(r.x - e * r.max * 0.7, r.y - e * r.max * 0.7, e * r.max * 1.4, e * r.max * 1.4); }
      }
      og.globalAlpha = 1; og.globalCompositeOperation = 'source-over';
    }

    if (busy) raf = requestAnimationFrame(tick);
  }

  window.AmbientEngine = {
    init({ root: r, under: u, over: o }) {
      root = r; under = u; over = o || null;
      ug = under.getContext('2d'); og = over ? over.getContext('2d') : null;
      resize();
      if (window.ResizeObserver) new ResizeObserver(() => { resize(); wake(); }).observe(root);
      window.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('pointerleave', onLeave);
      root.addEventListener('pointerleave', onLeave);
      document.addEventListener('visibilitychange', wake);
    },
    configure,
    burst,
    setFlags(f) {
      Object.assign(flags, f);
      if (!flags.particles) { ug && ug.clearRect(0, 0, W, H); underDirty = false; }
      wake();
    },
    pause(v) { paused = !!v; if (!paused) wake(); }
  };
})();
