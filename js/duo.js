/* Matita — tela condivisa.
   Una sola tela condivisa con la traccia da seguire: più amici disegnano
   insieme in tempo reale (WebRTC). Chi crea la stanza fa da centro: gli
   altri si collegano a lui e lui inoltra i messaggi a tutti.
   Strumenti: matita, gomma, secchio (riempimento), linea, triangolo,
   testo, foto/GIF da spostare e ingrandire, colori infiniti.
   Tutto viene sincronizzato tra i partecipanti. */
(function () {
  'use strict';

  var LOGICAL_W = 1400;
  var LOGICAL_H = 1000;
  var PEER_PREFIX = 'matita-duo-';
  var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var COLORS = ['#17130f', '#ff5c33', '#e0a637', '#1f8a5f', '#1f6feb', '#a855f7', '#e0567a', '#ffffff'];
  var SIZES = [4, 9, 16];
  var FLUSH_MS = 40;
  var CURSOR_MS = 90;
  var MAX_GUESTS = 9;
  var PAPER = '#fffdf9';
  var FILL_TOLERANCE = 42;
  var HANDLE_R = 18;
  var HANDLE_HIT = 34;
  var MIN_IMAGE_SIDE = 24;

  var canvas = document.getElementById('duo-board');
  var ctx = canvas ? canvas.getContext('2d') : null;
  var roomIdle = document.getElementById('room-idle');
  var roomLive = document.getElementById('room-live');
  var roomCodeInput = document.getElementById('room-code');
  var roomCodeLabel = document.getElementById('room-code-label');
  var statusEl = document.getElementById('room-status');
  var btnCreate = document.getElementById('btn-create');
  var btnJoin = document.getElementById('btn-join');
  var btnCopy = document.getElementById('btn-copy');
  var btnLeave = document.getElementById('btn-leave');
  var btnUndo = document.getElementById('btn-undo-duo');
  var btnClear = document.getElementById('btn-clear-duo');
  var btnDownload = document.getElementById('btn-download');
  var btnFocus = document.getElementById('btn-focus');
  var colorPicker = document.getElementById('color-picker');
  var colorCustom = document.getElementById('color-custom');
  var btnImage = document.getElementById('btn-image');
  var imageInput = document.getElementById('image-input');
  var sizePicker = document.getElementById('size-picker');
  var toolButtons = document.querySelectorAll('button[data-tool]');
  var lessonPicker = document.getElementById('duo-lessons');
  var legend = document.getElementById('duo-legend');
  var duoHint = document.getElementById('duo-hint');

  if (!canvas || !ctx) return;

  var LEVELS = window.MATITA_LEVELS || [];
  var BLANK_ID = 'vuoto';

  function lessonById(id) {
    for (var i = 0; i < LEVELS.length; i++) {
      if (LEVELS[i].id === id) return LEVELS[i];
    }
    return null;
  }

  function isLessonId(id) {
    return id === BLANK_ID || !!lessonById(id);
  }

  function lessonChoices() {
    var out = [{ id: BLANK_ID, name: 'Tela vuota' }];
    for (var i = 0; i < LEVELS.length; i++) out.push({ id: LEVELS[i].id, name: LEVELS[i].name });
    return out;
  }

  /* ---------- colore e piccoli helper ---------- */

  function normalizeColor(value) {
    if (typeof value !== 'string') return null;
    var v = value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(v)) {
      return ('#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toLowerCase();
    }
    return null;
  }

  function hexToRgb(hex) {
    var c = normalizeColor(hex) || '#17130f';
    return {
      r: parseInt(c.slice(1, 3), 16),
      g: parseInt(c.slice(3, 5), 16),
      b: parseInt(c.slice(5, 7), 16)
    };
  }

  function hslToHex(h, s, l) {
    s /= 100;
    l /= 100;
    var a = s * Math.min(l, 1 - l);
    var f = function (n) {
      var k = (n + h / 30) % 12;
      var color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return ('0' + Math.round(color * 255).toString(16)).slice(-2);
    };
    return '#' + f(0) + f(8) + f(4);
  }

  function clampX(x) { return Math.min(Math.max(x, 0), LOGICAL_W); }
  function clampY(y) { return Math.min(Math.max(y, 0), LOGICAL_H); }

  function clampPoint(x, y) {
    return { x: clampX(Number(x) || 0), y: clampY(Number(y) || 0) };
  }

  /* ---------- tela di base per secchi e riempimenti ---------- */

  var paperCanvas = document.createElement('canvas');
  paperCanvas.width = LOGICAL_W;
  paperCanvas.height = LOGICAL_H;
  var paperCtx = paperCanvas.getContext('2d', { willReadFrequently: true });

  var state = {
    role: null,
    code: null,
    peer: null,
    conns: [],
    selfId: null,
    connected: false,
    items: [],
    active: null,
    preview: null,
    pending: [],
    flushTimer: 0,
    cursorTimer: 0,
    color: COLORS[1],
    tool: 'pen',
    selected: null,
    drag: null,
    size: SIZES[1],
    lessonId: 'pesce',
    seq: 0,
    guestSeq: 0,
    drawing: false,
    erasing: false,
    lastErase: null,
    roster: [],
    cursors: {}
  };

  var sx = 0;
  var sy = 0;
  var raf = 0;
  var animRaf = 0;
  var noticeTimer = 0;

  /* ---------- stato della stanza ---------- */

  function setStatus(kind, text) {
    statusEl.dataset.state = kind;
    statusEl.textContent = text;
  }

  function setRoomVisible(visible) {
    roomIdle.hidden = visible;
    roomLive.hidden = !visible;
  }

  function randomCode() {
    var out = '';
    var bytes = new Uint32Array(5);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var b = 0; b < 5; b++) bytes[b] = Math.floor(Math.random() * 4294967295);
    }
    for (var i = 0; i < 5; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return out;
  }

  function makeId(prefix) {
    return (prefix || 's') + '-' + state.selfId + '-' + (++state.seq) + '-' + Date.now().toString(36) +
      '-' + Math.floor(Math.random() * 1e6).toString(36);
  }

  function shareUrl(code) {
    return window.location.origin + window.location.pathname + '?room=' + encodeURIComponent(code);
  }

  function rememberCode(code) {
    try {
      window.history.replaceState(null, '', code ? '?room=' + code : window.location.pathname);
    } catch (err) { /* file:// o history bloccata */ }
  }

  /* ---------- connessione ---------- */

  function teardown() {
    state.connected = false;
    state.drawing = false;
    state.erasing = false;
    state.active = null;
    state.preview = null;
    state.lastErase = null;
    state.drag = null;
    state.selected = null;
    state.cursors = {};
    if (state.peer) {
      try { state.peer.destroy(); } catch (err) { /* ignora */ }
    }
    state.peer = null;
    state.conns = [];
    state.pending = [];
    if (state.flushTimer) {
      window.clearTimeout(state.flushTimer);
      state.flushTimer = 0;
    }
    if (state.cursorTimer) {
      window.clearTimeout(state.cursorTimer);
      state.cursorTimer = 0;
    }
  }

  function rawSend(conn, message) {
    if (!conn || !conn.open) return;
    try { conn.send(message); } catch (err) { /* canale chiuso */ }
  }

  function sendRawAll(message) {
    if (state.role === 'host') {
      state.conns.forEach(function (entry) {
        if (entry.id) rawSend(entry.conn, message);
      });
    } else if (state.conns[0]) {
      rawSend(state.conns[0].conn, message);
    }
  }

  function send(message) {
    message.from = state.selfId;
    sendRawAll(message);
  }

  function hostPeople() {
    var people = [{ id: 'host', color: state.color, label: 'Chi ha aperto' }];
    state.conns.forEach(function (entry) {
      if (entry.id) people.push({ id: entry.id, color: entry.color, label: entry.label });
    });
    return people;
  }

  function connectedGuests() {
    var n = 0;
    state.conns.forEach(function (entry) { if (entry.id) n++; });
    return n;
  }

  function broadcastRoster() {
    if (state.role === 'host') sendRawAll({ t: 'roster', people: hostPeople() });
  }

  function updateStatus() {
    if (state.role === 'host') {
      var n = connectedGuests();
      if (n === 0) {
        setStatus('waiting', 'Stanza ' + state.code + ' pronta. Manda il link: chi entra disegna sulla stessa tela. Possono entrare più amici insieme.');
      } else if (n === 1) {
        setStatus('online', 'Collegato: 1 amico sta disegnando con te. Puoi invitare anche altri.');
      } else {
        setStatus('online', 'Collegati: ' + n + ' amici stanno disegnando con te.');
      }
    } else if (state.role === 'guest') {
      if (!state.connected) return;
      var total = Math.max(1, state.roster.length);
      if (total === 1) {
        setStatus('online', 'Collegato alla stanza ' + state.code + '. Sei l\'unico per ora: manda il link ai tuoi amici.');
      } else {
        setStatus('online', 'Collegati in ' + total + ' sulla stessa tela: ognuno ha il suo colore.');
      }
    }
  }

  function createRoom() {
    if (typeof window.Peer !== 'function') {
      setStatus('error', 'Libreria di collegamento non caricata: ricarica la pagina.');
      return;
    }
    teardown();
    startHost(randomCode());
  }

  function startHost(code) {
    state.role = 'host';
    state.selfId = 'host';
    state.code = code;
    state.color = COLORS[1];
    state.items = [];
    state.roster = [{ id: 'host', color: state.color, label: 'Chi ha aperto' }];
    state.cursors = {};
    state.guestSeq = 0;
    rememberCode(code);
    roomCodeLabel.textContent = code;
    setRoomVisible(true);
    setStatus('waiting', 'Sto aprendo la stanza…');
    hideHint();
    renderTools();
    renderLegend();
    renderLessons();
    recompose();
    updateStatus();

    var peer = new window.Peer(PEER_PREFIX + code, { debug: 1 });
    state.peer = peer;

    peer.on('open', function () {
      if (state.code !== code) return;
      updateStatus();
    });

    peer.on('connection', function (conn) {
      if (state.role !== 'host' || state.code !== code) {
        try { conn.close(); } catch (err) { /* ignora */ }
        return;
      }
      if (state.conns.length >= MAX_GUESTS) {
        try { conn.close(); } catch (err) { /* stanza piena */ }
        return;
      }
      acceptGuest(conn);
    });

    peer.on('error', function (err) { handlePeerError(err); });
  }

  function joinRoom(code) {
    if (typeof window.Peer !== 'function') {
      setStatus('error', 'Libreria di collegamento non caricata: ricarica la pagina.');
      return;
    }
    teardown();
    state.role = 'guest';
    state.selfId = 'g-' + randomCode().toLowerCase() + '-' + Date.now().toString(36);
    state.code = code;
    state.color = COLORS[4];
    state.items = [];
    state.roster = [{ id: state.selfId, color: state.color, label: 'Tu' }];
    state.cursors = {};
    rememberCode(code);
    roomCodeLabel.textContent = code;
    setRoomVisible(true);
    setStatus('connecting', 'Mi collego alla stanza ' + code + '…');
    hideHint();
    renderTools();
    renderLegend();
    renderLessons();
    recompose();

    var peer = new window.Peer({ debug: 1 });
    state.peer = peer;

    peer.on('open', function () {
      if (state.code !== code || state.role !== 'guest') return;
      var conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      acceptHost(conn);
    });

    peer.on('error', function (err) { handlePeerError(err); });
  }

  function acceptGuest(conn) {
    var entry = { conn: conn, id: null, color: COLORS[0], label: '', cursor: null };
    state.conns.push(entry);

    conn.on('data', function (data) { onHostData(entry, data); });
    conn.on('close', function () { removeGuest(entry); });
    conn.on('error', function () { removeGuest(entry); });
  }

  function removeGuest(entry) {
    var index = state.conns.indexOf(entry);
    if (index < 0) return;
    state.conns.splice(index, 1);
    if (entry.id) delete state.cursors[entry.id];
    if (state.role === 'host' && state.code) {
      state.roster = hostPeople();
      broadcastRoster();
      renderLegend();
      updateStatus();
      requestDraw();
    }
  }

  function pickGuestColor(preferred) {
    var used = {};
    hostPeople().forEach(function (p) { if (p.color) used[p.color] = true; });
    if (preferred && !used[preferred]) return preferred;
    for (var i = 0; i < COLORS.length; i++) {
      if (!used[COLORS[i]]) return COLORS[i];
    }
    return hslToHex(Math.floor(Math.random() * 360), 72, 52);
  }

  function acceptHost(conn) {
    state.conns = [{ conn: conn, id: 'host' }];
    var opened = false;

    function onOpen() {
      if (opened) return;
      opened = true;
      state.connected = true;
      send({ t: 'hello', id: state.selfId, color: state.color, lesson: state.lessonId });
      updateStatus();
      hideHint();
      renderLegend();
      requestDraw();
    }

    conn.on('open', onOpen);
    if (conn.open) onOpen();
    conn.on('data', function (data) { onGuestData(data); });
    conn.on('close', function () { hostGone('offline'); });
    conn.on('error', function () { hostGone('error'); });
  }

  function hostGone(kind) {
    state.connected = false;
    state.conns = [];
    state.cursors = {};
    state.roster = [{ id: state.selfId, color: state.color, label: 'Tu' }];
    if (kind === 'error') {
      setStatus('error', 'Collegamento interrotto. Riprova a creare o entrare nella stanza.');
    } else {
      setStatus('offline', 'La stanza si è chiusa. Il disegno resta qui: crea una nuova stanza o entra con un codice.');
    }
    renderLegend();
    requestDraw();
  }

  function handlePeerError(err) {
    var type = err && err.type ? err.type : 'errore';
    if (type === 'unavailable-id' && state.role === 'host') {
      setStatus('waiting', 'Codice occupato da una sessione precedente: ne genero un altro…');
      var next = randomCode();
      window.setTimeout(function () { startHost(next); }, 700);
      return;
    }
    if (type === 'peer-unavailable') {
      state.connected = false;
      setStatus('error', 'Nessuno in questa stanza. Controlla il codice o chiedi a chi l\'ha creata di aprirla di nuovo.');
      return;
    }
    if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
      state.connected = false;
      setStatus('error', 'Server di segnalazione non raggiungibile. Controlla la connessione e riprova.');
      return;
    }
    setStatus('error', 'Collegamento non riuscito (' + type + '). Riprova.');
  }

  /* ---------- messaggi ---------- */

  function sendHello() {
    send({ t: 'hello', id: state.selfId, color: state.color, lesson: state.lessonId });
  }

  function sendSnapshotTo(entry) {
    var items = [];
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].done !== false) items.push(serializeItem(state.items[i]));
    }
    rawSend(entry.conn, { t: 'snapshot', lesson: state.lessonId, items: items });
  }

  function serializeStroke(stroke) {
    return {
      id: stroke.id,
      kind: 'stroke',
      color: stroke.color,
      size: stroke.size,
      pts: stroke.pts.map(function (p) {
        return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
      })
    };
  }

  function serializeItem(item) {
    if (item.kind === 'fill') {
      return {
        id: item.id,
        kind: 'fill',
        color: item.color,
        x: Math.round(item.x * 10) / 10,
        y: Math.round(item.y * 10) / 10
      };
    }
    if (item.kind === 'image') {
      return {
        id: item.id,
        kind: 'image',
        src: item.src,
        x: Math.round(item.x), y: Math.round(item.y),
        w: Math.round(item.w), h: Math.round(item.h),
        gif: !!item.gif
      };
    }
    if (item.kind === 'text') {
      return {
        id: item.id,
        kind: 'text',
        text: item.text,
        color: item.color,
        x: Math.round(item.x), y: Math.round(item.y),
        size: item.size
      };
    }
    return serializeStroke(item);
  }

  function onHostData(entry, data) {
    if (!data || typeof data !== 'object') return;

    if (data.t === 'hello') {
      if (entry.id || state.role !== 'host') return;
      var id = typeof data.id === 'string' && data.id && data.id !== 'host' ? data.id.slice(0, 48) : makeId('g');
      var duplicate = state.conns.some(function (c) { return c !== entry && c.id === id; });
      if (duplicate) id = id + '-' + (++state.seq);
      entry.id = id;
      entry.color = pickGuestColor(normalizeColor(data.color));
      entry.label = 'Amico ' + (++state.guestSeq);

      if (typeof data.lesson === 'string' && isLessonId(data.lesson) && data.lesson !== state.lessonId) {
        state.lessonId = data.lesson;
        renderLessons();
        requestDraw();
      }

      rawSend(entry.conn, { t: 'assign', color: entry.color, label: entry.label });
      state.roster = hostPeople();
      broadcastRoster();
      send({ t: 'lesson', lesson: state.lessonId });
      sendSnapshotTo(entry);
      renderLegend();
      updateStatus();
      requestDraw();
      return;
    }

    if (!entry.id) return;

    if (data.t === 'color') {
      var color = normalizeColor(data.color);
      if (color) {
        entry.color = color;
        state.roster = hostPeople();
        broadcastRoster();
        renderLegend();
        requestDraw();
      }
      return;
    }

    var relay = {};
    for (var key in data) {
      if (Object.prototype.hasOwnProperty.call(data, key)) relay[key] = data[key];
    }
    relay.from = entry.id;

    state.conns.forEach(function (other) {
      if (other !== entry && other.id && other.conn.open) rawSend(other.conn, relay);
    });
    applyRemote(relay);
  }

  function onGuestData(data) {
    if (!data || typeof data !== 'object') return;
    switch (data.t) {
      case 'roster':
        if (Array.isArray(data.people)) {
          var seen = {};
          state.roster = [];
          data.people.forEach(function (p) {
            if (!p || typeof p.id !== 'string' || seen[p.id]) return;
            seen[p.id] = true;
            state.roster.push({
              id: p.id,
              color: normalizeColor(p.color) || '#1f6feb',
              label: typeof p.label === 'string' ? p.label : 'Amico'
            });
          });
          var hasSelf = state.roster.some(function (p) { return p.id === state.selfId; });
          if (!hasSelf) state.roster.push({ id: state.selfId, color: state.color, label: 'Tu' });
          state.roster.forEach(function (p) {
            if (p.id === state.selfId) p.color = state.color;
          });
          Object.keys(state.cursors).forEach(function (id) {
            if (!seen[id]) delete state.cursors[id];
          });
          renderLegend();
          updateStatus();
          requestDraw();
        }
        break;
      case 'assign':
        var assigned = normalizeColor(data.color);
        if (assigned) {
          state.color = assigned;
          state.roster.forEach(function (p) {
            if (p.id === state.selfId) p.color = assigned;
          });
          renderTools();
          renderLegend();
        }
        break;
      case 'snapshot':
        loadSnapshot(data);
        break;
      default:
        applyRemote(data);
        break;
    }
  }

  function loadSnapshot(data) {
    state.items = [];
    if (Array.isArray(data.items)) {
      data.items.forEach(function (raw) {
        var item = parseItem(raw);
        if (item) state.items.push(item);
      });
    }
    if (typeof data.lesson === 'string') applyLesson(data.lesson, false);
    recompose();
    renderLessons();
  }

  function applyRemote(message) {
    if (!message || typeof message !== 'object') return;
    var from = typeof message.from === 'string' ? message.from : 'host';
    switch (message.t) {
      case 'lesson':
        if (typeof message.lesson === 'string') applyLesson(message.lesson, false);
        break;
      case 's':
        applySegment(message);
        break;
      case 'e':
        finishRemoteStroke(message.id);
        break;
      case 'item':
        if (mergeItem(message.item)) recompose();
        break;
      case 'move':
        if (applyRemoteMove(message)) recompose();
        break;
      case 'undo':
        if (removeItem(message.id)) recompose();
        break;
      case 'clear':
        if (state.items.length) {
          state.items = [];
          state.selected = null;
          recompose();
        }
        break;
      case 'cursor':
        if (from !== state.selfId && typeof message.x === 'number' && typeof message.y === 'number') {
          state.cursors[from] = clampPoint(message.x, message.y);
          requestDraw();
        }
        break;
      default:
        break;
    }
  }

  function parseItem(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    var color = normalizeColor(raw.color) || '#17130f';
    if (raw.kind === 'fill') {
      var fx = Number(raw.x);
      var fy = Number(raw.y);
      if (!isFinite(fx) || !isFinite(fy)) return null;
      return {
        id: raw.id,
        kind: 'fill',
        color: color,
        x: clampX(fx),
        y: clampY(fy),
        remote: true,
        done: true,
        mask: null
      };
    }
    if (raw.kind === 'image') {
      if (typeof raw.src !== 'string' || !/^data:image\//i.test(raw.src)) return null;
      var ix = Number(raw.x);
      var iy = Number(raw.y);
      var iw = Number(raw.w);
      var ih = Number(raw.h);
      if (!isFinite(ix) || !isFinite(iy) || !isFinite(iw) || !isFinite(ih)) return null;
      if (iw < 4 || ih < 4 || iw > LOGICAL_W || ih > LOGICAL_H) return null;
      var imageItem = {
        id: raw.id,
        kind: 'image',
        src: raw.src,
        x: clampX(ix),
        y: clampY(iy),
        w: iw,
        h: ih,
        gif: !!raw.gif,
        remote: true,
        done: true,
        mask: null,
        img: null,
        loaded: false
      };
      prepareImage(imageItem);
      return imageItem;
    }
    if (raw.kind === 'text') {
      if (typeof raw.text !== 'string') return null;
      var text = raw.text.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!text) return null;
      var tx = Number(raw.x);
      var ty = Number(raw.y);
      var tsize = Number(raw.size);
      if (!isFinite(tx) || !isFinite(ty)) return null;
      if (!isFinite(tsize)) tsize = 40;
      tsize = Math.min(Math.max(tsize, 12), 140);
      var textItem = {
        id: raw.id,
        kind: 'text',
        text: text,
        color: color,
        x: clampX(tx),
        y: clampY(ty),
        size: tsize,
        remote: true,
        done: true,
        mask: null,
        w: 0,
        h: 0
      };
      measureTextItem(textItem);
      return textItem;
    }
    if (!Array.isArray(raw.pts)) return null;
    var size = typeof raw.size === 'number' && raw.size > 0 ? raw.size : SIZES[1];
    var item = {
      id: raw.id,
      kind: 'stroke',
      color: color,
      size: Math.min(size, 80),
      pts: [],
      remote: true,
      done: true
    };
    appendPairs(item, raw.pts);
    if (!item.pts.length) return null;
    return item;
  }

  function findItem(id) {
    for (var i = state.items.length - 1; i >= 0; i--) {
      if (state.items[i].id === id) return state.items[i];
    }
    return null;
  }

  function mergeItem(raw) {
    var parsed = parseItem(raw);
    if (!parsed) return null;
    if (findItem(parsed.id)) return null;
    state.items.push(parsed);
    return parsed;
  }

  function appendPairs(item, pairs) {
    pairs.forEach(function (pair) {
      if (!Array.isArray(pair) || pair.length < 2) return;
      item.pts.push(clampPoint(Number(pair[0]) || 0, Number(pair[1]) || 0));
    });
  }

  function applySegment(message) {
    if (!message || !message.id || !Array.isArray(message.pts) || !message.pts.length) return;
    var item = findItem(message.id);
    if (!item) {
      item = {
        id: String(message.id),
        kind: 'stroke',
        color: normalizeColor(message.color) || '#17130f',
        size: typeof message.size === 'number' && message.size > 0 ? Math.min(message.size, 80) : SIZES[1],
        pts: [],
        remote: true,
        done: false
      };
      state.items.push(item);
    }
    if (item.kind !== 'stroke') return;
    appendPairs(item, message.pts);
    requestDraw();
  }

  function finishRemoteStroke(id) {
    var item = findItem(id);
    if (!item || item.done !== false) return;
    item.done = true;
    recompose();
  }

  function removeItem(id) {
    if (state.selected === id) state.selected = null;
    if (state.drag && state.drag.id === id) state.drag = null;
    for (var i = state.items.length - 1; i >= 0; i--) {
      if (state.items[i].id === id) {
        state.items.splice(i, 1);
        return true;
      }
    }
    return false;
  }

  function removeLastOwn() {
    for (var i = state.items.length - 1; i >= 0; i--) {
      if (!state.items[i].remote) {
        var id = state.items[i].id;
        state.items.splice(i, 1);
        send({ t: 'undo', id: id });
        recompose();
        return;
      }
    }
  }

  function clearAll() {
    state.items = [];
    state.active = null;
    state.preview = null;
    state.selected = null;
    state.drag = null;
    send({ t: 'clear' });
    recompose();
  }

  function applyLesson(id, shouldBroadcast) {
    if (!isLessonId(id)) return;
    state.lessonId = id;
    renderLessons();
    requestDraw();
    if (shouldBroadcast) send({ t: 'lesson', lesson: id });
  }

  function flushPending() {
    state.flushTimer = 0;
    if (!state.pending.length || !state.active) return;
    var batch = state.pending;
    state.pending = [];
    send({
      t: 's',
      id: state.active.id,
      color: state.active.color,
      size: state.active.size,
      pts: batch
    });
  }

  function queuePoints(points) {
    for (var i = 0; i < points.length; i++) {
      state.pending.push([Math.round(points[i].x * 10) / 10, Math.round(points[i].y * 10) / 10]);
    }
    if (!state.flushTimer) state.flushTimer = window.setTimeout(flushPending, FLUSH_MS);
  }

  function queueCursor(point) {
    if (!state.code || state.cursorTimer) return;
    state.cursorTimer = window.setTimeout(function () {
      state.cursorTimer = 0;
      send({ t: 'cursor', x: Math.round(point.x), y: Math.round(point.y) });
    }, CURSOR_MS);
  }

  /* ---------- riempimento (secchio) ---------- */

  function floodFill(item) {
    var W = LOGICAL_W;
    var H = LOGICAL_H;
    var px = Math.floor(item.x);
    var py = Math.floor(item.y);
    if (px < 0 || py < 0 || px >= W || py >= H) return null;

    var img = paperCtx.getImageData(0, 0, W, H);
    var data = img.data;
    var seed = (py * W + px) * 4;
    var tr = data[seed];
    var tg = data[seed + 1];
    var tb = data[seed + 2];
    var fill = hexToRgb(item.color);
    if (Math.abs(tr - fill.r) <= 4 && Math.abs(tg - fill.g) <= 4 && Math.abs(tb - fill.b) <= 4) {
      return null;
    }

    var mask = new Uint8Array(W * H);
    var stack = [px, py];
    var tol = FILL_TOLERANCE;

    function matches(x, y) {
      var idx = y * W + x;
      if (mask[idx]) return false;
      var p = idx * 4;
      return Math.abs(data[p] - tr) <= tol &&
        Math.abs(data[p + 1] - tg) <= tol &&
        Math.abs(data[p + 2] - tb) <= tol;
    }

    while (stack.length) {
      var y = stack.pop();
      var x = stack.pop();
      if (!matches(x, y)) continue;

      var xl = x;
      while (xl > 0 && matches(xl - 1, y)) xl--;
      var xr = x;
      while (xr < W - 1 && matches(xr + 1, y)) xr++;

      for (var i = xl; i <= xr; i++) {
        var idx = y * W + i;
        mask[idx] = 1;
        var p = idx * 4;
        data[p] = fill.r;
        data[p + 1] = fill.g;
        data[p + 2] = fill.b;
        data[p + 3] = 255;
      }

      for (var ny = y - 1; ny <= y + 1; ny += 2) {
        if (ny < 0 || ny >= H) continue;
        var inSpan = false;
        for (var nx = xl; nx <= xr; nx++) {
          if (matches(nx, ny)) {
            if (!inSpan) {
              stack.push(nx, ny);
              inSpan = true;
            }
          } else {
            inSpan = false;
          }
        }
      }
    }

    paperCtx.putImageData(img, 0, 0);
    return mask;
  }

  /* ---------- disegno ---------- */

  function requestDraw() {
    if (!raf) raf = window.requestAnimationFrame(paint);
  }

  function recompose() {
    paperCtx.setTransform(1, 0, 0, 1, 0, 0);
    paperCtx.globalAlpha = 1;
    paperCtx.fillStyle = PAPER;
    paperCtx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    paperCtx.lineCap = 'round';
    paperCtx.lineJoin = 'round';

    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      if (item.done === false) continue;
      if (item.kind === 'fill') {
        item.mask = floodFill(item);
      } else if (item.kind === 'image') {
        if (!(state.drag && state.drag.id === item.id) && !item.gif && item.loaded && item.img) {
          paperCtx.drawImage(item.img, item.x, item.y, item.w, item.h);
        }
        item.mask = null;
      } else if (item.kind === 'text') {
        drawText(paperCtx, item);
        item.mask = null;
      } else {
        drawStroke(paperCtx, item);
        item.mask = null;
      }
    }
    requestDraw();
  }

  function textFont(size) {
    return '700 ' + size + 'px "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  }

  function measureTextItem(item) {
    paperCtx.save();
    paperCtx.font = textFont(item.size);
    var width = paperCtx.measureText(item.text).width;
    paperCtx.restore();
    item.w = Math.max(8, Math.ceil(width));
    item.h = Math.ceil(item.size * 1.25);
  }

  function drawText(target, item) {
    target.save();
    target.font = textFont(item.size);
    target.textBaseline = 'top';
    target.fillStyle = item.color;
    target.fillText(item.text, item.x, item.y);
    target.restore();
  }

  function drawStroke(target, stroke) {
    var pts = stroke.pts;
    if (!pts || !pts.length) return;
    target.strokeStyle = stroke.color;
    target.fillStyle = stroke.color;
    target.lineWidth = stroke.size;
    if (pts.length === 1) {
      target.beginPath();
      target.arc(pts[0].x, pts[0].y, stroke.size / 2, 0, Math.PI * 2);
      target.fill();
      return;
    }
    target.beginPath();
    target.moveTo(pts[0].x, pts[0].y);
    for (var p = 1; p < pts.length; p++) {
      target.lineTo(pts[p].x, pts[p].y);
    }
    target.stroke();
  }

  function drawPreview(target, preview) {
    target.save();
    target.globalAlpha = 0.8;
    target.strokeStyle = state.color;
    target.fillStyle = state.color;
    target.lineWidth = state.size;
    target.beginPath();
    if (preview.kind === 'line') {
      target.moveTo(preview.a.x, preview.a.y);
      target.lineTo(preview.b.x, preview.b.y);
    } else {
      var x0 = Math.min(preview.a.x, preview.b.x);
      var x1 = Math.max(preview.a.x, preview.b.x);
      var y0 = Math.min(preview.a.y, preview.b.y);
      var y1 = Math.max(preview.a.y, preview.b.y);
      target.moveTo(x0, y1);
      target.lineTo(x1, y1);
      target.lineTo((x0 + x1) / 2, y0);
      target.closePath();
    }
    target.stroke();
    target.restore();
  }

  function rosterColor(id) {
    for (var i = 0; i < state.roster.length; i++) {
      if (state.roster[i].id === id) return state.roster[i].color;
    }
    return '#1f6feb';
  }

  function paint() {
    raf = 0;
    if (!sx || !sy) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.drawImage(paperCanvas, 0, 0, LOGICAL_W, LOGICAL_H);

    for (var gi = 0; gi < state.items.length; gi++) {
      var gitem = state.items[gi];
      if (gitem.kind === 'image' && gitem.loaded && gitem.img &&
          (gitem.gif || (state.drag && state.drag.id === gitem.id))) {
        ctx.drawImage(gitem.img, gitem.x, gitem.y, gitem.w, gitem.h);
      }
    }

    var lesson = lessonById(state.lessonId);
    if (lesson) {
      ctx.save();
      ctx.setLineDash([16, 14]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(90, 130, 190, 0.42)';
      ctx.stroke(new Path2D(lesson.d));
      ctx.restore();
    }

    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].done === false) drawStroke(ctx, state.items[i]);
    }

    if (state.preview) drawPreview(ctx, state.preview);

    if (state.code) {
      Object.keys(state.cursors).forEach(function (id) {
        var c = state.cursors[id];
        if (!c || id === state.selfId) return;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 9, 0, Math.PI * 2);
        ctx.fillStyle = rosterColor(id);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255, 253, 249, 0.95)';
        ctx.stroke();
      });
    }

    drawSelection();
  }

  function renderToImage() {
    var out = document.createElement('canvas');
    out.width = 2000;
    out.height = Math.round(2000 * LOGICAL_H / LOGICAL_W);
    var octx = out.getContext('2d');
    octx.fillStyle = PAPER;
    octx.fillRect(0, 0, out.width, out.height);
    octx.imageSmoothingEnabled = true;
    octx.drawImage(paperCanvas, 0, 0, out.width, out.height);
    var scaleX = out.width / LOGICAL_W;
    var scaleY = out.height / LOGICAL_H;
    octx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      if (item.done === false) drawStroke(octx, item);
      if (item.kind === 'image' && item.gif && item.loaded && item.img) {
        octx.drawImage(item.img, item.x, item.y, item.w, item.h);
      }
    }
    return out;
  }

  function downloadDrawing() {
    var image = renderToImage();
    var name = 'matita-' + (state.code || 'tela') + '.png';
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

  function toggleFocus(force) {
    var on = typeof force === 'boolean' ? force : !document.body.classList.contains('focus-mode');
    document.body.classList.toggle('focus-mode', on);
    if (btnFocus) {
      btnFocus.textContent = on ? 'Esci dallo schermo pieno' : 'Schermo pieno';
      btnFocus.setAttribute('aria-pressed', String(on));
    }
    resize();
    window.setTimeout(resize, 60);
    window.setTimeout(resize, 200);
  }

  function fitCanvas() {
    var wrap = canvas.parentElement;
    if (document.body.classList.contains('focus-mode') && wrap) {
      var ratio = LOGICAL_W / LOGICAL_H;
      var availW = wrap.clientWidth;
      var availH = wrap.clientHeight;
      var w = availW;
      var h = w / ratio;
      if (h > availH) {
        h = availH;
        w = h * ratio;
      }
      canvas.style.width = Math.max(1, Math.floor(w)) + 'px';
      canvas.style.height = Math.max(1, Math.floor(h)) + 'px';
    } else if (canvas.style.width) {
      canvas.style.width = '';
      canvas.style.height = '';
    }
  }

  function resize() {
    fitCanvas();
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    sx = canvas.width / LOGICAL_W;
    sy = canvas.height / LOGICAL_H;
    requestDraw();
  }

  /* ---------- gomma ---------- */

  function eraserRadius() {
    return state.size * 2 + 6;
  }

  function distToSegment(px, py, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var lenSq = dx * dx + dy * dy;
    if (!lenSq) return Math.hypot(px - a.x, py - a.y);
    var t = ((px - a.x) * dx + (py - a.y) * dy) / lenSq;
    t = Math.min(Math.max(t, 0), 1);
    return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
  }

  function hitItem(item, p, radius) {
    if (item.kind === 'image' || item.kind === 'text') {
      var ox = Math.min(Math.max(p.x, item.x), item.x + item.w);
      var oy = Math.min(Math.max(p.y, item.y), item.y + item.h);
      return Math.hypot(p.x - ox, p.y - oy) <= radius;
    }
    if (item.kind === 'fill') {
      if (!item.mask) return false;
      var offsets = [[0, 0]];
      for (var k = 0; k < 8; k++) {
        var ang = k * Math.PI / 4;
        offsets.push([Math.cos(ang) * radius * 0.65, Math.sin(ang) * radius * 0.65]);
      }
      for (var o = 0; o < offsets.length; o++) {
        var fx = Math.floor(p.x + offsets[o][0]);
        var fy = Math.floor(p.y + offsets[o][1]);
        if (fx < 0 || fy < 0 || fx >= LOGICAL_W || fy >= LOGICAL_H) continue;
        if (item.mask[fy * LOGICAL_W + fx]) return true;
      }
      return false;
    }
    var pts = item.pts;
    var limit = radius + item.size / 2;
    if (!pts || !pts.length) return false;
    if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= limit;
    for (var i = 1; i < pts.length; i++) {
      if (distToSegment(p.x, p.y, pts[i - 1], pts[i]) <= limit) return true;
    }
    return false;
  }

  function eraseAt(point) {
    var radius = eraserRadius();
    var removed = [];
    for (var i = state.items.length - 1; i >= 0; i--) {
      var item = state.items[i];
      if (item === state.active) continue;
      if (hitItem(item, point, radius)) {
        state.items.splice(i, 1);
        removed.push(item.id);
      }
    }
    if (!removed.length) return;
    if (state.selected && !findItem(state.selected)) state.selected = null;
    recompose();
    removed.forEach(function (id) { send({ t: 'undo', id: id }); });
  }

  /* ---------- scritte ---------- */

  function addTextItem(text, point) {
    var fontSize = Math.round(state.size * 3.5 + 18);
    var item = {
      id: makeId('txt'),
      kind: 'text',
      text: text,
      color: state.color,
      x: point.x,
      y: point.y,
      size: fontSize,
      remote: false,
      done: true,
      mask: null,
      w: 0,
      h: 0
    };
    measureTextItem(item);
    if (item.x + item.w > LOGICAL_W) item.x = Math.max(0, LOGICAL_W - item.w - 4);
    if (item.y + item.h > LOGICAL_H) item.y = Math.max(0, LOGICAL_H - item.h - 4);
    item.x = Math.round(item.x);
    item.y = Math.round(item.y);
    state.items.push(item);
    recompose();
    send({ t: 'item', item: serializeItem(item) });
  }

  /* ---------- foto e GIF ---------- */

  function showNotice(text) {
    if (!duoHint) return;
    duoHint.textContent = text;
    duoHint.hidden = false;
    if (noticeTimer) window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(function () {
      noticeTimer = 0;
      duoHint.textContent = 'Crea una stanza per disegnare';
      if (state.code) duoHint.hidden = true;
    }, 2800);
  }

  function hasGif() {
    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      if (item.kind === 'image' && item.gif) return true;
    }
    return false;
  }

  function animTick() {
    animRaf = 0;
    if (!hasGif()) return;
    requestDraw();
    animRaf = window.requestAnimationFrame(animTick);
  }

  function ensureAnim() {
    if (animRaf || !hasGif()) return;
    animRaf = window.requestAnimationFrame(animTick);
  }

  function prepareImage(item) {
    var img = new Image();
    item.img = img;
    item.loaded = false;
    img.onload = function () {
      item.loaded = true;
      recompose();
      ensureAnim();
    };
    img.onerror = function () {
      item.loaded = false;
    };
    img.src = item.src;
  }

  function loadImportedImage(src, isGif) {
    var probe = new Image();
    probe.onerror = function () { showNotice('Immagine non valida.'); };
    probe.onload = function () {
      var nw = probe.naturalWidth || probe.width || 1;
      var nh = probe.naturalHeight || probe.height || 1;
      var finalSrc = src;
      if (!isGif) {
        var maxSide = 800;
        var scale = Math.min(1, maxSide / Math.max(nw, nh));
        var outW = Math.max(1, Math.round(nw * scale));
        var outH = Math.max(1, Math.round(nh * scale));
        var oc = document.createElement('canvas');
        oc.width = outW;
        oc.height = outH;
        var octx = oc.getContext('2d');
        octx.drawImage(probe, 0, 0, outW, outH);
        try {
          finalSrc = oc.toDataURL('image/webp', 0.84);
        } catch (err) {
          finalSrc = src;
        }
        if (finalSrc.indexOf('data:image/') !== 0) finalSrc = src;
      }

      var aspect = nw / nh;
      var maxW = LOGICAL_W * 0.55;
      var maxH = LOGICAL_H * 0.55;
      var w = maxW;
      var h = w / aspect;
      if (h > maxH) {
        h = maxH;
        w = h * aspect;
      }
      w = Math.max(8, Math.round(w));
      h = Math.max(8, Math.round(h));

      var item = {
        id: makeId('img'),
        kind: 'image',
        src: finalSrc,
        x: Math.round((LOGICAL_W - w) / 2),
        y: Math.round((LOGICAL_H - h) / 2),
        w: w,
        h: h,
        gif: isGif,
        remote: false,
        done: true,
        mask: null,
        img: null,
        loaded: false
      };
      prepareImage(item);
      state.items.push(item);
      state.selected = item.id;
      state.tool = 'move';
      renderTools();
      recompose();
      send({ t: 'item', item: serializeItem(item) });
      ensureAnim();
      showNotice(isGif ? 'GIF aggiunta: trascinala per spostarla, tira l\'angolo per ingrandirla'
        : 'Foto aggiunta: trascinala per spostarla, tira l\'angolo per ingrandirla');
    };
    probe.src = src;
  }

  /* ---------- spostare e ingrandire foto e GIF ---------- */

  function selectedImage() {
    if (!state.selected) return null;
    var item = findItem(state.selected);
    if (!item || item.kind !== 'image') return null;
    return item;
  }

  function imageAt(point) {
    for (var i = state.items.length - 1; i >= 0; i--) {
      var item = state.items[i];
      if (item.kind !== 'image') continue;
      if (point.x >= item.x && point.x <= item.x + item.w &&
          point.y >= item.y && point.y <= item.y + item.h) return item;
    }
    return null;
  }

  function nearResizeHandle(item, point) {
    return Math.hypot(point.x - (item.x + item.w), point.y - (item.y + item.h)) <= HANDLE_HIT;
  }

  function clampImageRect(x, y, w, h) {
    w = Math.min(Math.max(w, MIN_IMAGE_SIDE), LOGICAL_W);
    h = Math.min(Math.max(h, MIN_IMAGE_SIDE), LOGICAL_H);
    x = Math.min(Math.max(x, 0), LOGICAL_W - w);
    y = Math.min(Math.max(y, 0), LOGICAL_H - h);
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  function applyRemoteMove(message) {
    var item = findItem(message.id);
    if (!item || item.kind !== 'image') return false;
    var x = Number(message.x);
    var y = Number(message.y);
    var w = Number(message.w);
    var h = Number(message.h);
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return false;
    if (state.drag && state.drag.id === item.id) return false;
    var rect = clampImageRect(x, y, w, h);
    item.x = rect.x;
    item.y = rect.y;
    item.w = rect.w;
    item.h = rect.h;
    return true;
  }

  function sendImageRect(item) {
    send({
      t: 'move',
      id: item.id,
      x: Math.round(item.x),
      y: Math.round(item.y),
      w: Math.round(item.w),
      h: Math.round(item.h)
    });
  }

  function startImageDrag(item, mode, point) {
    state.drag = {
      id: item.id,
      mode: mode,
      start: point,
      orig: { x: item.x, y: item.y, w: item.w, h: item.h },
      aspect: item.w / item.h,
      moved: false
    };
    state.drawing = true;
    state.erasing = false;
    state.active = null;
    state.preview = null;
  }

  function moveImageDrag(point) {
    var drag = state.drag;
    if (!drag) return;
    var item = findItem(drag.id);
    if (!item || item.kind !== 'image') {
      state.drag = null;
      state.drawing = false;
      return;
    }
    var dx = point.x - drag.start.x;
    var dy = point.y - drag.start.y;
    if (drag.mode === 'move') {
      var mx = Math.min(Math.max(drag.orig.x + dx, 0), LOGICAL_W - item.w);
      var my = Math.min(Math.max(drag.orig.y + dy, 0), LOGICAL_H - item.h);
      item.x = Math.round(mx);
      item.y = Math.round(my);
    } else {
      var w = Math.max(MIN_IMAGE_SIDE, drag.orig.w + dx);
      var h = w / drag.aspect;
      if (h < MIN_IMAGE_SIDE) {
        h = MIN_IMAGE_SIDE;
        w = h * drag.aspect;
      }
      var maxW = LOGICAL_W - drag.orig.x;
      var maxH = LOGICAL_H - drag.orig.y;
      if (w > maxW) {
        w = maxW;
        h = w / drag.aspect;
      }
      if (h > maxH) {
        h = maxH;
        w = h * drag.aspect;
      }
      w = Math.max(MIN_IMAGE_SIDE, w);
      h = Math.max(MIN_IMAGE_SIDE, h);
      item.x = drag.orig.x;
      item.y = drag.orig.y;
      item.w = Math.round(w);
      item.h = Math.round(h);
    }
    drag.moved = true;
    sendImageRect(item);
    requestDraw();
  }

  function drawSelection() {
    if (state.tool !== 'move') return;
    var item = selectedImage();
    if (!item) return;
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1f6feb';
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(item.x, item.y, item.w, item.h);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(item.x + item.w, item.y + item.h, HANDLE_R, 0, Math.PI * 2);
    ctx.fillStyle = '#1f6feb';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fffdf9';
    ctx.stroke();
    ctx.restore();
  }

  function importImageFile(file) {
    if (!file) return;
    if (!state.code) {
      setStatus('idle', 'Crea una stanza o entra con un codice per aggiungere immagini.');
      return;
    }
    var type = (file.type || '').toLowerCase();
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(type)) {
      showNotice('Formato non supportato: usa foto JPG, PNG, WebP o GIF.');
      return;
    }
    var isGif = type === 'image/gif';
    var limit = isGif ? 2.5 * 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size > limit) {
      showNotice(isGif ? 'GIF troppo grande (massimo 2,5 MB).' : 'Foto troppo grande (massimo 15 MB).');
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () { showNotice('Impossibile leggere il file.'); };
    reader.onload = function () {
      var src = String(reader.result || '');
      if (src.indexOf('data:image/') !== 0) {
        showNotice('Immagine non valida.');
        return;
      }
      loadImportedImage(src, isGif);
    };
    reader.readAsDataURL(file);
  }

  /* ---------- forme ---------- */

  function shapePoints(preview) {
    var a = preview.a;
    var b = preview.b;
    if (preview.kind === 'line') {
      return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    }
    var x0 = Math.min(a.x, b.x);
    var x1 = Math.max(a.x, b.x);
    var y0 = Math.min(a.y, b.y);
    var y1 = Math.max(a.y, b.y);
    var top = { x: (x0 + x1) / 2, y: y0 };
    var right = { x: x1, y: y1 };
    var left = { x: x0, y: y1 };
    return [left, right, top, left];
  }

  function commitShape(preview) {
    var a = preview.a;
    var b = preview.b;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 6) return;
    var item = {
      id: makeId('shape'),
      kind: 'stroke',
      color: state.color,
      size: state.size,
      pts: shapePoints(preview),
      remote: false,
      done: true
    };
    state.items.push(item);
    recompose();
    send({ t: 'item', item: serializeItem(item) });
  }

  function useBucket(point) {
    var item = {
      id: makeId('fill'),
      kind: 'fill',
      color: state.color,
      x: point.x,
      y: point.y,
      remote: false,
      done: true,
      mask: null
    };
    state.items.push(item);
    recompose();
    if (!item.mask) {
      removeItem(item.id);
      requestDraw();
      return;
    }
    send({ t: 'item', item: serializeItem(item) });
  }

  /* ---------- input ---------- */

  function pointFromEvent(event) {
    var rect = canvas.getBoundingClientRect();
    return clampPoint(
      ((event.clientX - rect.left) / rect.width) * LOGICAL_W,
      ((event.clientY - rect.top) / rect.height) * LOGICAL_H
    );
  }

  canvas.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (!state.code) {
      setStatus('idle', 'Crea una stanza o entra con un codice per disegnare.');
      return;
    }
    var point = pointFromEvent(event);

    if (state.tool === 'bucket') {
      useBucket(point);
      return;
    }

    if (state.tool === 'text') {
      var typed = window.prompt('Scrivi il testo da aggiungere alla tela:', '');
      if (typed === null) return;
      typed = typed.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!typed) return;
      addTextItem(typed, point);
      return;
    }

    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(event.pointerId); } catch (err) { /* ignora */ }
    }

    if (state.tool === 'move') {
      var selected = selectedImage();
      if (selected && nearResizeHandle(selected, point)) {
        startImageDrag(selected, 'resize', point);
      } else {
        var target = imageAt(point);
        state.selected = target ? target.id : null;
        if (target) startImageDrag(target, 'move', point);
      }
      requestDraw();
      return;
    }

    if (state.tool === 'eraser') {
      state.drawing = true;
      state.erasing = true;
      state.lastErase = point;
      eraseAt(point);
      return;
    }

    if (state.tool === 'line' || state.tool === 'triangle') {
      state.drawing = true;
      state.erasing = false;
      state.preview = { kind: state.tool, a: point, b: point };
      requestDraw();
      return;
    }

    var item = {
      id: makeId('s'),
      kind: 'stroke',
      color: state.color,
      size: state.size,
      pts: [point],
      remote: false,
      done: false
    };
    state.items.push(item);
    state.active = item;
    state.drawing = true;
    state.erasing = false;
    state.pending = [];
    queuePoints([point]);
    requestDraw();
  });

  function updateMoveCursor(point) {
    var selected = selectedImage();
    var next = 'move';
    if (selected && nearResizeHandle(selected, point)) next = 'nwse-resize';
    else if (imageAt(point)) next = 'grab';
    if (canvas.style.cursor !== next) canvas.style.cursor = next;
  }

  canvas.addEventListener('pointermove', function (event) {
    var point = pointFromEvent(event);
    if (state.code) queueCursor(point);
    if (state.drag) {
      moveImageDrag(point);
      return;
    }
    if (!state.drawing) {
      if (state.tool === 'move') updateMoveCursor(point);
      return;
    }

    if (state.tool === 'eraser') {
      if (!state.lastErase || Math.hypot(point.x - state.lastErase.x, point.y - state.lastErase.y) >= 4) {
        state.lastErase = point;
        eraseAt(point);
      }
      return;
    }

    if (state.tool === 'pen' && state.active) {
      var pts = state.active.pts;
      var last = pts[pts.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) < 2) return;
      pts.push(point);
      queuePoints([point]);
      requestDraw();
      return;
    }

    if (state.preview) {
      state.preview.b = point;
      requestDraw();
    }
  });

  function endStroke(event) {
    if (!state.drawing) return;
    state.drawing = false;

    if (event && canvas.releasePointerCapture) {
      try { canvas.releasePointerCapture(event.pointerId); } catch (err) { /* ignora */ }
    }

    if (state.drag) {
      var drag = state.drag;
      state.drag = null;
      var dragged = findItem(drag.id);
      if (dragged) {
        if (drag.moved) sendImageRect(dragged);
        recompose();
      }
      requestDraw();
      return;
    }

    if (state.erasing || state.tool === 'eraser') {
      state.erasing = false;
      state.lastErase = null;
      return;
    }

    if (state.tool === 'pen' && state.active) {
      flushPending();
      var active = state.active;
      state.pending = [];
      state.active = null;
      active.done = true;
      recompose();
      send({ t: 'e', id: active.id });
      return;
    }

    if (state.preview) {
      var preview = state.preview;
      state.preview = null;
      commitShape(preview);
      requestDraw();
    }
  }

  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  canvas.addEventListener('pointerleave', function (event) {
    if (state.drawing) endStroke(event);
  });

  /* ---------- interfaccia ---------- */

  function pickColor(value) {
    var color = normalizeColor(value);
    if (!color) return;
    state.color = color;
    if (state.role === 'host') {
      state.roster = hostPeople();
      broadcastRoster();
      renderLegend();
      requestDraw();
    } else if (state.role === 'guest') {
      state.roster.forEach(function (p) {
        if (p.id === state.selfId) p.color = color;
      });
      send({ t: 'color', color: color });
      renderLegend();
    }
    renderTools();
  }

  function renderTools() {
    for (var t = 0; t < toolButtons.length; t++) {
      toolButtons[t].setAttribute('aria-pressed', String(toolButtons[t].dataset.tool === state.tool));
    }
    canvas.dataset.tool = state.tool;
    canvas.style.cursor = '';

    if (colorPicker) {
      colorPicker.innerHTML = '';
      COLORS.forEach(function (color) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch';
        btn.style.background = color;
        btn.setAttribute('aria-label', 'Colore ' + color);
        btn.setAttribute('aria-pressed', String(color === state.color));
        btn.addEventListener('click', function () { pickColor(color); });
        colorPicker.appendChild(btn);
      });
    }

    if (colorCustom) {
      if (normalizeColor(state.color)) colorCustom.value = state.color;
    }

    if (sizePicker) {
      sizePicker.innerHTML = '';
      SIZES.forEach(function (size) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'size-btn';
        btn.setAttribute('aria-label', 'Spessore ' + size + ' pixel');
        btn.setAttribute('aria-pressed', String(size === state.size));
        var dot = document.createElement('span');
        dot.className = 'size-dot';
        dot.style.width = Math.max(6, size) + 'px';
        dot.style.height = Math.max(6, size) + 'px';
        btn.appendChild(dot);
        btn.addEventListener('click', function () {
          state.size = size;
          renderTools();
        });
        sizePicker.appendChild(btn);
      });
    }
  }

  function renderLessons() {
    if (!lessonPicker) return;
    lessonPicker.innerHTML = '';
    lessonChoices().forEach(function (choice) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lesson-chip';
      btn.textContent = choice.name;
      btn.setAttribute('aria-pressed', String(choice.id === state.lessonId));
      btn.addEventListener('click', function () { applyLesson(choice.id, true); });
      lessonPicker.appendChild(btn);
    });
  }

  function renderLegend() {
    if (!legend) return;
    legend.innerHTML = '';
    var people = state.roster.length
      ? state.roster
      : [{ id: state.selfId || 'me', color: state.color, label: 'Tu' }];
    people.forEach(function (p) {
      var mine = p.id === state.selfId;
      legend.appendChild(legendItem(mine ? 'Tu' : p.label, mine ? state.color : p.color, mine));
    });
    if (state.code && people.length < 2) {
      legend.appendChild(legendItem(
        state.role === 'host' ? 'Amici (in attesa)' : 'Altri (in attesa)',
        '#c9bfb1',
        false
      ));
    }
  }

  function legendItem(label, color, mine) {
    var span = document.createElement('span');
    span.className = 'legend-item';
    if (!mine) span.classList.add('legend-item-partner');
    var dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.background = color;
    span.appendChild(dot);
    span.appendChild(document.createTextNode(label));
    return span;
  }

  function hideHint() {
    duoHint.hidden = true;
  }

  for (var tb = 0; tb < toolButtons.length; tb++) {
    toolButtons[tb].addEventListener('click', function () {
      var next = this.dataset.tool;
      if (!next) return;
      state.tool = next;
      state.preview = null;
      state.drag = null;
      state.drawing = false;
      renderTools();
      requestDraw();
    });
  }

  if (colorCustom) {
    colorCustom.addEventListener('input', function () { pickColor(colorCustom.value); });
  }

  if (btnImage && imageInput) {
    btnImage.addEventListener('click', function () {
      if (!state.code) {
        setStatus('idle', 'Crea una stanza o entra con un codice per aggiungere immagini.');
        return;
      }
      imageInput.value = '';
      imageInput.click();
    });
    imageInput.addEventListener('change', function () {
      var file = imageInput.files && imageInput.files[0];
      if (file) importImageFile(file);
    });
  }

  btnCreate.addEventListener('click', createRoom);

  btnJoin.addEventListener('click', function () {
    var code = (roomCodeInput.value || '').trim().toUpperCase();
    if (code.length !== 5) {
      setStatus('error', 'Il codice della stanza ha cinque caratteri.');
      return;
    }
    joinRoom(code);
  });

  roomCodeInput.addEventListener('input', function () {
    roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  });

  roomCodeInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') btnJoin.click();
  });

  btnCopy.addEventListener('click', function () {
    var link = shareUrl(state.code || '');
    var done = function () {
      btnCopy.textContent = 'Link copiato';
      window.setTimeout(function () { btnCopy.textContent = 'Copia link'; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, function () { window.prompt('Copia il link:', link); });
    } else {
      window.prompt('Copia il link:', link);
    }
  });

  btnLeave.addEventListener('click', function () {
    teardown();
    state.role = null;
    state.selfId = null;
    state.code = null;
    state.items = [];
    state.roster = [];
    rememberCode(null);
    setRoomVisible(false);
    setStatus('idle', 'Sei uscito dalla stanza. Creane una nuova o entra con un codice.');
    duoHint.hidden = false;
    roomCodeInput.value = '';
    renderLegend();
    renderTools();
    recompose();
  });

  btnUndo.addEventListener('click', function () {
    if (!state.code) return;
    removeLastOwn();
  });

  btnClear.addEventListener('click', function () {
    if (!state.code) return;
    clearAll();
  });

  if (btnDownload) {
    btnDownload.addEventListener('click', downloadDrawing);
  }

  if (btnFocus) {
    btnFocus.addEventListener('click', function () { toggleFocus(); });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && document.body.classList.contains('focus-mode')) toggleFocus(false);
  });

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) {
    new ResizeObserver(resize).observe(canvas);
  }

  window.MatitaDuo = {
    status: function () { return statusEl.dataset.state; },
    code: function () { return state.code; },
    connected: function () { return state.connected; },
    strokeCount: function () { return state.items.length; },
    lesson: function () { return state.lessonId; },
    tool: function () { return state.tool; },
    color: function () { return state.color; },
    people: function () { return state.roster.slice(); },
    itemKinds: function () {
      return state.items.map(function (it) { return it.kind; });
    },
    itemRects: function () {
      return state.items.map(function (it) {
        return { id: it.id, kind: it.kind, x: it.x, y: it.y, w: it.w, h: it.h };
      });
    },
    selected: function () { return state.selected; }
  };

  /* ---------- avvio ---------- */

  renderTools();
  renderLessons();
  renderLegend();
  recompose();
  resize();

  var params = new URLSearchParams(window.location.search);
  var fromUrl = (params.get('room') || '').trim().toUpperCase();
  if (fromUrl.length === 5) {
    roomCodeInput.value = fromUrl;
    joinRoom(fromUrl);
  }
})();
