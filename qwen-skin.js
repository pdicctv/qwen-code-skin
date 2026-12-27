/* Qwen Code Desktop · 千问大小姐 桌面换肤 — controller
 * Companion script for qwen-skin.css. All appearance changes are scoped to
 * html.qwen-skinned, so the restore button in the picker restores the
 * official look instantly without touching Qwen Code's own code.
 */
(function () {
  'use strict';

  var THEMES = window.QWEN_SKIN_THEMES || [];
  var THEME_KEY = 'qwen-code-skin.theme';
  var ENABLED_KEY = 'qwen-code-skin.enabled';
  var PREF_KEY = 'qwen-code-skin.prefs';
  var DEFAULT_THEME = 'velvet-veil';
  var ASSET_ROOT = '/assets/qwen-skin/';
  var root = document.documentElement;

  var state = { themeId: DEFAULT_THEME, enabled: true };
  var appliedTokenKeys = [];
  var DEFAULT_PREFS = {
    wpOpacity: 100, wpBlur: 0, surfaceOpacity: 80, bubbleOpacity: 80, scrimOpacity: 100, wpPosX: 32,
    radiusStyle: 'soft', mascotMode: 'none', mascotOpacity: 90,
    particlesEnabled: true, clickEffects: true, parallaxEnabled: true,
    introEnabled: true, introFrequency: 'session', hideUI: false, hideDock: false
  };
  var prefs = Object.assign({}, DEFAULT_PREFS);
  var prefSaveTimer = 0;
  function savePrefsNow() {
    if (prefSaveTimer) { window.clearTimeout(prefSaveTimer); prefSaveTimer = 0; }
    writeStorage(PREF_KEY, JSON.stringify(prefs));
  }
  function savePrefsSoon() {
    if (prefSaveTimer) return;
    prefSaveTimer = window.setTimeout(function () {
      prefSaveTimer = 0;
      writeStorage(PREF_KEY, JSON.stringify(prefs));
    }, 180);
  }
  function flushPrefsSave() {
    if (!prefSaveTimer) return;
    window.clearTimeout(prefSaveTimer);
    prefSaveTimer = 0;
    writeStorage(PREF_KEY, JSON.stringify(prefs));
  }
  var PREF_TOGGLES = [
    ['clickEffects', '点击鼠标特效'],
    ['particlesEnabled', '背景粒子与鼠标光轨'],
    ['parallaxEnabled', '2.5D 视差与呼吸活感'],
    ['introEnabled', '启动全屏开场动画'],
    ['hideUI', '隐藏界面（专注模式）<kbd class="qs-toggle-key">Ctrl+Shift+H</kbd>'],
    ['hideDock', '隐藏左下角「皮肤」按钮']
  ];
  var PREF_SLIDERS = [
    ['wpOpacity', '壁纸显示透明度', 10, 100, 1, '%'],
    ['wpBlur', '壁纸景深模糊', 0, 14, 1, ' px'],
    ['surfaceOpacity', '侧栏与输入框毛玻璃不透明度', 45, 98, 1, '%'],
    ['bubbleOpacity', '对话框透明度', 10, 100, 1, '%'],
    ['scrimOpacity', '居中阅读保护柔雾', 0, 100, 1, '%'],
    ['wpPosX', '壁纸横向构图对齐', 20, 100, 1, '%'],
    ['mascotOpacity', '挂件透明度', 20, 100, 1, '%']
  ];
  var PREF_SEGS = [
    ['radiusStyle', '组件圆角气质', [['soft', '柔和萌系'], ['balanced', '经典平衡'], ['sharp', '机能直角']]],
    ['mascotMode', '右下角陪伴挂件形态', [['none', '隐藏'], ['chibi', 'Q 版'], ['fullbody', '正比立绘']]],
    ['introFrequency', '开场播放频次', [['session', '每次启动'], ['daily', '每日首次'], ['always', '每次刷新']]]
  ];
  var ui = { layer: null, dock: null, quick: null, modal: null, dialog: null, closeBtn: null, toggleBtn: null, current: null, mascot: null, intro: null, hideHint: null };
  var VAULT_CFG = window.__QWEN_SKIN_VAULT__ || {};
  var VAULT_ORIGIN = VAULT_CFG.origin || 'http://127.0.0.1:43177';
  var VAULT_TOKEN = typeof VAULT_CFG.token === 'string' ? VAULT_CFG.token : '';
  var VAULT_NS = 'qwen-code-skin-vault';
  var vaultFrame = null, vaultConnected = false, vaultTimer = 0, importTimer = 0, importPending = false;

  /* Qwen Code picks a fresh random localhost port on every launch, and
   * localStorage is partitioned by port. Cookies are scoped by host only, so
   * they are what keeps the chosen look across restarts. localStorage is kept
   * as a fast/fallback copy for the current session. */
  function readCookie(key) {
    var parts = document.cookie ? document.cookie.split('; ') : [];
    for (var i = 0; i < parts.length; i++) {
      var idx = parts[i].indexOf('=');
      if (idx > 0 && parts[i].slice(0, idx) === key) {
        try { return decodeURIComponent(parts[i].slice(idx + 1)); }
        catch (e) { return parts[i].slice(idx + 1); }
      }
    }
    return null;
  }
  function readStorage(key) {
    var cookieValue = readCookie(key);
    if (cookieValue !== null) return cookieValue;
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeStorage(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* privacy mode */ }
    try { document.cookie = key + '=' + encodeURIComponent(value) + '; path=/; max-age=31536000; SameSite=Lax'; } catch (e) { /* cookies off */ }
  }
  function findTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return THEMES[0] || null;
  }
  function hasTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return true;
    return false;
  }
  function findExactTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return null;
  }
  /* Built-in themes use files served by Qwen Code; imported DIY themes carry
   * their normalized images as data URLs from the local skin vault. */
  /* Built-in themes point at deduplicated files below /assets/qwen-skin/shared/.
   * Their paths in themes.js are relative to that root. DIY themes use data: URLs. */
  function themeAsset(rel) {
    if (!rel) return '';
    if (/^(?:data:|blob:|https?:|\/)/i.test(rel)) return rel;
    return ASSET_ROOT + String(rel).replace(/^\.?\//, '');
  }
  function themeWallpaper(t) {
    if (t.wallpaperSrc !== undefined) return t.wallpaperSrc;
    return themeAsset(t.wallpaperImage || ('themes/' + t.id + '/wallpaper.jpg'));
  }
  function themeIntro(t) {
    if (t.introSrc) return t.introSrc;
    if (t.introImage) return themeAsset(t.introImage);
    if (t.custom) return themeWallpaper(t);
    return themeWallpaper(t);
  }
  function themeMascot(t, mode) {
    var full = mode === 'fullbody';
    if (t.custom) {
      if (full) return t.mascotFullSrc || t.mascotSrc || themeWallpaper(t);
      return t.mascotSrc || t.mascotFullSrc || themeWallpaper(t);
    }
    if (full) {
      if (t.mascotFullSrc) return t.mascotFullSrc;
      if (t.mascotSrc) return t.mascotSrc;
      if (t.mascotFull) return themeAsset(t.mascotFull);
      return ASSET_ROOT + 'shared/mascot-fullbody.png';
    }
    if (t.mascotSrc) return t.mascotSrc;
    return themeAsset(t.mascotImage) || (ASSET_ROOT + 'shared/mascot-chibi.png');
  }
  function themeThumbStyle(t) {
    var src = themeWallpaper(t);
    if (src) return 'background-image:url(&quot;' + esc(src) + '&quot;)';
    return 'background-image:linear-gradient(135deg,var(--ty-background-base),var(--ty-color-primary))';
  }
  try {
    var savedPrefs = JSON.parse(readStorage(PREF_KEY) || 'null');
    if (savedPrefs && typeof savedPrefs === 'object') {
      Object.keys(DEFAULT_PREFS).forEach(function (k) {
        if (typeof savedPrefs[k] === typeof DEFAULT_PREFS[k]) prefs[k] = savedPrefs[k];
      });
    }
  } catch (e) { /* keep defaults */ }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* deterministic per-theme RNG so the decorative particles don't jump on reload */
  function rngFor(text) {
    var seed = 2166136261;
    for (var i = 0; i < text.length; i++) { seed ^= text.charCodeAt(i); seed = Math.imul(seed, 16777619); }
    return function () {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function buildPetals(theme) {
    if (!ui.layer) return;
    var host = ui.layer.querySelector('.qs-petals');
    if (!host) return;
    host.textContent = '';
    var p = theme.particle || {};
    var colors = (p.colors && p.colors.length) ? p.colors : [theme.accent || '#ffffff'];
    var count = Math.max(8, Math.min(p.count || 24, 36));
    var kind = String(p.type || 'stardust');
    var isPetal = kind === 'sakura' || kind === 'inkgold';
    var rnd = rngFor(theme.id || 'qwen');
    for (var i = 0; i < count; i++) {
      var el = document.createElement('span');
      el.className = 'qs-petal' + (isPetal ? '' : ' qs-dot');
      /* one wind for all petals: enter from the upper-right, leave lower-left */
      el.style.setProperty('--x', (58 + rnd() * 42).toFixed(2) + 'vw');
      el.style.setProperty('--drift', (-(48 + rnd() * 38)).toFixed(2) + 'vw');
      el.style.setProperty('--size', (isPetal ? 7 + rnd() * 9 : 3 + rnd() * 5).toFixed(1) + 'px');
      el.style.setProperty('--dur', (15 + rnd() * 18).toFixed(1) + 's');
      el.style.setProperty('--delay', (-rnd() * 30).toFixed(1) + 's');
      el.style.setProperty('--color', colors[i % colors.length]);
      el.style.setProperty('--spin', ((rnd() * 720) - 360).toFixed(0) + 'deg');
      el.style.setProperty('--opacity', (0.38 + rnd() * 0.42).toFixed(2));
      host.appendChild(el);
    }
  }

  /* ---------------- mouse-tracking + living motion -----------------------
   * Pointer parallax is applied through --qs-px / --qs-py (CSS consumes it
   * on the wallpaper and aura).  A second, above-UI canvas paints the
   * pointer's trailing sparks and the click ripple / burst.  Both are
   * theme-aware (particle colours come from the active Qianwen skin) and
   * stop completely while the skin is off, the window is hidden, or the
   * user asked for reduced motion. */
  var motion = {
    ready: false, canvas: null, ctx: null, w: 0, h: 0, dpr: 1,
    nx: 0, ny: 0, sx: 0, sy: 0, x: -9999, y: -9999,
    trail: [], sparks: [], rings: [], raf: 0, last: 0,
    colors: ['#ffffff'], accent: '#ffffff', type: 'stardust', ground: 'dark', sprites: {}, fxDirty: false
  };
  var ambientReady = false;

  var reducedMotionQuery = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)')) || null;
  function prefersReducedMotion() {
    return !!(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function rgbaFromHex(hex, alpha) {
    var c = String(hex || '#ffffff').replace('#', '');
    if (c.length === 3) c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2);
    var n = parseInt(c, 16);
    if (isNaN(n)) return 'rgba(255,255,255,' + alpha + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function glowSprite(color) {
    if (motion.sprites[color]) return motion.sprites[color];
    var c = document.createElement('canvas');
    c.width = c.height = 48;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
    gr.addColorStop(0, 'rgba(255,255,255,.96)');
    gr.addColorStop(.24, rgbaFromHex(color, .9));
    gr.addColorStop(.52, rgbaFromHex(color, .32));
    gr.addColorStop(1, rgbaFromHex(color, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 48, 48);
    motion.sprites[color] = c;
    return c;
  }

  function setMotionTheme(t) {
    var p = (t && t.particle) || {};
    motion.colors = (p.colors && p.colors.length) ? p.colors.slice() : [(t && t.accent) || '#ffffff'];
    motion.accent = (t && t.accent) || motion.colors[0];
    motion.type = String(p.type || 'stardust');
    motion.ground = (t && t.ground === 'light') ? 'light' : 'dark';
  }

  function motionResize() {
    if (!motion.canvas) return;
    motion.w = Math.max(1, window.innerWidth || 1280);
    motion.h = Math.max(1, window.innerHeight || 800);
    motion.dpr = Math.min(window.devicePixelRatio || 1, 2);
    motion.canvas.width = Math.round(motion.w * motion.dpr);
    motion.canvas.height = Math.round(motion.h * motion.dpr);
    motion.ctx.setTransform(motion.dpr, 0, 0, motion.dpr, 0, 0);
    motion.fxDirty = false;
  }

  function motionWake() {
    if (!motion.ready || motion.raf || !state.enabled || document.hidden) return;
    motion.last = 0;
    motion.raf = window.requestAnimationFrame(motionTick);
  }

  function resetMotion() {
    if (motion.raf) { window.cancelAnimationFrame(motion.raf); motion.raf = 0; }
    motion.trail.length = 0; motion.sparks.length = 0; motion.rings.length = 0;
    motion.nx = motion.ny = motion.sx = motion.sy = 0;
    motion.x = motion.y = -9999; motion.last = 0;
    root.style.setProperty('--qs-px', '0');
    root.style.setProperty('--qs-py', '0');
    if (motion.ctx) {
      motion.ctx.setTransform(1, 0, 0, 1, 0, 0);
      motion.ctx.clearRect(0, 0, motion.canvas.width, motion.canvas.height);
    }
    motion.fxDirty = false;
  }

  function motionMove(e) {
    if (!state.enabled || !motion.ready) return;
    var w = motion.w || window.innerWidth || 1280;
    var h = motion.h || window.innerHeight || 800;
    var x = e.clientX, y = e.clientY;
    if (x < 0 || y < 0 || x > w || y > h) return;
    if (prefs.parallaxEnabled) {
      motion.nx = (x / w) * 2 - 1;
      motion.ny = (y / h) * 2 - 1;
    } else {
      motion.nx = 0; motion.ny = 0;
    }
    var first = motion.x < -9000;
    var dx = first ? 0 : x - motion.x;
    var dy = first ? 0 : y - motion.y;
    motion.x = x; motion.y = y;
    if (!first && !prefersReducedMotion() && prefs.particlesEnabled) {
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0.5) {
        var n = Math.min(4, Math.floor(dist / 11) + (Math.random() < .4 ? 1 : 0));
        for (var i = 0; i < n; i++) {
          var life = .45 + Math.random() * .5;
          motion.trail.push({
            x: x + (Math.random() - .5) * 5, y: y + (Math.random() - .5) * 5,
            vx: -dx * .35 + (Math.random() - .5) * 18,
            vy: -dy * .35 + (Math.random() - .5) * 18,
            life: life, max: life, r: 1.8 + Math.random() * 2.4,
            rot: Math.random() * 6.283, vr: (Math.random() - .5) * 4,
            col: motion.colors[(Math.random() * motion.colors.length) | 0], kind: Math.random()
          });
        }
        if (motion.trail.length > 180) motion.trail.splice(0, motion.trail.length - 180);
      }
    }
    motionWake();
  }

  function motionLeave() {
    motion.nx = 0; motion.ny = 0;
    motion.x = motion.y = -9999;
    motionWake();
  }

  function motionBurst(x, y, power) {
    if (!state.enabled || prefersReducedMotion()) return;
    power = power || 1;
    var cols = motion.colors;
    motion.rings.push({ x: x, y: y, t: 0, life: .66, max: 44 * power, col: cols[0] });
    var n = Math.round(18 * power);
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 6.28318 + (Math.random() - .5) * .35;
      var speed = (65 + Math.random() * 175) * Math.sqrt(power);
      var life = .5 + Math.random() * .45;
      motion.sparks.push({
        x: x, y: y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        life: life, max: life, r: 1.6 + Math.random() * 2.4,
        rot: Math.random() * 6.283, vr: (Math.random() - .5) * 6,
        col: cols[i % cols.length], kind: Math.random()
      });
    }
    if (motion.sparks.length > 240) motion.sparks.splice(0, motion.sparks.length - 240);
    motionWake();
  }

  function motionDown(e) {
    if (!state.enabled || !prefs.clickEffects || (e.button !== undefined && e.button !== 0)) return;
    if (e.target && e.target.closest && (e.target.closest('#qwen-skin-modal') || e.target.closest('#qwen-skin-intro'))) return;
    var power = e.target && e.target.closest && e.target.closest('button, a, [role="button"], summary') ? 1.15 : .85;
    motionBurst(e.clientX, e.clientY, power);
  }

  function drawMotionParticle(ctx, p, k, spark) {
    ctx.globalAlpha = Math.max(0, Math.min(1, k * (spark ? 1 : .88)));
    if (motion.type === 'sakura') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r * 1.55, p.r * .8, 0, 0, 6.28318);
      ctx.fill();
      ctx.globalAlpha *= .65;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath();
      ctx.ellipse(-p.r * .35, -p.r * .2, p.r * .55, p.r * .27, 0, 0, 6.28318);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }
    if (motion.type === 'cyber' && (spark || p.kind > .55)) {
      ctx.fillStyle = p.col;
      ctx.fillRect(p.x - p.r * .8, p.y - p.r * .8, p.r * 1.6, p.r * 1.6);
      ctx.globalAlpha = 1;
      return;
    }
    var spr = glowSprite(p.col);
    var size = p.r * 5.8;
    ctx.drawImage(spr, p.x - size / 2, p.y - size / 2, size, size);
    if (spark) {
      ctx.globalAlpha *= .9;
      ctx.strokeStyle = p.col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - p.r * 2.2, p.y); ctx.lineTo(p.x + p.r * 2.2, p.y);
      ctx.moveTo(p.x, p.y - p.r * 2.2); ctx.lineTo(p.x, p.y + p.r * 2.2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function motionTick(now) {
    motion.raf = 0;
    if (!motion.ready || !state.enabled || document.hidden) return;
    var dt = motion.last ? Math.min(.05, Math.max(.001, (now - motion.last) / 1000)) : .016;
    motion.last = now;
    var reduce = prefersReducedMotion();
    var busy = false;

    if (!reduce && prefs.parallaxEnabled) {
      var k = 1 - Math.exp(-dt * 7.5);
      motion.sx += (motion.nx - motion.sx) * k;
      motion.sy += (motion.ny - motion.sy) * k;
      if (Math.abs(motion.sx) < .0003) motion.sx = 0;
      if (Math.abs(motion.sy) < .0003) motion.sy = 0;
      root.style.setProperty('--qs-px', motion.sx.toFixed(4));
      root.style.setProperty('--qs-py', motion.sy.toFixed(4));
      if (Math.abs(motion.nx - motion.sx) > .0015 || Math.abs(motion.ny - motion.sy) > .0015) busy = true;
    } else if (motion.sx !== 0 || motion.sy !== 0) {
      motion.sx = motion.sy = 0;
      root.style.setProperty('--qs-px', '0');
      root.style.setProperty('--qs-py', '0');
    }

    // Only touch/clear the full-window FX canvas when it actually has (or had)
    // particles on it.  Pure parallax easing no longer clears a 2x-DPR canvas every frame.
    if (motion.fxDirty || motion.trail.length > 0 || motion.sparks.length > 0 || motion.rings.length > 0) {
      var ctx = motion.ctx;
      ctx.setTransform(motion.dpr, 0, 0, motion.dpr, 0, 0);
      if (motion.fxDirty) {
        ctx.clearRect(0, 0, motion.w, motion.h);
        motion.fxDirty = false;
      }
      ctx.globalCompositeOperation = motion.ground === 'dark' ? 'lighter' : 'source-over';

      var drew = false;
      var i, p, kk;
      for (i = motion.trail.length - 1; i >= 0; i--) {
        p = motion.trail[i]; p.life -= dt;
        if (p.life <= 0) { motion.trail.splice(i, 1); continue; }
        p.vx *= Math.pow(.9, dt * 60);
        p.vy = p.vy * Math.pow(.9, dt * 60) + 12 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        busy = true; drew = true;
        kk = p.life / p.max;
        drawMotionParticle(ctx, p, kk, false);
      }
      for (i = motion.sparks.length - 1; i >= 0; i--) {
        p = motion.sparks[i]; p.life -= dt;
        if (p.life <= 0) { motion.sparks.splice(i, 1); continue; }
        p.vx *= Math.pow(.93, dt * 60);
        p.vy = p.vy * Math.pow(.93, dt * 60) + 32 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        busy = true; drew = true;
        kk = p.life / p.max;
        drawMotionParticle(ctx, p, kk, true);
      }
      for (i = motion.rings.length - 1; i >= 0; i--) {
        p = motion.rings[i]; p.t += dt;
        kk = p.t / p.life;
        if (kk >= 1) { motion.rings.splice(i, 1); continue; }
        busy = true; drew = true;
        var ease = 1 - Math.pow(1 - kk, 3);
        ctx.globalAlpha = (1 - kk) * .8;
        ctx.strokeStyle = p.col;
        ctx.lineWidth = 1.6 * (1 - kk) + .4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4 + ease * p.max, 0, 6.28318);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (drew) motion.fxDirty = true;
    }
    if (busy) motion.raf = window.requestAnimationFrame(motionTick);
  }

  function initMotion() {
    if (motion.ready) return;
    var canvas = document.createElement('canvas');
    canvas.id = 'qwen-skin-fx';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    motion.canvas = canvas;
    motion.ctx = canvas.getContext('2d');
    motion.ready = true;
    motionResize();
    window.addEventListener('pointermove', motionMove, { passive: true });
    window.addEventListener('pointerdown', motionDown, { passive: true });
    document.documentElement.addEventListener('pointerleave', motionLeave);
    window.addEventListener('blur', motionLeave);
    var resizeRaf = 0;
    window.addEventListener('resize', function () {
      if (resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(function () {
        resizeRaf = 0;
        motionResize();
        motionWake();
      });
    }, { passive: true });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (motion.raf) { window.cancelAnimationFrame(motion.raf); motion.raf = 0; } motion.last = 0; }
      else motionWake();
    });
  }

  /* ---------------- original Qianwen ambient petal engine ---------------- */
  function ambientThemeConfig() {
    var t = findTheme(state.themeId) || {};
    var p = t.particle;
    if (!p || !p.type) return null;
    return {
      type: p.type,
      colors: (p.colors && p.colors.length) ? p.colors.slice() : [t.accent || '#ffffff'],
      count: p.count || 32,
      ground: t.ground === 'light' ? 'light' : 'dark'
    };
  }

  function initAmbient() {
    if (ambientReady || !window.AmbientEngine || !ui.layer) return;
    var under = ui.layer.querySelector('.qs-ambient');
    if (!under) return;
    var over = document.createElement('canvas');
    over.width = 1;
    over.height = 1;
    window.AmbientEngine.init({ root: ui.layer, under: under, over: over });
    ambientReady = true;
  }

  function syncAmbient(reconfigure) {
    if (!ambientReady || !window.AmbientEngine) return;
    var on = state.enabled && prefs.particlesEnabled;
    window.AmbientEngine.setFlags({ particles: on, trail: false, bursts: false, parallax: false });
    if (reconfigure) {
      window.AmbientEngine.configure(ambientThemeConfig());
      if (!on) window.AmbientEngine.setFlags({ particles: false });
    }
  }

  /* ---------------- persisted appearance prefs ------------------------- */
  var introPlaying = false, introTimer = 0, introOutTimer = 0;
  var mascotLineIndex = -1, mascotTimer = 0;

  function syncHideUI() {
    var hidden = !!(state.enabled && prefs.hideUI);
    root.classList.toggle('qs-hide-ui', hidden);
    if (ui.hideHint) ui.hideHint.hidden = !hidden;
  }

  function applyPrefs() {
    root.style.setProperty('--qs-wp-opacity', String(prefs.wpOpacity / 100));
    root.style.setProperty('--qs-wp-blur', prefs.wpBlur + 'px');
    root.style.setProperty('--qs-wp-x', prefs.wpPosX + '%');
    root.style.setProperty('--qs-scrim-opacity', String(prefs.scrimOpacity / 100));
    root.style.setProperty('--qs-mascot-opacity', String(prefs.mascotOpacity / 100));
    var s = prefs.surfaceOpacity;
    root.style.setProperty('--qs-surf-side-1', Math.round(Math.min(100, s * 1.1)) + '%');
    root.style.setProperty('--qs-surf-side-2', Math.round(s * 0.75) + '%');
    root.style.setProperty('--qs-surf-side-3', Math.round(s * 0.45) + '%');
    root.style.setProperty('--qs-surf-input-1', Math.round(Math.min(100, s * 1.025)) + '%');
    root.style.setProperty('--qs-surf-input-2', Math.round(s * 0.875) + '%');
    root.style.setProperty('--qs-message-opacity', prefs.bubbleOpacity + '%');
    root.setAttribute('data-qs-radius', prefs.radiusStyle);
    root.setAttribute('data-qs-mascot', prefs.mascotMode);
    root.classList.toggle('qs-no-particles', !prefs.particlesEnabled);
    root.classList.toggle('qs-no-click', !prefs.clickEffects);
    root.classList.toggle('qs-no-parallax', !prefs.parallaxEnabled);
    root.classList.toggle('qs-no-intro', !prefs.introEnabled);
    root.classList.toggle('qs-hide-dock', !!prefs.hideDock);
    syncHideUI();
    syncMascot();
    if (ui.modal) syncPrefsUI();
    if (motion.ready) {
      resetMotion();
      if (state.enabled) motionWake();
    }
    syncAmbient(false);
  }

  function syncPrefsUI() {
    if (!ui.modal) return;
    var nodes = ui.modal.querySelectorAll('[data-pref]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-pref');
      if (!(key in DEFAULT_PREFS)) continue;
      if (nodes[i].type === 'checkbox') nodes[i].checked = !!prefs[key];
      else nodes[i].value = prefs[key];
    }
    var choices = ui.modal.querySelectorAll('[data-pref-choice]');
    for (var j = 0; j < choices.length; j++) {
      choices[j].setAttribute('aria-pressed',
        String(prefs[choices[j].getAttribute('data-pref-choice')]) === choices[j].getAttribute('data-value') ? 'true' : 'false');
    }
    for (var k = 0; k < PREF_SLIDERS.length; k++) {
      var item = PREF_SLIDERS[k];
      var out = ui.modal.querySelector('[data-readout="' + item[0] + '"]');
      if (out) out.textContent = prefs[item[0]] + item[5];
    }
  }

  function setPref(key, value) {
    if (!(key in DEFAULT_PREFS)) return;
    prefs[key] = value;
    savePrefsSoon();
    if (key === 'introEnabled' && !value && introPlaying) closeIntro();
    applyPrefs();
  }

  function resetPrefs() {
    Object.keys(DEFAULT_PREFS).forEach(function (k) { prefs[k] = DEFAULT_PREFS[k]; });
    applyThemeDefaults(findTheme(state.themeId));
    savePrefsNow();
    applyPrefs();
  }

  function onPrefInput(e) {
    var el = e.target;
    var key = el && el.getAttribute ? el.getAttribute('data-pref') : null;
    if (!key || !(key in DEFAULT_PREFS)) return;
    if (el.type === 'checkbox') setPref(key, el.checked);
    else if (typeof DEFAULT_PREFS[key] === 'number') setPref(key, Number(el.value));
    else setPref(key, el.value);
  }

  function syncMascot() {
    if (!ui.mascot) return;
    var t = findTheme(state.themeId) || {};
    var mode = prefs.mascotMode || 'none';
    ui.mascot.hidden = !state.enabled || mode === 'none';
    ui.mascot.setAttribute('data-mode', mode);
    var img = ui.mascot.querySelector('.qs-mascot-btn img');
    if (img) img.src = themeMascot(t, mode);
    if (!ui.mascot.classList.contains('qs-mascot-speaking')) ui.mascot.classList.remove('qs-mascot-speaking');
  }

  function mascotSay() {
    if (!ui.mascot) return;
    var t = findTheme(state.themeId) || {};
    var lines = (t.mascotLines || []).filter(Boolean);
    if (!lines.length) lines = [t.tagline || ''];
    if (!lines.length) return;
    mascotLineIndex = (mascotLineIndex + 1) % lines.length;
    var bubble = ui.mascot.querySelector('.qs-mascot-bubble');
    bubble.textContent = lines[mascotLineIndex];
    ui.mascot.classList.add('qs-mascot-speaking');
    window.clearTimeout(mascotTimer);
    mascotTimer = window.setTimeout(function () {
      if (ui.mascot) ui.mascot.classList.remove('qs-mascot-speaking');
    }, 5200);
  }

  /* ---------------- cinematic intro (startup / replay) ------------------ */
  function introIsDue() {
    if (!prefs.introEnabled || prefersReducedMotion()) return false;
    if (prefs.introFrequency === 'always') return true;
    if (prefs.introFrequency === 'daily') {
      var d = new Date();
      var stamp = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      if (readStorage('qwen-code-skin.intro-day') === stamp) return false;
      writeStorage('qwen-code-skin.intro-day', stamp);
      return true;
    }
    try {
      if (window.sessionStorage.getItem('qwen-code-skin.intro-session') === '1') return false;
      window.sessionStorage.setItem('qwen-code-skin.intro-session', '1');
    } catch (e) { /* storage off: show it */ }
    return true;
  }

  function playIntro(force) {
    if (!ui.intro || (!force && (!state.enabled || !introIsDue()))) return;
    var t = findTheme(state.themeId) || {};
    var intro = t.intro || {};
    ui.intro.setAttribute('data-intro-style', intro.style || 'classic');
    ui.intro.querySelector('.qs-intro-kicker').textContent = intro.kicker || t.kicker || '';
    ui.intro.querySelector('.qs-intro-title').textContent = intro.title || t.name || '';
    ui.intro.querySelector('.qs-intro-subtitle').textContent = intro.subtitle || 'LADY QWEN HAS ARRIVED';
    ui.intro.querySelector('.qs-intro-line').textContent = intro.line || t.tagline || '';
    var art = ui.intro.querySelector('.qs-intro-art');
    art.src = themeIntro(t);
    ui.intro.classList.toggle('qs-intro-wide', t.id === 'velvet-veil' || t.id === 'porcelain-starlight');
    art.onload = function () {
      ui.intro.classList.toggle('qs-intro-wide', art.naturalWidth > art.naturalHeight * 1.08);
    };
    var introWall = themeWallpaper(t);
    ui.intro.querySelector('.qs-intro-bg').style.backgroundImage = introWall ? 'url("' + introWall + '")' : '';
    window.clearTimeout(introTimer);
    window.clearTimeout(introOutTimer);
    ui.intro.hidden = false;
    ui.intro.classList.remove('qs-intro-in', 'qs-intro-out');
    void ui.intro.offsetWidth;
    ui.intro.classList.add('qs-intro-in');
    root.classList.add('qs-intro-live');
    introPlaying = true;
    introTimer = window.setTimeout(closeIntro, 4800);
  }

  function closeIntro() {
    if (!introPlaying || !ui.intro) return;
    introPlaying = false;
    window.clearTimeout(introTimer);
    window.clearTimeout(introOutTimer);
    ui.intro.classList.add('qs-intro-out');
    introOutTimer = window.setTimeout(function () {
      if (introPlaying || !ui.intro) return;
      ui.intro.hidden = true;
      ui.intro.classList.remove('qs-intro-in', 'qs-intro-out');
      root.classList.remove('qs-intro-live');
    }, 520);
  }

  function prefsMarkup() {
    var h = '<details class="qs-studio" id="qs-studio">' +
      '<summary><span>动效与视觉精调</span><span class="qs-studio-sub">开关 · 滑杆 · 开场 · 挂件</span></summary>' +
      '<div class="qs-studio-body"><div class="qs-toggles">';
    PREF_TOGGLES.forEach(function (item) {
      h += '<label class="qs-toggle"><input type="checkbox" data-pref="' + item[0] + '"><span>' + item[1] + '</span></label>';
    });
    h += '</div><div class="qs-sliders">';
    PREF_SLIDERS.forEach(function (item) {
      h += '<label class="qs-slider"><span class="qs-slider-head"><span>' + item[1] + '</span><b data-readout="' + item[0] + '">' +
        item[5] + '</b></span><input type="range" data-pref="' + item[0] + '" min="' + item[2] + '" max="' + item[3] +
        '" step="' + item[4] + '"></label>';
    });
    h += '</div>';
    PREF_SEGS.forEach(function (seg) {
      h += '<div class="qs-seg-row"><span>' + seg[1] + '</span><div class="qs-seg">';
      seg[2].forEach(function (opt) {
        h += '<button type="button" data-pref-choice="' + seg[0] + '" data-value="' + opt[0] + '">' + opt[1] + '</button>';
      });
      h += '</div></div>';
    });
    h += '<div class="qs-studio-actions"><button type="button" class="qs-btn" data-qs-action="preview-intro">▶ 试播开场动画</button>' +
      '<button type="button" class="qs-btn" data-qs-action="reset-prefs">恢复默认参数</button></div>' +
      '</div></details>';
    return h;
  }

  function refreshPicker() {
    if (!ui.modal) return;
    var cards = ui.modal.querySelectorAll('.qs-theme-card');
    for (var i = 0; i < cards.length; i++) {
      cards[i].setAttribute('aria-pressed', cards[i].getAttribute('data-qs-theme') === state.themeId ? 'true' : 'false');
    }
    var t = findTheme(state.themeId);
    if (ui.current && t) ui.current.textContent = '当前：' + t.name + ' · ' + t.subtitle;
    if (ui.toggleBtn) {
      ui.toggleBtn.textContent = state.enabled ? '切回原版外观' : '启用皮肤外观';
      ui.toggleBtn.classList.toggle('qs-btn-primary', !state.enabled);
    }
  }

  // Each theme (built-in or imported DIY pack) can carry `defaults` tuned to
  // its own wallpaper.  They are applied when the user switches to / imports
  // that theme, but not on every boot, so saved slider tweaks survive restarts.
  function themeDefaultsPrefs(theme) {
    var d = theme && theme.defaults;
    var out = {};
    if (!d || typeof d !== 'object') return out;
    function num(v) { return typeof v === 'number' && isFinite(v); }
    function pct(v, min, max) { return Math.max(min, Math.min(max, Math.round(v * 100))); }
    if (num(d.wpOpacity)) out.wpOpacity = pct(d.wpOpacity, 10, 100);
    if (num(d.wpBlur)) out.wpBlur = Math.max(0, Math.min(14, Math.round(d.wpBlur)));
    if (num(d.surfaceOpacity)) out.surfaceOpacity = pct(d.surfaceOpacity, 45, 98);
    if (num(d.scrimOpacity)) out.scrimOpacity = pct(d.scrimOpacity, 0, 100);
    if (num(d.wpPosX)) out.wpPosX = Math.max(20, Math.min(100, Math.round(d.wpPosX)));
    if (d.radiusStyle === 'sharp' || d.radiusStyle === 'balanced' || d.radiusStyle === 'soft') out.radiusStyle = d.radiusStyle;
    if (d.mascotMode === 'none' || d.mascotMode === 'chibi' || d.mascotMode === 'fullbody') out.mascotMode = d.mascotMode;
    if (num(d.mascotOpacity)) out.mascotOpacity = pct(d.mascotOpacity, 20, 100);
    if (typeof d.particles === 'boolean') out.particlesEnabled = d.particles;
    if (typeof d.clickEffects === 'boolean') out.clickEffects = d.clickEffects;
    if (typeof d.parallax === 'boolean') out.parallaxEnabled = d.parallax;
    return out;
  }

  function applyThemeDefaults(theme) {
    var next = themeDefaultsPrefs(theme);
    var keys = Object.keys(next);
    if (!keys.length) return;
    for (var i = 0; i < keys.length; i++) prefs[keys[i]] = next[keys[i]];
    savePrefsNow();
  }

  function applyTheme(id, persist, withDefaults) {
    var t = findTheme(id);
    if (!t) return;
    state.themeId = t.id;
    root.setAttribute('data-qwen-skin', t.id);
    root.setAttribute('data-qs-ground', t.ground === 'light' ? 'light' : 'dark');
    setMotionTheme(t);

    var tokens = t.tokens || {};
    var nextTokenKeys = [];
    Object.keys(tokens).forEach(function (key) {
      if (!/^--(?:ty|qw)-/i.test(key)) return;
      root.style.setProperty(key, tokens[key]);
      nextTokenKeys.push(key);
    });
    // Drop token values left behind by the previous theme so extra --ty-* /
    // --qw-* variables from a custom pack never leak into the next theme.
    for (var ti = 0; ti < appliedTokenKeys.length; ti++) {
      if (nextTokenKeys.indexOf(appliedTokenKeys[ti]) < 0) root.style.removeProperty(appliedTokenKeys[ti]);
    }
    appliedTokenKeys = nextTokenKeys;
    root.style.setProperty('--qs-kicker-text', JSON.stringify(t.kicker || ''));
    root.style.setProperty('--qs-tagline-text', JSON.stringify(t.tagline || ''));

    if (withDefaults) applyThemeDefaults(t);

    if (ui.layer) {
      var wp = ui.layer.querySelector('.qs-wallpaper');
      if (wp) {
        var wall = themeWallpaper(t);
        wp.style.backgroundImage = wall ? 'url("' + wall + '")' : '';
      }
    }
    if (ui.dock) {
      var img = ui.dock.querySelector('.qs-dock-avatar img');
      if (img) img.src = themeMascot(t, 'chibi');
    }
    if (ui.modal) buildPetals(t);
    mascotLineIndex = -1;
    applyPrefs();
    syncAmbient(true);
    if (persist !== false) writeStorage(THEME_KEY, t.id);
    refreshPicker();
  }

  function applyEnabled(enabled, persist) {
    state.enabled = !!enabled;
    root.classList.toggle('qwen-skinned', state.enabled);
    if (persist !== false) writeStorage(ENABLED_KEY, state.enabled ? '1' : '0');
    if (state.enabled) motionWake(); else resetMotion();
    syncHideUI();
    root.classList.toggle('qs-hide-dock', !!prefs.hideDock);
    syncMascot();
    syncAmbient(true);
    refreshPicker();
  }

  function openPanel() {
    if (!ui.modal) return;
    if (introPlaying) closeIntro();
    ui.modal.hidden = false;
    refreshPicker();
    if (!vaultConnected) requestVaultSkins();
    window.setTimeout(function () { if (ui.closeBtn) ui.closeBtn.focus(); }, 20);
  }
  function closePanel() {
    if (!ui.modal) return;
    flushPrefsSave();
    ui.modal.hidden = true;
    if (ui.dock) ui.dock.focus({ preventScroll: true });
  }
  function togglePanel() { if (ui.modal) { if (ui.modal.hidden) openPanel(); else closePanel(); } }

  function cardMarkup(t) {
    var card = '<button type="button" class="qs-theme-card" data-qs-theme="' + esc(t.id) + '" aria-pressed="false" aria-label="' + esc(t.name + ' — ' + (t.description || t.subtitle || '')) + '">' +
      '<span class="qs-theme-thumb" style="' + themeThumbStyle(t) + '">' +
      '<span class="qs-theme-badge">' + esc(t.badge || '') + '</span></span>' +
      '<span class="qs-theme-label">' +
      '<span class="qs-theme-name"><span>' + esc(t.name) + '</span><span class="qs-check">✓ 使用中</span></span>' +
      '<span class="qs-theme-sub">' + esc(t.subtitle || '') + '</span>' +
      '</span></button>';
    if (!t.custom) return card;
    return '<div class="qs-theme-item">' + card +
      '<button type="button" class="qs-theme-delete" data-qs-delete="' + esc(t.id) + '" aria-label="删除自定义皮肤 ' + esc(t.name) + '" title="删除自定义皮肤">删除</button>' +
      '</div>';
  }

  /* ---------------- DIY skin pack import (original .qwskin.zip/.json) ------ */
  function setImportStatus(msg, isError) {
    if (!ui.importStatus) return;
    ui.importStatus.textContent = msg || '';
    ui.importStatus.classList.toggle('qs-import-error', !!isError);
  }

  function legacyCopyText(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    var ok = false;
    try { ta.select(); ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function copyPlainText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopyText(text); });
    }
    return Promise.resolve(legacyCopyText(text));
  }

  function copyAuthoringPrompt() {
    var pack = window.__QWEN_SKIN_PACK__;
    if (!pack || typeof pack.buildExternalSkinAuthoringPrompt !== 'function') {
      setImportStatus('AI 提示词模块未加载，请重新安装皮肤', true);
      return;
    }
    var text = '';
    try { text = pack.buildExternalSkinAuthoringPrompt('zh'); } catch (e) { text = ''; }
    if (!text) { setImportStatus('生成 AI 提示词失败', true); return; }
    copyPlainText(text).then(function (ok) {
      if (ok) {
        setImportStatus('已复制 AI 制作提示词，发给任意 AI 即可生成皮肤包', false);
      } else if (ui.pasteBox && ui.pasteText) {
        ui.pasteBox.hidden = false;
        ui.pasteText.value = text;
        ui.pasteText.focus();
        ui.pasteText.select();
        setImportStatus('复制失败：已把提示词填入下方，请按 Ctrl+C 手动复制', true);
      }
    });
  }

  function togglePasteJson() {
    if (!ui.pasteBox || !ui.pasteText) return;
    var show = ui.pasteBox.hidden;
    ui.pasteBox.hidden = !show;
    if (!show) { setImportStatus('', false); return; }
    ui.pasteText.focus();
    setImportStatus('把 AI 生成的皮肤包 JSON 粘贴到下方，再点「解析并预览」导入', false);
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (text) {
        if (text && text.trim() && !ui.pasteText.value.trim()) {
          ui.pasteText.value = text;
          setImportStatus('已从剪贴板读取，点「解析并预览」导入', false);
        }
      }).catch(function () { /* clipboard read is optional */ });
    }
  }

  function normalizePastedPackText(text) {
    var s = String(text || '').trim();
    var fence = s.match(/```(?:json|qwskin)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    return s;
  }

  function utf8ToBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function importPastedJson() {
    if (!ui.pasteText) return;
    var text = normalizePastedPackText(ui.pasteText.value);
    if (!text) {
      setImportStatus('请先把 AI 生成的皮肤包 JSON 粘贴到下方', true);
      ui.pasteText.focus();
      return;
    }
    try { JSON.parse(text); }
    catch (err) {
      setImportStatus('JSON 格式有误：' + (err && err.message || err), true);
      return;
    }
    setImportStatus('正在解析粘贴的皮肤包…', false);
    submitImportPack('pasted-skin.json', utf8ToBase64(text));
  }

  function isFileDrag(e) {
    var types = e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    for (var i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
    return false;
  }

  function importSkinFile(file) {
    if (!file) return;
    if (file.size > 28 * 1024 * 1024) {
      setImportStatus('文件太大（上限约 28 MB）', true);
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var result = String(reader.result || '');
      var comma = result.indexOf(',');
      var b64 = comma >= 0 ? result.slice(comma + 1) : '';
      if (!b64) { setImportStatus('读取文件失败', true); return; }
      setImportStatus('正在导入 ' + file.name + ' …', false);
      submitImportPack(file.name, b64);
    };
    reader.onerror = function () { setImportStatus('读取文件失败', true); };
    reader.readAsDataURL(file);
  }

  function onImportFile(e) {
    var input = e.target;
    var file = input && input.files && input.files[0];
    if (!file) return;
    importSkinFile(file);
    input.value = '';
  }

  function submitImportPack(name, b64) {
    if (!vaultConnected) { setImportStatus('本地皮肤仓库未连接或令牌失效（请重新运行 install.ps1）', true); return; }
    var form = document.getElementById('qs-vault-upload-form');
    if (!form) {
      form = document.createElement('form');
      form.id = 'qs-vault-upload-form';
      form.method = 'POST';
      form.target = 'qs-vault-sink';
      form.enctype = 'text/plain';
      form.style.display = 'none';
      var ta = document.createElement('textarea');
      ta.name = 'payload';
      form.appendChild(ta);
      form._payload = ta;
      document.body.appendChild(form);
    }
    form.action = VAULT_ORIGIN + '/import?name=' + encodeURIComponent(name) +
      '&token=' + encodeURIComponent(VAULT_TOKEN) + '&origin=' + encodeURIComponent(window.location.origin);
    form._payload.value = b64;
    form.submit();
    importPending = true;
    window.clearTimeout(importTimer);
    importTimer = window.setTimeout(function () {
      if (!importPending) return;
      importPending = false;
      setImportStatus('导入超时：本地皮肤仓库没有响应', true);
    }, 20000);
  }

  function submitDeleteSkin(id) {
    if (!vaultConnected) { setImportStatus('本地皮肤仓库未连接或令牌失效（请重新运行 install.ps1）', true); return; }
    var form = document.getElementById('qs-vault-delete-form');
    if (!form) {
      form = document.createElement('form');
      form.id = 'qs-vault-delete-form';
      form.method = 'POST';
      form.target = 'qs-vault-sink';
      form.style.display = 'none';
      var ta = document.createElement('textarea');
      ta.name = 'payload';
      form.appendChild(ta);
      form._payload = ta;
      document.body.appendChild(form);
    }
    form.action = VAULT_ORIGIN + '/delete?id=' + encodeURIComponent(id) +
      '&token=' + encodeURIComponent(VAULT_TOKEN) + '&origin=' + encodeURIComponent(window.location.origin);
    form._payload.value = '';
    form.submit();
    importPending = true;
    window.clearTimeout(importTimer);
    importTimer = window.setTimeout(function () {
      if (!importPending) return;
      importPending = false;
      setImportStatus('删除超时：本地皮肤仓库没有响应', true);
    }, 20000);
    setImportStatus('正在删除自定义皮肤…', false);
  }

  function ingestVaultSkins(list) {
    for (var i = THEMES.length - 1; i >= 0; i--) if (THEMES[i].custom) THEMES.splice(i, 1);
    for (var j = 0; j < list.length; j++) THEMES.push(Object.assign({}, list[j], { custom: true }));
    if (ui.grid) ui.grid.innerHTML = THEMES.map(cardMarkup).join('');
    var wanted = readStorage(THEME_KEY);
    if (wanted && hasTheme(wanted) && wanted !== state.themeId) applyTheme(wanted, false);
    if (!hasTheme(state.themeId)) {
      var fallback = hasTheme(DEFAULT_THEME) ? DEFAULT_THEME : ((THEMES[0] && THEMES[0].id) || DEFAULT_THEME);
      state.themeId = fallback;
      applyTheme(fallback, true, true);
    }
    refreshPicker();
  }

  function onVaultMessage(ev) {
    if (ev.origin !== VAULT_ORIGIN) return;
    if (!vaultFrame || ev.source !== vaultFrame.contentWindow) return;
    var d = ev.data;
    if (!d || d.ns !== VAULT_NS) return;
    vaultConnected = true;
    window.clearTimeout(vaultTimer);
    if (d.type === 'boot' || d.type === 'imported' || d.type === 'deleted') {
      importPending = false;
      window.clearTimeout(importTimer);
      ingestVaultSkins(Array.isArray(d.skins) ? d.skins : []);
      var customCount = THEMES.filter(function (t) { return t.custom; }).length;
      if (d.type === 'imported') {
        var imported = findExactTheme(d.id);
        if (imported) { applyTheme(d.id, undefined, true); if (!state.enabled) applyEnabled(true); }
        setImportStatus(imported ? ('已导入并启用：' + imported.name) : '导入成功', false);
        if (ui.pasteBox) ui.pasteBox.hidden = true;
        if (ui.pasteText) ui.pasteText.value = '';
      } else if (d.type === 'deleted') {
        setImportStatus('已删除自定义皮肤' + (d.name ? '：' + d.name : ''), false);
      } else {
        setImportStatus(customCount ? ('已加载 ' + customCount + ' 套自定义皮肤包') : '可导入兼容原版的 .qwskin.zip / .json 皮肤包', false);
      }
    } else if (d.type === 'error') {
      importPending = false;
      window.clearTimeout(importTimer);
      setImportStatus((d.action === 'delete' ? '删除失败：' : '导入失败：') + (d.message || '未知错误'), true);
    }
  }

  function requestVaultSkins() {
    if (!vaultFrame) return;
    if (!VAULT_TOKEN) {
      setImportStatus('本地皮肤仓库未配置访问令牌：请重新运行 install.ps1', true);
      return;
    }
    window.clearTimeout(vaultTimer);
    vaultTimer = window.setTimeout(function () {
      if (!vaultConnected) setImportStatus('本地皮肤仓库未连接或令牌失效：请重新运行 install.ps1', true);
    }, 1800);
    vaultFrame.src = VAULT_ORIGIN + '/boot?ts=' + Date.now() + '&token=' + encodeURIComponent(VAULT_TOKEN) +
      '&origin=' + encodeURIComponent(window.location.origin);
  }

  function ensureUI() {
    if (ui.modal) return;
    document.documentElement.classList.add('qs-installed');

    /* ---- backdrop layers (behind #root) ---- */
    var layer = document.createElement('div');
    layer.id = 'qwen-skin-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<div class="qs-wallpaper"></div><div class="qs-aura"></div><div class="qs-veil"></div><canvas class="qs-ambient"></canvas>';
    document.body.insertBefore(layer, document.body.firstChild);
    ui.layer = layer;
    initMotion();
    initAmbient();

    /* ---- floating skin dock ---- */
    var dock = document.createElement('button');
    dock.type = 'button';
    dock.id = 'qwen-skin-dock';
    dock.setAttribute('aria-label', '打开千问大小姐皮肤面板');
    dock.innerHTML = '<span class="qs-dock-avatar"><img alt="" draggable="false"></span><span class="qs-dock-label">皮肤</span>';
    document.body.appendChild(dock);
    ui.dock = dock;
    dock.addEventListener('click', function (e) { e.preventDefault(); openPanel(); });

    /* ---- left-rail launcher (icon only) shown when the dock is hidden ---- */
    var quick = document.createElement('button');
    quick.type = 'button';
    quick.id = 'qwen-skin-quick';
    quick.title = '打开皮肤设置（Ctrl + Shift + K）';
    quick.setAttribute('aria-label', '打开皮肤设置（Ctrl + Shift + K）');
    quick.innerHTML = '<span class="qs-quick-mark" aria-hidden="true">✿</span>';
    document.body.appendChild(quick);
    ui.quick = quick;
    quick.addEventListener('click', function (e) { e.preventDefault(); openPanel(); });

    /* ---- tiny hint that stays visible while the main UI is hidden ---- */
    var hideHint = document.createElement('div');
    hideHint.id = 'qwen-skin-hide-hint';
    hideHint.hidden = true;
    hideHint.innerHTML = '<span class="qs-hide-dot"></span>' +
      '<span>界面已隐藏 · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> 显示界面</span>' +
      '<button type="button" data-qs-action="show-ui">显示 UI</button>';
    document.body.appendChild(hideHint);
    ui.hideHint = hideHint;
    hideHint.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-qs-action="show-ui"]')) {
        e.preventDefault();
        setPref('hideUI', false);
      }
    });

    /* ---- optional floating mascot companion ---- */
    var mascot = document.createElement('div');
    mascot.id = 'qwen-skin-mascot';
    mascot.hidden = true;
    mascot.innerHTML = '<div class="qs-mascot-bubble" role="status"></div>' +
      '<button type="button" class="qs-mascot-btn" aria-label="千问大小姐陪伴挂件，点一下说话">' +
      '<img alt="" draggable="false"></button>';
    document.body.appendChild(mascot);
    ui.mascot = mascot;
    mascot.querySelector('.qs-mascot-btn').addEventListener('click', function (e) {
      e.preventDefault();
      mascotSay();
    });

    /* ---- cinematic full-screen intro (once per session, replayable) ---- */
    var intro = document.createElement('div');
    intro.id = 'qwen-skin-intro';
    intro.hidden = true;
    intro.setAttribute('aria-hidden', 'true');
    intro.innerHTML = '<div class="qs-intro-bg"></div><div class="qs-intro-vignette"></div><div class="qs-intro-sheen"></div>' +
      '<div class="qs-intro-brand"><span class="qs-intro-brand-logo"><img src="/assets/icon.svg" alt="Qwen Code"></span>' +
      '<span class="qs-intro-brand-copy"><b>Qwen Code</b><small>THEME STUDIO · 千问大小姐</small></span>' +
      '<span class="qs-intro-brand-pill">DESKTOP SKIN</span></div>' +
      '<div class="qs-intro-art-wrap"><img class="qs-intro-art" alt="" draggable="false"></div>' +
      '<div class="qs-intro-copy"><p class="qs-intro-kicker"></p><h1 class="qs-intro-title"></h1>' +
      '<p class="qs-intro-subtitle"></p><div class="qs-intro-rule"></div><p class="qs-intro-line"></p>' +
      '<div class="qs-intro-chips"><span>壁纸 · 配色</span><span>光效 · 花瓣</span><span>千问大小姐主题</span></div>' +
      '</div>' +
      '<p class="qs-intro-skip">点击任意处 / 按 Esc 跳过</p>' +
      '<div class="qs-intro-bottom"><div class="qs-intro-progress"><i></i></div>' +
      '<div class="qs-intro-meta"><span>QWEN CODE · DESKTOP</span><span class="qs-intro-meta-dot"></span><span>THEME ATELIER</span></div></div>';
    document.body.appendChild(intro);
    ui.intro = intro;
    intro.addEventListener('click', function () { closeIntro(); });

    /* ---- theme picker modal ---- */
    var modal = document.createElement('div');
    modal.id = 'qwen-skin-modal';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="qs-dialog" role="dialog" aria-modal="true" aria-labelledby="qs-skin-title" tabindex="-1">' +
        '<button type="button" class="qs-close" aria-label="关闭皮肤面板">×</button>' +
        '<p class="qs-eyebrow">QWEN CODE · SKIN ATELIER</p>' +
        '<h2 id="qs-skin-title">千问大小姐 · 桌面换肤</h2>' +
        '<p class="qs-lede">从千问桌面皮肤插件移植的 7 套主题——壁纸、配色、字光与落瓣都来自原作素材。点选一套即可换装，选择会被记住。</p>' +
        '<div class="qs-diy" id="qs-diy">' +
          '<div class="qs-diy-head">' +
            '<div class="qs-diy-copy"><b>自定义与外部皮肤包（DIY）</b></div>' +
            '<div class="qs-diy-actions">' +
              '<button type="button" class="qs-btn qs-btn-diy qs-btn-ghost" data-qs-action="copy-authoring-prompt" title="复制可发给 AI 的皮肤制作提示词">复制 AI 制作提示词</button>' +
              '<button type="button" class="qs-btn qs-btn-diy qs-btn-solid" data-qs-action="pick-import">＋ 导入皮肤包</button>' +
              '<button type="button" class="qs-btn qs-btn-diy qs-btn-ghost" data-qs-action="toggle-paste-json" title="把 AI 生成的皮肤包 JSON 粘贴到这里">粘贴 JSON</button>' +
              '<input id="qs-import-file" type="file" accept=".qwskin.zip,.zip,.json,application/json,application/zip" hidden>' +
            '</div>' +
          '</div>' +
          '<p class="qs-diy-help"><strong>零门槛制作专属皮肤：</strong>① 点「复制 AI 制作提示词」发给千问 / Claude Code / Codex / Antigravity 生成 <code>.qwskin.zip</code>（含壁纸与透明立绘）→ ② 直接拖入下方或点「导入皮肤包」预览配色对比度并一键启用。</p>' +
          '<div class="qs-diy-paste" id="qs-diy-paste" hidden>' +
            '<textarea id="qs-diy-paste-text" spellcheck="false" placeholder="把 AI 生成的皮肤包 JSON 粘贴到这里…"></textarea>' +
            '<div class="qs-diy-paste-actions">' +
              '<button type="button" class="qs-btn qs-btn-diy qs-btn-ghost" data-qs-action="cancel-paste-json">取消</button>' +
              '<button type="button" class="qs-btn qs-btn-diy qs-btn-solid" data-qs-action="import-pasted-json">解析并预览</button>' +
            '</div>' +
          '</div>' +
          '<div class="qs-diy-statusline"><span id="qs-import-status" role="status"></span></div>' +
        '</div>' +
        '<div class="qs-theme-grid" id="qs-theme-grid">' + THEMES.map(cardMarkup).join('') + '</div>' +
        prefsMarkup() +
        '<div class="qs-foot">' +
          '<div class="qs-hint"><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>K</kbd> 换肤面板　·　<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>H</kbd> 隐藏 / 显示界面　·　<kbd>Esc</kbd> 关闭</div>' +
          '<div class="qs-actions"><span class="qs-current" id="qs-current"></span><button type="button" class="qs-btn" id="qs-toggle-skin">切回原版外观</button></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    ui.modal = modal;
    ui.dialog = modal.querySelector('.qs-dialog');
    ui.closeBtn = modal.querySelector('.qs-close');
    ui.toggleBtn = modal.querySelector('#qs-toggle-skin');
    ui.current = modal.querySelector('#qs-current');
    ui.grid = modal.querySelector('#qs-theme-grid');
    ui.importStatus = modal.querySelector('#qs-import-status');
    ui.fileInput = modal.querySelector('#qs-import-file');
    ui.diy = modal.querySelector('#qs-diy');
    ui.pasteBox = modal.querySelector('#qs-diy-paste');
    ui.pasteText = modal.querySelector('#qs-diy-paste-text');
    if (ui.fileInput) ui.fileInput.addEventListener('change', onImportFile);
    if (ui.pasteText) ui.pasteText.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); importPastedJson(); }
    });
    if (ui.diy) {
      ['dragenter', 'dragover'].forEach(function (name) {
        ui.diy.addEventListener(name, function (e) {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          ui.diy.classList.add('qs-dragover');
        });
      });
      ['dragleave', 'dragend', 'drop'].forEach(function (name) {
        ui.diy.addEventListener(name, function (e) {
          if (name === 'dragleave' && e.relatedTarget && ui.diy.contains(e.relatedTarget)) return;
          ui.diy.classList.remove('qs-dragover');
        });
      });
    }
    window.addEventListener('dragover', function (e) { if (isFileDrag(e)) e.preventDefault(); });
    window.addEventListener('drop', function (e) {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (!ui.modal || ui.modal.hidden) return;
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) importSkinFile(file);
    });

    modal.addEventListener('input', onPrefInput);
    modal.addEventListener('change', onPrefInput);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) { closePanel(); return; }
      var actionEl = e.target.closest ? e.target.closest('[data-qs-action]') : null;
      if (actionEl) {
        var action = actionEl.getAttribute('data-qs-action');
        if (action === 'preview-intro') { closePanel(); playIntro(true); return; }
        if (action === 'reset-prefs') { resetPrefs(); return; }
        if (action === 'pick-import') {
          if (ui.fileInput) { ui.fileInput.value = ''; ui.fileInput.click(); }
          return;
        }
        if (action === 'copy-authoring-prompt') { e.preventDefault(); copyAuthoringPrompt(); return; }
        if (action === 'toggle-paste-json') { e.preventDefault(); togglePasteJson(); return; }
        if (action === 'cancel-paste-json') {
          e.preventDefault();
          if (ui.pasteBox) ui.pasteBox.hidden = true;
          setImportStatus('', false);
          return;
        }
        if (action === 'import-pasted-json') { e.preventDefault(); importPastedJson(); return; }
      }
      var choiceEl = e.target.closest ? e.target.closest('[data-pref-choice]') : null;
      if (choiceEl) {
        setPref(choiceEl.getAttribute('data-pref-choice'), choiceEl.getAttribute('data-value'));
        return;
      }
      var deleteEl = e.target.closest ? e.target.closest('[data-qs-delete]') : null;
      if (deleteEl) {
        e.preventDefault();
        var deleteId = deleteEl.getAttribute('data-qs-delete');
        var deleteTheme = findExactTheme(deleteId);
        if (!deleteTheme || !deleteTheme.custom) return;
        if (!window.confirm('确定删除自定义皮肤「' + deleteTheme.name + '」吗？此操作会从本地皮肤仓库移除它，无法撤销。')) return;
        submitDeleteSkin(deleteId);
        return;
      }
      var card = e.target.closest ? e.target.closest('.qs-theme-card') : null;
      if (card) {
        var id = card.getAttribute('data-qs-theme');
        applyTheme(id, undefined, id !== state.themeId);
        if (!state.enabled) applyEnabled(true);
        return;
      }
      if (e.target.closest && e.target.closest('.qs-close')) { closePanel(); return; }
      if (e.target.closest && e.target.closest('#qs-toggle-skin')) { applyEnabled(!state.enabled); return; }
    });

    /* Hidden bridge to the localhost skin vault.  Qwen Code's CSP allows
     * http: frames but not cross-port connect-src, so the vault answers with
     * a tiny HTML page that postMessages the skin list back to us. */
    vaultFrame = document.createElement('iframe');
    vaultFrame.id = 'qs-vault-sink';
    vaultFrame.name = 'qs-vault-sink';
    vaultFrame.title = 'Qwen Code Skin Vault';
    vaultFrame.hidden = true;
    vaultFrame.setAttribute('aria-hidden', 'true');
    document.body.appendChild(vaultFrame);
    window.addEventListener('message', onVaultMessage);
    window.addEventListener('pagehide', flushPrefsSave);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flushPrefsSave(); });

    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && introPlaying) { e.preventDefault(); closeIntro(); return; }
      if (e.ctrlKey && e.shiftKey && (e.code === 'KeyK' || e.key === 'K' || e.key === 'k')) {
        e.preventDefault(); e.stopImmediatePropagation(); togglePanel(); return;
      }
      if (e.ctrlKey && e.shiftKey && (e.code === 'KeyH' || e.key === 'H' || e.key === 'h')) {
        if (state.enabled) {
          e.preventDefault(); e.stopImmediatePropagation();
          setPref('hideUI', !prefs.hideUI);
        }
        return;
      }
      if (e.key === 'Escape' && modal && !modal.hidden) { e.preventDefault(); closePanel(); }
    }, true);

    window.addEventListener('storage', function (e) {
      if (e.key === THEME_KEY && e.newValue) applyTheme(e.newValue, false);
      if (e.key === ENABLED_KEY) applyEnabled(e.newValue !== '0', false);
    });

    // Build wallpaper/mascot/petals after the nodes exist.
    applyTheme(state.themeId, false);
    refreshPicker();
    requestVaultSkins();
    window.setTimeout(function () { if (state.enabled) playIntro(false); }, 500);
  }

  /* ---------- boot: set attributes before first paint ---------- */
  var savedTheme = readStorage(THEME_KEY);
  if (savedTheme && findTheme(savedTheme)) state.themeId = savedTheme;
  else state.themeId = (findTheme(DEFAULT_THEME) ? DEFAULT_THEME : (THEMES[0] && THEMES[0].id) || DEFAULT_THEME);
  var savedEnabled = readStorage(ENABLED_KEY);
  state.enabled = savedEnabled !== '0';

  root.classList.add('qs-installed');
  if (state.enabled) root.classList.add('qwen-skinned');
  if (THEMES.length) applyTheme(state.themeId, false);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureUI);
  else ensureUI();
})();
