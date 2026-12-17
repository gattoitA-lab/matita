/* Matita — tema di Natale.
   Si accende da solo il 17 dicembre 2026 alle 18:00 e si spegne da solo
   alla fine del 31 dicembre 2026 (ora locale del dispositivo).
   Per provarlo fuori orario: ?natale=1 lo forza, ?natale=0 lo spegne. */
(function () {
  'use strict';

  var START = new Date(2026, 11, 17, 18, 0, 0);
  var END = new Date(2026, 11, 31, 23, 59, 59);
  var MUSIC_KEY = 'matita-natale-musica';
  var FLAG_KEY = 'matita-natale-ricarica';

  function queryOverride() {
    try {
      var v = new URLSearchParams(window.location.search).get('natale');
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (err) { /* ignora */ }
    return null;
  }

  function isActiveAt(date) {
    return date instanceof Date && date >= START && date <= END;
  }

  function sget(key) {
    try { return window.sessionStorage.getItem(key); } catch (err) { return null; }
  }

  function sset(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (err) { /* ignora */ }
  }

  function loadMusicPref() {
    try { return window.localStorage.getItem(MUSIC_KEY) !== 'off'; } catch (err) { return true; }
  }

  function saveMusicPref(value) {
    try { window.localStorage.setItem(MUSIC_KEY, value); } catch (err) { /* ignora */ }
  }

  var forced = queryOverride();
  var active = forced === null ? isActiveAt(new Date()) : forced;
  var on = false;
  var musicButton = null;
  var gestureHandler = null;
  var created = [];
  var intervals = [];
  var restores = [];

  window.MATITA_NATALE_ON = active;
  if (active) document.documentElement.classList.add('natale');

  /* ---------- neve ---------- */

  var snow = { canvas: null, ctx: null, flakes: [], raf: 0, running: false, reduce: false, w: 0, h: 0, last: 0 };

  function newFlake(anywhere) {
    var r = 1 + Math.random() * 3.2;
    return {
      x: Math.random() * snow.w,
      y: anywhere ? Math.random() * snow.h : -12,
      r: r,
      vy: 18 + r * 16 + Math.random() * 22,
      sway: 8 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.4 + Math.random() * 0.55
    };
  }

  function spawnFlakes() {
    var count = Math.max(36, Math.min(130, Math.round(snow.w / 12)));
    snow.flakes = [];
    for (var i = 0; i < count; i++) snow.flakes.push(newFlake(true));
  }

  function resizeSnow() {
    if (!snow.canvas) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    snow.w = window.innerWidth;
    snow.h = window.innerHeight;
    snow.canvas.width = Math.max(1, Math.round(snow.w * dpr));
    snow.canvas.height = Math.max(1, Math.round(snow.h * dpr));
    snow.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!snow.flakes.length) spawnFlakes();
    if (snow.reduce) drawSnow();
  }

  function drawSnow() {
    var ctx = snow.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, snow.w, snow.h);
    for (var i = 0; i < snow.flakes.length; i++) {
      var f = snow.flakes[i];
      var x = f.x + Math.sin(f.phase) * f.sway;
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, ' + f.alpha.toFixed(2) + ')';
      ctx.fill();
    }
  }

  function snowFrame(t) {
    if (!snow.running) return;
    if (!snow.last) snow.last = t;
    var dt = Math.min(0.05, (t - snow.last) / 1000 || 0.016);
    snow.last = t;
    for (var i = 0; i < snow.flakes.length; i++) {
      var f = snow.flakes[i];
      f.y += f.vy * dt;
      f.phase += dt * (0.6 + f.r * 0.22);
      if (f.y > snow.h + 14) {
        var fresh = newFlake(false);
        f.x = fresh.x;
        f.y = fresh.y;
        f.r = fresh.r;
        f.vy = fresh.vy;
        f.sway = fresh.sway;
        f.phase = fresh.phase;
        f.alpha = fresh.alpha;
      }
    }
    drawSnow();
    snow.raf = window.requestAnimationFrame(snowFrame);
  }

  function onVisibility() {
    if (!snow.canvas) return;
    if (document.hidden) {
      snow.running = false;
      if (snow.raf) window.cancelAnimationFrame(snow.raf);
      snow.raf = 0;
    } else if (!snow.reduce && !snow.running) {
      snow.running = true;
      snow.last = 0;
      snow.raf = window.requestAnimationFrame(snowFrame);
    }
  }

  function startSnow() {
    if (snow.canvas) return;
    var c = document.createElement('canvas');
    c.id = 'natale-neve';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    created.push(c);
    snow.canvas = c;
    snow.ctx = c.getContext('2d');
    snow.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    resizeSnow();
    window.addEventListener('resize', resizeSnow);
    document.addEventListener('visibilitychange', onVisibility);
    if (!snow.reduce) {
      snow.running = true;
      snow.last = 0;
      snow.raf = window.requestAnimationFrame(snowFrame);
    }
  }

  function stopSnow() {
    snow.running = false;
    if (snow.raf) window.cancelAnimationFrame(snow.raf);
    snow.raf = 0;
    window.removeEventListener('resize', resizeSnow);
    document.removeEventListener('visibilitychange', onVisibility);
    if (snow.canvas && snow.canvas.parentNode) snow.canvas.parentNode.removeChild(snow.canvas);
    snow.canvas = null;
    snow.ctx = null;
    snow.flakes = [];
  }

  /* ---------- musica: Jingle Bells sintetizzata (Web Audio) ---------- */

  var NOTE = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392.0, A: 440.0, B: 493.88, C5: 523.25 };

  // [nota, durata in ottavi]: ritornello di Jingle Bells (dominio pubblico, 1857)
  var MELODY = [
    ['E', 1], ['E', 1], ['E', 2], ['E', 1], ['E', 1], ['E', 2],
    ['E', 1], ['G', 1], ['C', 1], ['D', 1], ['E', 4],
    ['F', 1], ['F', 1], ['F', 1], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['E', 1], ['E', 1],
    ['D', 1], ['D', 1], ['E', 1], ['D', 1], ['G', 2],
    ['E', 1], ['E', 1], ['E', 2], ['E', 1], ['E', 1], ['E', 2],
    ['E', 1], ['G', 1], ['C', 1], ['D', 1], ['E', 4],
    ['F', 1], ['F', 1], ['F', 1], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['E', 1],
    ['G', 1], ['G', 1], ['F', 1], ['D', 1], ['C', 4]
  ];

  var music = { ctx: null, master: null, noise: null, on: false, timer: 0, step: 0, nextTime: 0, eighth: 0.24 };

  function makeNoise(ctx) {
    var len = Math.floor(ctx.sampleRate * 0.07);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    }
    return buf;
  }

  function playTick(when, level) {
    var ctx = music.ctx;
    var src = ctx.createBufferSource();
    src.buffer = music.noise;
    var hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    var g = ctx.createGain();
    g.gain.value = level;
    src.connect(hp);
    hp.connect(g);
    g.connect(music.master);
    src.start(when);
  }

  function playBell(when, freq, dur) {
    var ctx = music.ctx;
    var hold = Math.min(dur * 1.7, 0.95);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.5, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + hold);
    g.connect(music.master);
    var partials = [[1, 'triangle', 0.65], [2.01, 'sine', 0.2], [3.0, 'sine', 0.08]];
    for (var i = 0; i < partials.length; i++) {
      var o = ctx.createOscillator();
      o.type = partials[i][1];
      o.frequency.setValueAtTime(freq * partials[i][0], when);
      var og = ctx.createGain();
      og.gain.value = partials[i][2];
      o.connect(og);
      og.connect(g);
      o.start(when);
      o.stop(when + hold + 0.05);
    }
  }

  function scheduleNote() {
    var ctx = music.ctx;
    if (!ctx) return;
    if (music.nextTime < ctx.currentTime) music.nextTime = ctx.currentTime + 0.06;
    var note = MELODY[music.step];
    var dur = note[1] * music.eighth;
    playBell(music.nextTime, NOTE[note[0]], dur);
    if (music.step % 2 === 0) playTick(music.nextTime, 0.1);
    music.nextTime += dur;
    music.step++;
    if (music.step >= MELODY.length) {
      music.step = 0;
      music.nextTime += 0.5;
    }
  }

  function musicLoop() {
    if (!music.on || !music.ctx) return;
    var guard = 0;
    while (music.nextTime < music.ctx.currentTime + 0.5 && guard < 40) {
      scheduleNote();
      guard++;
    }
  }

  function startMusic() {
    if (music.on) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!music.ctx) {
        music.ctx = new AC();
        music.master = music.ctx.createGain();
        music.master.gain.value = 0.16;
        music.master.connect(music.ctx.destination);
        music.noise = makeNoise(music.ctx);
      }
      if (music.ctx.state === 'suspended' && music.ctx.resume) music.ctx.resume();
    } catch (err) {
      return;
    }
    music.on = true;
    music.step = 0;
    music.nextTime = 0;
    music.timer = window.setInterval(musicLoop, 120);
    musicLoop();
    updateMusicButton();
  }

  function stopMusic() {
    if (music.timer) {
      window.clearInterval(music.timer);
      music.timer = 0;
    }
    music.on = false;
    if (music.ctx) {
      try { music.ctx.close(); } catch (err) { /* ignora */ }
    }
    music.ctx = null;
    music.master = null;
    music.noise = null;
    updateMusicButton();
  }

  function updateMusicButton() {
    if (!musicButton) return;
    musicButton.setAttribute('aria-pressed', music.on ? 'true' : 'false');
    musicButton.title = music.on ? 'Spegni la musica di Natale' : 'Accendi la musica di Natale';
  }

  function toggleMusic(force) {
    var want = typeof force === 'boolean' ? force : !music.on;
    if (want) {
      startMusic();
      saveMusicPref('on');
    } else {
      stopMusic();
      saveMusicPref('off');
    }
  }

  function unbindGesture() {
    if (!gestureHandler) return;
    document.removeEventListener('pointerdown', gestureHandler, true);
    document.removeEventListener('keydown', gestureHandler, true);
    gestureHandler = null;
  }

  function bindFirstGesture() {
    if (gestureHandler) return;
    gestureHandler = function (event) {
      unbindGesture();
      if (!on) return;
      if (event.target && event.target.closest && event.target.closest('.natale-music')) return;
      if (!music.on && loadMusicPref()) startMusic();
    };
    document.addEventListener('pointerdown', gestureHandler, true);
    document.addEventListener('keydown', gestureHandler, true);
  }

  function buildMusicButton() {
    if (musicButton) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'natale-music';
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<span aria-hidden="true">♪</span><span>Musica di Natale</span>';
    btn.addEventListener('click', function () { toggleMusic(); });
    document.body.appendChild(btn);
    created.push(btn);
    musicButton = btn;
    updateMusicButton();
  }

  /* ---------- striscia di auguri ---------- */

  function daysToChristmas(now) {
    var xmas = new Date(now.getFullYear(), 11, 25, 0, 0, 0);
    var after = new Date(now.getFullYear(), 11, 26, 0, 0, 0);
    if (now >= after) return 0;
    return Math.max(0, Math.ceil((xmas - now) / 86400000));
  }

  function updateBannerDays() {
    var el = document.getElementById('natale-banner-days');
    if (!el) return;
    var days = daysToChristmas(new Date());
    el.textContent = days > 0
      ? '· mancano ' + days + (days === 1 ? ' giorno' : ' giorni') + ' a Natale'
      : '· Buon Natale!';
  }

  function buildBanner() {
    if (document.querySelector('.natale-banner')) return;
    var bar = document.createElement('div');
    bar.className = 'natale-banner';
    bar.innerHTML = '<span aria-hidden="true">🎄</span>' +
      '<span><strong>Tema di Natale</strong> · fino al 31 dicembre 2026</span>' +
      '<span id="natale-banner-days"></span>' +
      '<span aria-hidden="true">🎄</span>';
    document.body.insertBefore(bar, document.body.firstChild);
    created.push(bar);
    updateBannerDays();
    intervals.push(window.setInterval(updateBannerDays, 30000));
  }

  /* ---------- testi e decorazioni di pagina ---------- */

  function replaceTextNodes(pairs) {
    if (!document.body) return;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var text = node.nodeValue;
      var out = text;
      for (var i = 0; i < pairs.length; i++) out = out.replace(pairs[i][0], pairs[i][1]);
      if (out !== text) {
        restores.push({ node: node, old: text });
        node.nodeValue = out;
      }
    }
  }

  function updatePageBits() {
    var oldTitle = document.title;
    if (oldTitle.indexOf('🎄') !== 0) document.title = '🎄 ' + oldTitle;
    restores.push(function () { document.title = oldTitle; });

    Array.prototype.forEach.call(document.querySelectorAll('.brand-mark'), function (mark) {
      var oldText = mark.textContent;
      mark.textContent = '🎄';
      mark.classList.add('natale-mark');
      restores.push(function () {
        mark.textContent = oldText;
        mark.classList.remove('natale-mark');
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.stats .stat strong'), function (strong) {
      if (strong.textContent.trim() !== '9') return;
      strong.textContent = '12';
      restores.push(function () { strong.textContent = '9'; });
    });

    replaceTextNodes([
      [/Nove livelli, tre percorsi/g, 'Dodici livelli, quattro percorsi'],
      [/Nove livelli/g, 'Dodici livelli'],
      [/Nove disegni/g, 'Dodici disegni'],
      [/9 livelli in 3 percorsi/g, '12 livelli in 4 percorsi']
    ]);
  }

  function restorePageBits() {
    for (var i = restores.length - 1; i >= 0; i--) {
      var item = restores[i];
      if (typeof item === 'function') item();
      else if (item.node) item.node.nodeValue = item.old;
    }
    restores = [];
  }

  /* ---------- blocchi di Natale ---------- */

  function countdownTick() {
    if (!on) return;
    var now = new Date();
    var target = new Date(now.getFullYear(), 11, 25, 0, 0, 0);
    var diff = target - now;
    var title = document.getElementById('natale-count-title');
    var g = document.getElementById('nc-g');
    if (!g) return;
    var days, hours, mins, secs;
    if (diff <= 0) {
      days = hours = mins = secs = 0;
      if (title) title.textContent = '🎄 Buon Natale!';
    } else {
      days = Math.floor(diff / 86400000);
      hours = Math.floor((diff % 86400000) / 3600000);
      mins = Math.floor((diff % 3600000) / 60000);
      secs = Math.floor((diff % 60000) / 1000);
      if (title) title.textContent = 'Quanto manca al 25 dicembre, in tempo reale.';
    }
    document.getElementById('nc-g').textContent = days;
    document.getElementById('nc-h').textContent = hours;
    document.getElementById('nc-m').textContent = mins;
    document.getElementById('nc-s').textContent = secs;
  }

  function renderCard() {
    var W = 1400, H = 1000;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var g = c.getContext('2d');
    var bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0c2a21');
    bg.addColorStop(0.55, '#12402f');
    bg.addColorStop(1, '#5b1c22');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    for (var i = 0; i < 170; i++) {
      g.beginPath();
      g.arc(Math.random() * W, Math.random() * H, 1 + Math.random() * 4, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255, 255, 255, ' + (0.2 + Math.random() * 0.6).toFixed(2) + ')';
      g.fill();
    }

    var levels = window.MATITA_LEVELS || [];
    var tree = null;
    for (var j = 0; j < levels.length; j++) {
      if (levels[j].free) { tree = levels[j]; break; }
    }
    if (tree) {
      g.save();
      g.translate(175, -48);
      g.scale(1.05, 1.05);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = '#f6c453';
      g.lineWidth = 10;
      g.stroke(new Path2D(tree.d));
      g.restore();
    }

    g.textAlign = 'center';
    g.fillStyle = '#fff4d6';
    g.font = '800 112px "Segoe UI", system-ui, Arial, sans-serif';
    g.fillText('Buon Natale', W / 2, 800);
    g.fillStyle = '#f6c453';
    g.font = '700 46px "Segoe UI", system-ui, Arial, sans-serif';
    g.fillText('da Matita', W / 2, 872);
    g.fillStyle = 'rgba(255, 244, 214, 0.72)';
    g.font = '400 30px "Segoe UI", system-ui, Arial, sans-serif';
    g.fillText('Disegna. Impara. Rilassati.', W / 2, 934);
    return c;
  }

  function downloadCard() {
    var image = renderCard();
    var name = 'matita-buon-natale.png';
    var save = function (href, revoke) {
      var a = document.createElement('a');
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) window.setTimeout(function () { URL.revokeObjectURL(href); }, 5000);
    };
    if (image.toBlob) {
      image.toBlob(function (blob) {
        if (!blob) { save(image.toDataURL('image/png'), false); return; }
        save(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      save(image.toDataURL('image/png'), false);
    }
  }

  function buildBlocks() {
    var stats = document.querySelector('main .stats');
    if (!stats || document.getElementById('natale')) return;

    var levels = window.MATITA_LEVELS || [];
    var xmas = [];
    for (var i = 0; i < levels.length; i++) {
      if (levels[i].free) xmas.push(levels[i]);
    }
    var chips = '';
    xmas.forEach(function (item) {
      chips += '<button type="button" class="natale-chip" data-livello="' + item.id + '">' + item.name + '</button>';
    });
    if (!chips) chips = '<span class="natale-small">Ricarica la pagina per vedere i disegni di Natale.</span>';

    var section = document.createElement('section');
    section.className = 'section natale-blocks';
    section.id = 'natale';
    section.innerHTML =
      '<div class="wrap">' +
        '<div class="section-head">' +
          '<p class="eyebrow">Tema di Natale</p>' +
          '<h2>I blocchi di Natale</h2>' +
          '<p class="section-lede">Attivo solo fino al 31 dicembre 2026: tre disegni nuovi da tracciare, il conto alla rovescia e un biglietto di auguri da scaricare.</p>' +
        '</div>' +
        '<div class="natale-grid">' +
          '<article class="natale-block">' +
            '<div class="natale-block-thumb" aria-hidden="true"><svg viewBox="0 0 1000 750">' +
              '<path d="' + (xmas.length ? xmas[0].d : '') + '" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg></div>' +
            '<h3>Disegni di Natale</h3>' +
            '<p>Albero, pupazzo di neve e cometa: sono nella lista dei livelli e tra i disegni della tela condivisa, con le loro stelle.</p>' +
            '<div class="natale-chips">' + chips + '</div>' +
          '</article>' +
          '<article class="natale-block">' +
            '<h3>Conto alla rovescia</h3>' +
            '<p id="natale-count-title">Quanto manca al 25 dicembre, in tempo reale.</p>' +
            '<div class="natale-count" id="natale-count">' +
              '<div><strong id="nc-g">0</strong><span>giorni</span></div>' +
              '<div><strong id="nc-h">0</strong><span>ore</span></div>' +
              '<div><strong id="nc-m">0</strong><span>minuti</span></div>' +
              '<div><strong id="nc-s">0</strong><span>secondi</span></div>' +
            '</div>' +
            '<p class="natale-small">Il 31 dicembre 2026 il tema si spegne da solo.</p>' +
          '</article>' +
          '<article class="natale-block">' +
            '<h3>Biglietto di auguri</h3>' +
            '<p>Un biglietto con l\'albero e gli auguri di Matita, pronto da mandare a chi vuoi.</p>' +
            '<button type="button" class="btn btn-primary btn-sm" id="natale-card">Scarica il biglietto</button>' +
          '</article>' +
        '</div>' +
      '</div>';

    stats.parentNode.insertBefore(section, stats.nextSibling);
    created.push(section);

    Array.prototype.forEach.call(section.querySelectorAll('.natale-chip'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-livello');
        if (window.MatitaGame && window.MatitaGame.selectLevel) window.MatitaGame.selectLevel(id);
        var game = document.getElementById('gioco');
        if (game) game.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    var cardBtn = section.querySelector('#natale-card');
    if (cardBtn) cardBtn.addEventListener('click', downloadCard);

    countdownTick();
    intervals.push(window.setInterval(countdownTick, 1000));
  }

  function buildCallout() {
    var note = document.querySelector('.mode-note');
    if (!note || document.querySelector('.natale-callout')) return;
    var box = document.createElement('a');
    box.className = 'natale-callout';
    box.href = '../index.html#natale';
    box.innerHTML = '🎄 <strong>È Natale su Matita</strong>' +
      '<span>Tre disegni nuovi, il conto alla rovescia e un biglietto di auguri da scaricare.</span>';
    note.parentNode.insertBefore(box, note.nextSibling);
    created.push(box);
  }

  /* ---------- accensione e spegnimento ---------- */

  function themeLevelsPresent() {
    var levels = window.MATITA_LEVELS;
    if (!levels || !levels.length) return false;
    for (var i = 0; i < levels.length; i++) {
      if (levels[i].free) return true;
    }
    return false;
  }

  function activate() {
    if (on) return;
    on = true;
    document.documentElement.classList.add('natale');
    updatePageBits();
    buildBanner();
    if (document.getElementById('gioco')) buildBlocks();
    buildCallout();
    startSnow();
    buildMusicButton();
    bindFirstGesture();
  }

  function deactivate() {
    if (!on) return;
    on = false;
    unbindGesture();
    stopMusic();
    stopSnow();
    musicButton = null;
    for (var i = 0; i < intervals.length; i++) window.clearInterval(intervals[i]);
    intervals = [];
    for (var j = 0; j < created.length; j++) {
      if (created[j] && created[j].parentNode) created[j].parentNode.removeChild(created[j]);
    }
    created = [];
    restorePageBits();
    document.documentElement.classList.remove('natale');
    if (themeLevelsPresent() && !sget(FLAG_KEY)) {
      sset(FLAG_KEY, '1');
      window.location.reload();
    }
  }

  function check() {
    if (forced !== null) return;
    var now = isActiveAt(new Date());
    if (now === active) return;
    active = now;
    if (active) {
      var hasLevels = !!(window.MATITA_LEVELS && window.MATITA_LEVELS.length);
      if (hasLevels && !themeLevelsPresent() && !sget(FLAG_KEY)) {
        sset(FLAG_KEY, '1');
        window.location.reload();
        return;
      }
      activate();
    } else {
      deactivate();
    }
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    if (active) {
      try { window.sessionStorage.removeItem(FLAG_KEY); } catch (err) { /* ignora */ }
      activate();
    }
    window.setInterval(check, 15000);
  });

  window.MatitaNatale = {
    start: START,
    end: END,
    isActiveAt: isActiveAt,
    isOn: function () { return on; },
    isForced: function () { return forced; },
    check: check,
    toggleMusic: toggleMusic,
    music: music,
    card: renderCard
  };
})();
