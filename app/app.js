// Pouch for LG webOS TVs: the TV app. Talks to com.tk.pouch.service over Luna.
// Plain ES5 for webOS 1-2 (WebKit) and webOS 3+ (Chromium 38 and later): no let/const, arrows, classes,
// Promise, fetch, classList or dataset.
(function () {
  'use strict';
  var VERSION = '0.4.0';
  var SVC = 'luna://com.tk.pouch.service/';
  var K = { OK: 13, BACK: 461, ESC: 27, BKSP: 8, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    PGUP: 33, PGDN: 34, CHUP: 427, CHDN: 428, PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, FF: 417, RW: 412, STOP: 413, INFO: 457, ZERO: 48 };
  var ROW_H = 66, VISIBLE = 12, COLS = 5, GRID_ROWS = 3, TILE_W = 294, TILE_H = 270;
  var T = window.T, C = window.Core;

  // ---------- Luna ----------
  var hasLuna = typeof window.PalmServiceBridge !== 'undefined';
  var bridges = {}, seq = 0;
  function call(method, params, cb, keep) {
    var name = keep || ('c' + (++seq));
    if (!hasLuna) { setTimeout(function () { if (cb) cb({ returnValue: false, errorCode: 'NO_LUNA', errorText: 'Luna is not available' }); }, 0); return; }
    if (bridges[name]) { try { bridges[name].cancel(); } catch (e) {} }
    var b = new window.PalmServiceBridge();
    bridges[name] = b;
    b.onservicecallback = function (r) {
      var o; try { o = JSON.parse(r); } catch (e) { o = { returnValue: false, errorText: 'bad answer' }; }
      if (!keep) delete bridges[name];
      if (cb) { try { cb(o); } catch (e) { showError(e); } }
    };
    b.call(method.indexOf('luna://') === 0 ? method : SVC + method, JSON.stringify(params || {}));
  }

  // ---------- settings and saved lists ----------
  var store = {
    get: function (k, d) { try { var v = JSON.parse(localStorage.getItem('pouch.' + k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('pouch.' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var DEFAULTS = { view: 'list', sort: 'name', desc: false, foldersFirst: true, hidden: false, useTrash: true, counts: true, thumbs: true, extractToFolder: true,
    theme: 'dark', details: false, sounds: true, collage: true, resume: true };
  var cfg = {};
  function loadCfg() { var saved = store.get('cfg', {}); for (var k in DEFAULTS) if (DEFAULTS.hasOwnProperty(k)) cfg[k] = saved.hasOwnProperty(k) ? saved[k] : DEFAULTS[k]; }
  function saveCfg() { store.set('cfg', cfg); }
  loadCfg();

  var st = {
    info: null, places: [], place: null,
    loc: null,             // { path } or { path, arc: { file, inner, password, meta } }
    mode: 'dir',           // dir | results | trash
    results: null,         // { title, kind, items, busy, truncated, root }
    entries: [], list: [], fi: 0, top: 0, sel: {}, filter: '',
    clip: null, zone: 'list', sideIdx: 0, toolIdx: 0,
    tasks: [], share: { on: false }, memo: {}, counts: {}, loading: false, error: '',
    bookmarks: store.get('bookmarks', []), recent: store.get('recent', []),
    servers: [], resume: store.get('resume', {}), previews: {}
  };

  // ---------- DOM helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cnt(n) { return n === 1 ? T('item') : T('items', { n: n }); }
  function keys(o) { var a = []; for (var k in o) if (o.hasOwnProperty(k) && o[k]) a.push(k); return a; }
  function errText(r) {
    var code = r && (r.errorCode || r.errCode);
    if (code && T.has('e' + code)) return T('e' + code);
    return (r && (r.errorText || r.error)) || 'error';
  }
  function hasClass(node, cls) { return node && node.className && (' ' + node.className + ' ').indexOf(' ' + cls + ' ') >= 0; }
  function closest(node, cls) { while (node && node !== document.body) { if (hasClass(node, cls)) return node; node = node.parentNode; } return null; }

  var ICONS = {
    folder: '<svg viewBox="0 0 48 48"><path d="M4 12a4 4 0 0 1 4-4h11l5 5h16a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#f4b740"/><path d="M4 18h40v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#ffcd5a"/></svg>',
    archive: '<svg viewBox="0 0 48 48"><rect x="8" y="5" width="32" height="38" rx="4" fill="#a77bf3"/><path d="M22 5h4v4h-4zM26 9h4v4h-4zM22 13h4v4h-4zM26 17h4v4h-4z" fill="#e9dcff"/><rect x="21" y="23" width="10" height="9" rx="2" fill="#e9dcff"/><rect x="24" y="26" width="4" height="3" fill="#a77bf3"/></svg>',
    app: '<svg viewBox="0 0 48 48"><rect x="6" y="6" width="36" height="36" rx="9" fill="#3fb950"/><rect x="14" y="14" width="8" height="8" rx="2" fill="#fff"/><rect x="26" y="14" width="8" height="8" rx="2" fill="#fff"/><rect x="14" y="26" width="8" height="8" rx="2" fill="#fff"/><rect x="26" y="26" width="8" height="8" rx="2" fill="#d2f5d9"/></svg>',
    image: '<svg viewBox="0 0 48 48"><rect x="6" y="8" width="36" height="32" rx="4" fill="#38b2ac"/><circle cx="17" cy="18" r="4" fill="#e6fffa"/><path d="M10 36l10-11 7 7 5-5 6 9z" fill="#e6fffa"/></svg>',
    video: '<svg viewBox="0 0 48 48"><rect x="6" y="9" width="36" height="30" rx="4" fill="#e85d75"/><path d="M20 17l12 7-12 7z" fill="#fff"/></svg>',
    audio: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#f08c3a"/><path d="M21 14v14.5a5 5 0 1 0 3 4.5V19h7v-5z" fill="#fff"/></svg>',
    text: '<svg viewBox="0 0 48 48"><path d="M11 5h18l9 9v29H11z" fill="#5b8def"/><path d="M29 5v9h9" fill="#a9c4ff"/><path d="M16 22h16M16 28h16M16 34h10" stroke="#fff" stroke-width="3"/></svg>',
    file: '<svg viewBox="0 0 48 48"><path d="M11 5h18l9 9v29H11z" fill="#8a94a6"/><path d="M29 5v9h9" fill="#c6cdd8"/></svg>',
    usb: '<svg viewBox="0 0 48 48"><rect x="15" y="4" width="18" height="12" rx="2" fill="#c6cdd8"/><rect x="11" y="15" width="26" height="29" rx="5" fill="#5b8def"/><path d="M19 8h3v4h-3zM26 8h3v4h-3z" fill="#5b6b82"/></svg>',
    internal: '<svg viewBox="0 0 48 48"><rect x="5" y="10" width="38" height="24" rx="3" fill="#38b2ac"/><rect x="18" y="36" width="12" height="4" fill="#38b2ac"/></svg>',
    developer: '<svg viewBox="0 0 48 48"><rect x="5" y="9" width="38" height="30" rx="4" fill="#8a94a6"/><path d="M14 20l6 4-6 4M24 30h10" stroke="#fff" stroke-width="3" fill="none"/></svg>',
    root: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#e85d75"/><path d="M24 12v14M18 32h12" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>',
    bookmark: '<svg viewBox="0 0 48 48"><path d="M13 6h22v36l-11-8-11 8z" fill="#f5c518"/></svg>',
    recent: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#5b8def"/><path d="M24 14v11l7 5" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/></svg>',
    documents: '<svg viewBox="0 0 48 48"><path d="M11 5h18l9 9v29H11z" fill="#5b8def"/><path d="M29 5v9h9" fill="#a9c4ff"/><path d="M16 22h16M16 28h16M16 34h10" stroke="#fff" stroke-width="3"/></svg>',
    search: '<svg viewBox="0 0 48 48"><circle cx="21" cy="21" r="11" stroke="#a9c4ff" stroke-width="5" fill="none"/><path d="M29 29l10 10" stroke="#a9c4ff" stroke-width="5" stroke-linecap="round"/></svg>',
    largest: '<svg viewBox="0 0 48 48"><rect x="7" y="26" width="8" height="14" rx="2" fill="#a9c4ff"/><rect x="20" y="16" width="8" height="24" rx="2" fill="#5b8def"/><rect x="33" y="6" width="8" height="34" rx="2" fill="#e85d75"/></svg>',
    duplicates: '<svg viewBox="0 0 48 48"><path d="M8 10h18l6 6v22H8z" fill="#8a94a6"/><path d="M16 4h18l6 6v22H16z" fill="#c6cdd8"/></svg>',
    trash: '<svg viewBox="0 0 48 48"><path d="M12 14h24l-2 28H14z" fill="#8a94a6"/><rect x="9" y="9" width="30" height="5" rx="2" fill="#c6cdd8"/><rect x="19" y="5" width="10" height="5" rx="2" fill="#c6cdd8"/></svg>',
    share: '<svg viewBox="0 0 48 48"><path d="M6 20a26 26 0 0 1 36 0M12 27a17 17 0 0 1 24 0M18 34a8 8 0 0 1 12 0" stroke="#3fb950" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="24" cy="40" r="3" fill="#3fb950"/></svg>',
    tasks: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#3fb950"/><path d="M16 24l6 6 11-12" stroke="#fff" stroke-width="4" fill="none"/></svg>',
    settings: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="9" stroke="#c6cdd8" stroke-width="6" fill="none"/><path d="M24 4v8M24 36v8M4 24h8M36 24h8M10 10l6 6M32 32l6 6M10 38l6-6M32 16l6-6" stroke="#c6cdd8" stroke-width="5" stroke-linecap="round"/></svg>',
    help: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#5b8def"/><path d="M18 19a6 6 0 1 1 8 5.6c-1.4.6-2 1.6-2 3V30" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="24" cy="36" r="2.5" fill="#fff"/></svg>',
    server: '<svg viewBox="0 0 48 48"><rect x="7" y="7" width="34" height="14" rx="3" fill="#38b2ac"/><rect x="7" y="25" width="34" height="14" rx="3" fill="#2c8f8a"/><circle cx="34" cy="14" r="2.5" fill="#e6fffa"/><circle cx="34" cy="32" r="2.5" fill="#e6fffa"/><path d="M13 14h12M13 32h12" stroke="#e6fffa" stroke-width="3"/></svg>',
    netAdd: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#2c8f8a"/><path d="M24 15v18M15 24h18" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>',
    netFind: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="17" stroke="#38b2ac" stroke-width="3" fill="none"/><circle cx="24" cy="24" r="9" stroke="#38b2ac" stroke-width="3" fill="none"/><path d="M24 24L37 13" stroke="#e6fffa" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="30" r="3" fill="#e6fffa"/></svg>',
    continueW: '<svg viewBox="0 0 48 48"><rect x="6" y="9" width="36" height="30" rx="4" fill="#e85d75"/><path d="M20 17l12 7-12 7z" fill="#fff"/><rect x="6" y="35" width="22" height="4" fill="#f5c518"/></svg>'
  };
  ICONS.images = ICONS.image; ICONS.videos = ICONS.video; ICONS.music = ICONS.audio; ICONS.archives = ICONS.archive; ICONS.apps = ICONS.app;
  function iconFor(e, inArchive) {
    var k = C.kindOf(e.name, e.dir);
    if ((k === 'archive' || k === 'app') && inArchive) k = 'file';
    return ICONS[k] || ICONS.file;
  }

  // ---------- interface sounds ----------
  // Short tones made on the fly with Web Audio (no sound files); quiet, and never over a playing video or song.
  var audioCtx = null;
  var TONES = { move: [900, 0.025, 0.035], ok: [660, 0.05, 0.06, 990], back: [560, 0.05, 0.05, 400], error: [240, 0.12, 0.07, 180] };
  function beep(kind) {
    if (!cfg.sounds || (viewer && viewer.media) || editor) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      var spec = TONES[kind], t = audioCtx.currentTime;
      var o = audioCtx.createOscillator(), g = audioCtx.createGain ? audioCtx.createGain() : audioCtx.createGainNode();
      o.type = 'sine';
      o.frequency.setValueAtTime(spec[0], t);
      if (spec[3]) o.frequency.linearRampToValueAtTime(spec[3], t + spec[1]);
      g.gain.setValueAtTime(spec[2], t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + spec[1] + 0.04);
      o.connect(g); g.connect(audioCtx.destination);
      if (o.start) { o.start(t); o.stop(t + spec[1] + 0.06); } else { o.noteOn(t); o.noteOff(t + spec[1] + 0.06); }
    } catch (e) {}
  }

  // ---------- errors and toasts ----------
  var toastTimer = null;
  function toast(msg, bad) {
    var t = $('toast');
    t.textContent = msg; t.className = bad ? 'show bad' : 'show';
    if (bad) beep('error');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, bad ? 6500 : 3500);
  }
  function safe(fn) { try { fn(); } catch (e) { showError(e); } }
  function showError(e) {
    try { toast(T('appError', { e: (e && e.message) || String(e) }), true); } catch (x) {}
    try { if (window.console) console.error(e); } catch (x) {}
  }
  window.onerror = function (msg, src, line) { showError((msg || 'error') + (line ? ' (' + String(src || '').split('/').pop() + ':' + line + ')' : '')); };

  // ---------- side panel ----------
  function placeLabel(p) {
    if (p.kind === 'usb') return p.label && !/^USB \d+$/.test(p.label) ? p.label : T('usb') + (p.label ? ' ' + p.label.replace(/^USB /, '') : '');
    return T(p.kind);
  }
  function sideItems() {
    var out = [{ head: T('places') }];
    st.places.forEach(function (p) { out.push({ type: 'place', place: p }); });
    out.push({ head: T('bookmarks') });
    if (!st.bookmarks.length) out.push({ type: 'none' });
    st.bookmarks.forEach(function (b) { out.push({ type: 'bookmark', path: b }); });
    out.push({ head: T('network') });
    st.servers.forEach(function (sv) { out.push({ type: 'server', server: sv }); });
    out.push({ type: 'tool', key: 'netAdd' });
    out.push({ type: 'tool', key: 'netFind' });
    out.push({ head: T('library') });
    ['continueW', 'recent', 'images', 'videos', 'music', 'documents', 'archives', 'apps'].forEach(function (k) { out.push({ type: 'lib', key: k }); });
    out.push({ head: T('tools') });
    ['search', 'largest', 'duplicates', 'trash', 'share', 'tasks', 'settings', 'help'].forEach(function (k) { out.push({ type: 'tool', key: k }); });
    return out;
  }
  function sideFocusable(items, i) { return items[i] && !items[i].head && items[i].type !== 'none'; }
  function sideActive(it) {
    if (it.type === 'server') return st.mode === 'dir' && st.loc && st.loc.net && st.loc.net.id === it.server.id;
    if (st.loc && st.loc.net && (it.type === 'place' || it.type === 'bookmark')) return false;
    if (it.type === 'place') return st.mode === 'dir' && st.loc && !st.loc.arc && st.place && st.place.path === it.place.path && st.loc.path === it.place.path;
    if (it.type === 'bookmark') return st.mode === 'dir' && st.loc && !st.loc.arc && st.loc.path === it.path;
    if (it.type === 'lib' || it.type === 'tool') return st.mode !== 'dir' && st.results && st.results.kind === it.key || (it.key === 'trash' && st.mode === 'trash');
    return false;
  }
  function renderSide() {
    var items = sideItems(), html = '', focusTop = 0, y = 0;
    items.forEach(function (it, i) {
      if (it.head) { html += '<div class="shead">' + esc(it.head) + '</div>'; y += 42; return; }
      var cls = 'sitem', label, sub = '', icon;
      if (it.type === 'none') { html += '<div class="sitem muted one"><span class="stext"><b>' + esc(T('noBookmarks')) + '</b></span></div>'; y += 66; return; }
      if (it.type === 'place') {
        var p = it.place;
        label = placeLabel(p); icon = ICONS[p.kind] || ICONS.usb;
        sub = p.total ? T('free', { f: C.size(p.free), t: C.size(p.total) }) : p.path;
      } else if (it.type === 'bookmark') { label = C.base(it.path) || it.path; sub = C.parent(it.path); icon = ICONS.bookmark; }
      else if (it.type === 'server') {
        var sv = it.server;
        label = sv.name; icon = ICONS.server;
        sub = (sv.type === 'sftp' ? 'SFTP · ' + sv.user + '@' : 'SMB · ') + sv.host;
      }
      else if (it.type === 'tool' && it.key === 'tasks') {
        var running = st.tasks.filter(function (x) { return x.state === 'running' || x.state === 'queued'; }).length;
        label = T('tasks') + (running ? ' (' + running + ')' : ''); icon = ICONS.tasks;
      } else if (it.type === 'tool' && it.key === 'share') { label = T('share'); sub = st.share.on ? 'On · PIN ' + st.share.pin : ''; icon = ICONS.share; }
      else { label = T(it.key); icon = ICONS[it.key] || ICONS.file; }
      if (!sub) cls += ' one';
      if (sideActive(it)) cls += ' active';
      if (st.zone === 'side' && st.sideIdx === i) { cls += ' focus'; focusTop = y; }
      html += '<div class="' + cls + '" data-i="' + i + '"><span class="ico">' + icon + '</span><span class="stext"><b>' + esc(label) + '</b>' +
        (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></div>';
      y += 66;
    });
    var box = $('sidein');
    box.innerHTML = html;
    // Keep the focused item on screen.
    var off = st.zone === 'side' ? Math.max(0, Math.min(focusTop - 360, y - 900)) : 0;
    box.style.top = -off + 'px';
  }
  function sideOk(i) {
    var it = sideItems()[i];
    if (!it || it.head || it.type === 'none') return;
    if (it.type === 'place') { st.place = it.place; go({ path: it.place.path }); focusZone('list'); }
    else if (it.type === 'bookmark') { go({ path: it.path }); focusZone('list'); }
    else if (it.type === 'server') { go({ path: '/', net: { id: it.server.id, path: it.server.type === 'sftp' ? it.server.home || '' : '' } }); focusZone('list'); }
    else if (it.type === 'lib') { if (it.key === 'recent') showRecent(); else if (it.key === 'continueW') showContinue(); else runCategory(it.key); }
    else if (it.key === 'netAdd') serverDialog(null);
    else if (it.key === 'netFind') findServers();
    else if (it.key === 'search') askSearch();
    else if (it.key === 'largest') startScan('largest');
    else if (it.key === 'duplicates') startScan('duplicates');
    else if (it.key === 'trash') showTrash();
    else if (it.key === 'share') openShare();
    else if (it.key === 'tasks') openTasks();
    else if (it.key === 'settings') openSettings();
    else if (it.key === 'help') openHelp();
  }
  function loadPlaces(cb) {
    call('places', {}, function (r) {
      if (r.returnValue) {
        var old = st.places.map(function (p) { return p.path + p.free; }).join('|');
        st.places = r.places || [];
        if (st.place) for (var i = 0; i < st.places.length; i++) if (st.places[i].path === st.place.path) st.place = st.places[i];
        if (old !== st.places.map(function (p) { return p.path + p.free; }).join('|')) safe(renderSide);
      }
      if (cb) cb(r);
    });
  }
  function placeFor(p) {
    var best = null;
    st.places.forEach(function (pl) {
      if (p === pl.path || p.indexOf(pl.path === '/' ? '/' : pl.path + '/') === 0) { if (!best || pl.path.length > best.path.length) best = pl; }
    });
    return best;
  }
  function currentRoot() {
    if (st.place && st.place.kind !== 'root') return st.place;
    for (var i = 0; i < st.places.length; i++) if (st.places[i].kind === 'usb') return st.places[i];
    return st.place || st.places[0] || { path: '/', kind: 'root' };
  }

  // ---------- listing ----------
  function memoKey() { return st.loc ? C.locKey(st.loc) : ''; }
  function rememberFocus() {
    if (!st.loc || st.mode !== 'dir') return;
    var cur = st.list[st.fi];
    st.memo[memoKey()] = { name: cur ? cur.name : '', top: st.top };
  }

  // Opens a location. loc: { path } or { path, arc: { file, inner, password } }. focusName puts the cursor on an entry.
  function go(loc, focusName) {
    rememberFocus();
    var seqNo = ++go.seq;
    st.mode = 'dir'; st.results = null; st.filter = '';
    st.loc = loc; st.sel = {}; st.loading = true; st.error = '';
    if (!loc.arc && !loc.net) st.place = placeFor(loc.path) || st.place;
    var params = loc.net ? { net: loc.net } : loc.arc ? { path: loc.arc.file, archive: true, inner: loc.arc.inner || '', password: loc.arc.password || '' } : { path: loc.path };
    var timer = setTimeout(function () { if (seqNo === go.seq && st.loading) safe(renderList); }, 300);
    // No answer at all (service stopped or stuck): say so instead of showing "Loading" for ever.
    var noAnswer = setTimeout(function () {
      if (seqNo !== go.seq || !st.loading) return;
      st.loading = false; st.error = T('noAnswer'); safe(renderAll);
    }, loc.arc ? 120000 : loc.net ? 45000 : 20000);
    call('list', params, function (r) {
      clearTimeout(timer); clearTimeout(noAnswer);
      if (seqNo !== go.seq) return;
      st.loading = false;
      if (!r.returnValue) {
        if (loc.arc && r.errorCode === 'BAD_PASSWORD') {
          return askPassword(C.base(loc.arc.file), !!loc.arc.password, function (pw) {
            if (pw === null) return up();
            loc.arc.password = pw; go(loc, focusName);
          });
        }
        st.entries = []; st.list = [];
        st.error = loc.net ? errText(r) : r.errorCode === 'ENOENT' && !loc.arc ? T('notFound') : loc.arc ? T('eNOT_ARCHIVE') + ' (' + errText(r) + ')' : T('noAccess', { e: errText(r) });
        safe(renderAll);
        return;
      }
      if (loc.arc) loc.arc.meta = r.archive || null;
      if (loc.net && r.path !== undefined && r.path !== loc.net.path) { loc.net.path = r.path; }
      st.entries = r.entries || [];
      arrange();
      var memo = st.memo[memoKey()], want = focusName || (memo && memo.name);
      st.fi = 0; st.top = memo ? memo.top : 0;
      if (want) for (var i = 0; i < st.list.length; i++) if (st.list[i].name === want) { st.fi = i; break; }
      fixScroll();
      safe(renderAll);
      if (loc.arc && r.archive && r.archive.unsafe) toast(T('unsafe', { n: r.archive.unsafe }), true);
    });
    safe(renderAll);
  }
  go.seq = 0;

  function arrange() {
    st.list = C.filterBy(C.arrange(st.entries, cfg), st.filter);
    if (st.fi >= st.list.length) st.fi = Math.max(0, st.list.length - 1);
  }
  function reload(keepName) {
    if (!st.loc || st.mode !== 'dir') return;
    var cur = st.list[st.fi];
    go(st.loc, keepName || (cur && cur.name));
  }

  function up() {
    if (st.mode !== 'dir') { backToFolder(); return true; }
    if (!st.loc) return false;
    if (st.loc.net) {
      var np = st.loc.net.path || '';
      if (!np || np === '/') return false;
      go({ path: '/', net: { id: st.loc.net.id, path: C.netParent(np) } }, C.base(np));
      return true;
    }
    if (st.loc.arc) {
      var a = st.loc.arc;
      if (a.inner) go({ path: a.file, arc: { file: a.file, inner: C.parent(a.inner), password: a.password } }, C.base(a.inner));
      else go({ path: C.parent(a.file) }, C.base(a.file));
      return true;
    }
    var root = st.place ? st.place.path : '/';
    if (st.loc.path === root || st.loc.path === '/') return false;
    go({ path: C.parent(st.loc.path) }, C.base(st.loc.path));
    return true;
  }
  function backToFolder() {
    st.mode = 'dir'; st.results = null; st.sel = {};
    if (st.loc) go(st.loc); else { var p = currentRoot(); go({ path: p.path }); }
  }

  // Current items, whatever is shown.
  function items() {
    if (st.mode === 'dir') return st.list;
    return st.results ? st.results.items : [];
  }
  function isGrid() { return cfg.view === 'grid' && st.mode === 'dir'; }
  function perPage() { return isGrid() ? COLS * GRID_ROWS : VISIBLE; }
  function fixScroll() {
    var n = items().length;
    if (isGrid()) {
      var row = Math.floor(st.fi / COLS), topRow = Math.floor(st.top / COLS);
      if (row < topRow) topRow = row;
      if (row >= topRow + GRID_ROWS) topRow = row - GRID_ROWS + 1;
      topRow = Math.max(0, Math.min(topRow, Math.max(0, Math.ceil(n / COLS) - GRID_ROWS)));
      st.top = topRow * COLS;
      return;
    }
    if (st.fi < st.top) st.top = st.fi;
    if (st.fi >= st.top + VISIBLE) st.top = st.fi - VISIBLE + 1;
    st.top = Math.max(0, Math.min(st.top, Math.max(0, n - VISIBLE)));
  }
  function selKey(e) { return st.mode === 'dir' ? e.name : (e.id || (e.parent + '/' + e.name)); }
  function selCount() { return keys(st.sel).length; }
  function currentItems() {
    var src = items(), names = keys(st.sel);
    if (names.length) return src.filter(function (e) { return st.sel[selKey(e)]; });
    var f = src[st.fi];
    return f ? [f] : [];
  }
  // Full path of an entry (in an archive: its path inside the archive).
  function absOf(e) {
    if (st.mode === 'trash') return e.orig;
    if (st.mode !== 'dir') return e.net ? C.netJoin(e.parent, e.name) : C.join(e.parent, e.name);
    if (st.loc.net) return C.netJoin(st.loc.net.path, e.name);
    if (st.loc.arc) return C.join(st.loc.arc.inner || '', e.name);
    return C.join(st.loc.path, e.name);
  }
  function inArchive() { return st.mode === 'dir' && st.loc && st.loc.arc; }
  function realFolder() { return st.mode === 'dir' && st.loc && !st.loc.arc && !st.loc.net && !st.error ? st.loc.path : null; }
  function netFolder() { return st.mode === 'dir' && st.loc && st.loc.net && !st.error ? st.loc.net : null; }
  function serverById(id) { for (var i = 0; i < st.servers.length; i++) if (st.servers[i].id === id) return st.servers[i]; return null; }
  // A network folder where files can go: inside a shared folder (SMB) or anywhere (SFTP).
  function netWritable(nf) { var sv = nf && serverById(nf.id); return !!(sv && (sv.type === 'sftp' || nf.path)); }

  // ---------- render ----------
  function renderAll() { renderSide(); renderTop(); renderList(); renderBar(); }

  function renderTop() {
    var crumb = '';
    if (st.mode !== 'dir' && st.results) crumb = '<span class="seg last">' + esc(st.results.title) + '</span>' + (st.results.root ? '<span class="sep">›</span><span class="seg dim">' + esc(st.results.root) + '</span>' : '');
    else if (st.loc) {
      var sv = st.loc.net ? serverById(st.loc.net.id) : null;
      var parts = st.loc.net ? C.netCrumbs(sv || { name: T('server'), type: 'smb' }, st.loc.net.path) : C.crumbs(st.loc, st.place ? st.place.path : '/', st.place ? placeLabel(st.place) : '/');
      if (parts.length > 5) parts = [parts[0], { label: '…' }].concat(parts.slice(-3));
      crumb = parts.map(function (p, i) { return '<span class="seg' + (i === parts.length - 1 ? ' last' : '') + '">' + esc(p.label) + '</span>'; }).join('<span class="sep">›</span>');
    }
    $('crumb').innerHTML = crumb;
    var tools = toolList();
    $('tools').innerHTML = tools.map(function (t, i) {
      return '<span class="tool' + (st.zone === 'tool' && st.toolIdx === i ? ' focus' : '') + '" data-tool="' + t[0] + '">' + (t[2] ? '<i class="dot ' + t[2] + '"></i>' : '') + esc(t[1]) + '</span>';
    }).join('');
    $('badges').innerHTML = st.info && st.info.root ? '<span class="badge">' + esc(T('rootOn')) + '</span>' : '';
    $('cols').innerHTML = isGrid() ? '' : '<span class="c1">' + esc(T('size')) + '</span><span class="c2">' + esc(st.mode === 'trash' ? T('trash') : T('modified')) + '</span>';
  }
  function toolList() {
    return [['up', T('up'), 'red'], ['select', T('select'), 'yellow'], ['menu', T('menu'), 'blue'], ['tasks', T('tasks'), 'green'], ['view', cfg.view === 'grid' ? T('list') : T('grid'), '']];
  }

  function headerInfo(src) {
    if (st.mode !== 'dir') {
      if (!st.results) return '';
      if (st.results.busy) return st.results.busyText || T('searching');
      return (src.length === 1 ? T('result1') : T('results', { n: src.length })) + (st.results.truncated ? ' · ' + T('truncated') : '') + (st.results.note ? ' · ' + st.results.note : '');
    }
    if (st.loading) return st.loc && st.loc.arc ? T('opening') : T('loading');
    if (st.error || !st.loc) return '';
    var info = cnt(src.length);
    if (st.loc.arc && st.loc.arc.meta) info += ' · ' + T('archiveInfo', { n: st.loc.arc.meta.count }) + (st.loc.arc.meta.encrypted ? ' · ' + T('encInfo') : '') + ' · ' + C.size(st.loc.arc.meta.size);
    return info;
  }

  function renderList() {
    var rows = $('rows'), src = items(), inArc = !!inArchive();
    var info = esc(headerInfo(src)), nsel = selCount();
    if (st.filter) info += ' · <span class="flt">' + esc(T('filtered', { q: st.filter })) + '</span>';
    if (nsel) info += ' · ' + esc(T('selected', { n: nsel }));
    $('listinfo').innerHTML = info;
    $('scroll').style.display = 'none';
    if (st.mode === 'dir' && st.loading && !src.length) { rows.innerHTML = '<div class="msg">' + esc(headerInfo(src)) + '</div>'; return; }
    if (st.error) { rows.innerHTML = '<div class="msg bad">' + esc(st.error) + '</div>'; return; }
    if (st.mode === 'dir' && !st.loc) { rows.innerHTML = '<div class="msg">' + esc(T('loading')) + '</div>'; return; }
    if (!src.length) {
      var msg = st.mode !== 'dir' ? (st.results && st.results.busy ? (st.results.busyText || T('searching')) : st.results && st.results.empty || T('noResults')) : st.filter ? T('emptyFilter', { q: st.filter }) : T('empty');
      rows.innerHTML = '<div class="msg">' + esc(msg) + '</div>'; return;
    }
    var html = '', end = Math.min(src.length, st.top + perPage()), wantCounts = [], wantPeek = [];
    for (var i = st.top; i < end; i++) {
      var e = src[i], focus = st.zone === 'list' && i === st.fi, sel = st.sel[selKey(e)];
      var full = st.mode === 'dir' && !inArc && !st.loc.net ? C.join(st.loc.path, e.name) : null;
      var count = e.dir && full ? st.counts[full] : undefined;
      if (e.dir && full && cfg.counts && count === undefined) wantCounts.push(full);
      if (isGrid()) {
        var k = i - st.top, x = (k % COLS) * TILE_W, y = Math.floor(k / COLS) * TILE_H;
        var thumb = iconFor(e, inArc), kind = C.kindOf(e.name, e.dir);
        var thumbHtml = '<div class="ico">' + thumb + '</div>';
        if ((kind === 'image' || kind === 'video') && full && cfg.thumbs && st.info) thumbHtml = '<img src="' + esc(st.info.http.thumb + '&p=' + encodeURIComponent(full)) + '" data-size="' + (kind === 'image' ? e.size || 0 : 0) + '" data-full="' + esc(full) + '" data-kind="' + kind + '" onerror="window.__pouchThumbFail(this)">';
        else if (e.dir && full && cfg.collage && st.info) {
          var pv = st.previews[full];
          if (pv === undefined) wantPeek.push(full);
          else if (pv && pv.length) thumbHtml = collageHtml(pv);
        }
        html += '<div class="tile' + (focus ? ' focus' : '') + (sel ? ' sel' : '') + '" data-i="' + i + '" style="left:' + x + 'px;top:' + y + 'px">' +
          '<div class="thumb">' + thumbHtml + '</div>' + (sel ? '<span class="tchk">✓</span>' : '') +
          '<div class="tn">' + esc(e.name) + (e.dir && count !== undefined ? ' <small>(' + count + ')</small>' : '') + '</div></div>';
        continue;
      }
      var sub = '';
      if (st.mode === 'trash') sub = '<small>' + esc(T('deletedFrom', { p: C.parent(e.orig), d: C.ago(e.deleted) })) + '</small>';
      else if (st.mode !== 'dir' && e.resumeAt !== undefined) sub = '<small>' + esc(clock(e.resumeAt) + ' / ' + clock(e.dur) + ' · ' + C.ago(e.when)) + '</small>';
      else if (st.mode !== 'dir' && e.group) sub = '<small>' + esc(T('dupGroup', { i: e.gi, n: e.gn, g: e.group })) + ' · ' + esc(T('inFolder', { p: e.parent })) + '</small>';
      else if (st.mode !== 'dir') sub = '<small>' + esc(e.when ? C.ago(e.when) + ' · ' : '') + esc(T('inFolder', { p: e.parent })) + '</small>';
      var sizeTxt = e.dir ? (count !== undefined ? cnt(count) : '') : C.size(e.size);
      var dateTxt = st.mode === 'trash' ? C.date(e.deleted) : C.date(e.mtime);
      html += '<div class="row' + (focus ? ' focus' : '') + (sel ? ' sel' : '') + (e.broken ? ' broken' : '') + (e.gi === 1 && i > 0 ? ' group' : '') + '" data-i="' + i + '">' +
        '<span class="chk">' + (sel ? '✓' : '') + '</span><span class="ico">' + iconFor(e, inArc) + '</span>' +
        '<span class="nm">' + esc(e.name) + (e.link ? ' <em>↪</em>' : '') + (e.enc ? ' <em>(locked)</em>' : '') + sub + '</span>' +
        '<span class="sz">' + esc(sizeTxt) + '</span><span class="dt">' + esc(dateTxt) + '</span></div>';
    }
    rows.innerHTML = html;
    var n = src.length, page = perPage(), bar = $('scroll');
    if (n > page) {
      var h = Math.max(40, Math.round(810 * page / n));
      bar.style.display = 'block'; bar.style.height = h + 'px';
      bar.style.top = (66 + Math.round((810 - h) * st.top / Math.max(1, n - page))) + 'px';
    }
    if (wantCounts.length) fetchCounts(wantCounts);
    if (wantPeek.length) fetchPreviews(wantPeek);
    renderDetails();
  }

  // Grid view: a 2 x 2 collage of pictures from inside a folder.
  function collageHtml(pics) {
    var cells = '';
    for (var i = 0; i < 4; i++) {
      var x = (i % 2) * 121, y = Math.floor(i / 2) * 80;
      cells += pics[i] ? '<img class="cell" style="left:' + x + 'px;top:' + y + 'px" src="' + esc(st.info.http.thumb + '&p=' + encodeURIComponent(pics[i])) + '" onerror="window.__pouchCellFail(this)">'
        : '<span class="cell empty" style="left:' + x + 'px;top:' + y + 'px"></span>';
    }
    return '<div class="collage">' + cells + '<span class="cbadge">' + ICONS.folder + '</span></div>';
  }
  var peekTimer = null;
  function fetchPreviews(paths) {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(function () {
      paths.forEach(function (p) { if (st.previews[p] === undefined) st.previews[p] = null; });
      call('peek', { paths: paths }, function (r) {
        if (!r.returnValue) return;
        for (var p in r.previews) if (r.previews.hasOwnProperty(p)) st.previews[p] = r.previews[p];
        safe(renderList);
      });
    }, 150);
  }

  // Details panel: what the focused item is, next to the list.
  var detailsFor = null;
  function renderDetails() {
    var box = $('details'), on = cfg.details && !isGrid();
    document.body.className = document.body.className.replace(/ ?(details|light)/g, '') + (on ? ' details' : '') + (cfg.theme === 'light' ? ' light' : '');
    if (!on) { box.innerHTML = ''; detailsFor = null; return; }
    var e = items()[st.fi];
    if (!e || st.error || (st.mode === 'dir' && st.loading)) { box.innerHTML = ''; detailsFor = null; return; }
    var inArc = !!inArchive(), full = st.mode === 'dir' && !inArc && st.loc && !st.loc.net ? C.join(st.loc.path, e.name) : null;
    var key = (full || absOf(e)) + '|' + e.size + '|' + e.mtime;
    if (detailsFor === key) return;
    detailsFor = key;
    var kind = C.kindOf(e.name, e.dir), pic = '<div class="dico">' + iconFor(e, inArc) + '</div>';
    if (kind === 'image' && full && st.info) pic = '<img class="dpic" src="' + esc(st.info.http.thumb + '&p=' + encodeURIComponent(full)) + '" onerror="this.style.display=\'none\'">' + pic;
    var rows = [[T('pType'), kindLabel(e, e)]];
    if (!e.dir) rows.push([T('pSize'), C.size(e.size || 0)]);
    if (e.dir && full && st.counts[full] !== undefined && st.counts[full] !== null) rows.push([T('pFiles'), cnt(st.counts[full])]);
    if (e.mtime) rows.push([T('pModified'), C.date(e.mtime)]);
    if (e.mtime) rows.push(['', C.ago(e.mtime)]);
    var where = st.mode !== 'dir' ? e.parent : st.loc.net ? ((serverById(st.loc.net.id) || {}).name || '') + ' › ' + (st.loc.net.path || '/') : inArc ? C.base(st.loc.arc.file) + (st.loc.arc.inner ? ' › ' + st.loc.arc.inner : '') : st.loc.path;
    rows.push([T('pPath'), where]);
    var eref = st.mode !== 'dir' ? (e.ref || (e.net ? { net: { id: e.net, path: C.netJoin(e.parent, e.name) } } : { path: C.join(e.parent || '/', e.name) })) : refFor(e);
    var resume = st.resume[refKey(eref)];
    if (resume) rows.push([T('continueW'), clock(resume.t) + ' / ' + clock(resume.d)]);
    box.innerHTML = '<div class="dtop">' + pic + '</div><div class="dname">' + esc(e.name) + '</div><table class="dprops">' +
      rows.map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</table>';
  }

  // Folder item counts for the visible rows (asked once per folder).
  var countTimer = null;
  function fetchCounts(paths) {
    clearTimeout(countTimer);
    countTimer = setTimeout(function () {
      paths.forEach(function (p) { if (st.counts[p] === undefined) st.counts[p] = null; });
      call('counts', { paths: paths }, function (r) {
        if (!r.returnValue) return;
        for (var p in r.counts) if (r.counts.hasOwnProperty(p)) st.counts[p] = r.counts[p];
        safe(renderList);
      });
    }, 120);
  }
  // A JPEG without a stored thumbnail: show a small picture whole, otherwise the picture icon.
  // A collage whose pictures all fail (a TV without the video thumbnailer, say) shows the plain folder icon.
  window.__pouchCellFail = function (img) {
    img.style.visibility = 'hidden'; img.setAttribute('data-failed', '1');
    var box = img.parentNode, imgs = box ? box.querySelectorAll('img') : [], failed = 0;
    for (var i = 0; i < imgs.length; i++) if (imgs[i].getAttribute('data-failed')) failed++;
    if (box && box.parentNode && failed === imgs.length) box.parentNode.innerHTML = '<div class="ico">' + ICONS.folder + '</div>';
  };
  window.__pouchThumbFail = function (img) {
    var size = +img.getAttribute('data-size'), full = img.getAttribute('data-full');
    if (size && size < 700 * 1024 && img.src.indexOf('/t?') > 0) { img.src = st.info.http.file + '&p=' + encodeURIComponent(full); return; }
    img.parentNode.innerHTML = '<div class="ico">' + (img.getAttribute('data-kind') === 'video' ? ICONS.video || ICONS.image : ICONS.image) + '</div>';
  };

  function renderBar() {
    var txt = '';
    if (st.clip) txt = T(st.clip.mode === 'copy' ? 'clipCopy' : st.clip.mode === 'cut' ? 'clipCut' : 'clipExtract', { n: cnt(st.clip.count) });
    else if (st.info && !(st.info.sevenZip && st.info.sevenZip.ok)) txt = T('noSeven');
    else if (st.info && !st.info.root) txt = T('limited');
    else txt = T('help1');
    var running = st.tasks.filter(function (x) { return x.state === 'running'; })[0];
    var task = running ? '<span class="tbar">' + esc(taskTitle(running)) + ' · ' + running.pct + '%<i style="width:' + running.pct + '%"></i></span>' : '';
    $('bar').innerHTML = '<span class="hint' + (st.clip ? ' clip' : '') + '">' + esc(txt) + '</span>' + task +
      '<span class="keys"><i class="dot red"></i>' + esc(T('up')) + '<i class="dot green"></i>' + esc(T('tasks')) +
      '<i class="dot yellow"></i>' + esc(T('select')) + '<i class="dot blue"></i>' + esc(T('menu')) + '</span>';
  }

  function focusZone(z) { st.zone = z; safe(renderAll); }

  // ---------- opening ----------
  function openFocused() {
    var e = items()[st.fi];
    if (!e) return;
    if (st.mode === 'trash') return actionMenu();
    if (st.mode !== 'dir') {
      if (e.ref) return openFile(e, e.ref);
      if (e.net) {
        if (e.dir) return go({ path: '/', net: { id: e.net, path: C.netJoin(e.parent, e.name) } });
        return openFile(e, { net: { id: e.net, path: C.netJoin(e.parent, e.name) } });
      }
      if (e.dir) return go({ path: C.join(e.parent, e.name) });
      return openFile(e, { path: C.join(e.parent, e.name) });
    }
    if (st.loc.net) {
      var np = C.netJoin(st.loc.net.path, e.name);
      if (e.dir) return go({ path: '/', net: { id: st.loc.net.id, path: np } });
      return openFile(e, { net: { id: st.loc.net.id, path: np } });
    }
    if (st.loc.arc) {
      var inner = C.join(st.loc.arc.inner || '', e.name);
      if (e.dir) return go({ path: st.loc.arc.file, arc: { file: st.loc.arc.file, inner: inner, password: st.loc.arc.password } });
      return openFile(e, { archive: st.loc.arc.file, inner: inner, password: st.loc.arc.password });
    }
    var full = C.join(st.loc.path, e.name);
    if (e.dir) return go({ path: full });
    if (C.kindOf(e.name) === 'archive') return openArchive(full);
    openFile(e, { path: full });
  }
  function openArchive(full) {
    if (st.info && !(st.info.sevenZip && st.info.sevenZip.ok)) return toast(T('noSeven'), true);
    go({ path: full, arc: { file: full, inner: '', password: '' } });
  }
  function openFile(e, ref) {
    var kind = C.kindOf(e.name);
    if (ref.net && (kind === 'archive' || kind === 'app')) return toast(T('netNoArchive'));
    if (ref.path || ref.net) addRecent(ref);
    if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text') return openViewer(e, ref, kind);
    if (kind === 'app' && ref.path) return confirmInstall(ref.path);
    actionMenu();
  }

  // ---------- recent files ----------
  function addRecent(ref) {
    var p = ref.net ? ref.net.path : ref.path, id = ref.net ? ref.net.id : '';
    st.recent = st.recent.filter(function (r) { return !(r.path === p && (r.net || '') === id); });
    st.recent.unshift(id ? { path: p, net: id, when: Date.now() } : { path: p, when: Date.now() });
    if (st.recent.length > 30) st.recent.length = 30;
    store.set('recent', st.recent);
  }
  function showRecent() {
    rememberFocus();
    st.mode = 'results'; st.sel = {}; st.fi = 0; st.top = 0; st.zone = 'list';
    st.results = { title: T('recent'), kind: 'recent', items: st.recent.filter(function (r) { return !r.net || serverById(r.net); }).map(function (r) {
      return r.net ? { name: C.base(r.path), parent: C.netParent(r.path), net: r.net, dir: false, size: 0, when: r.when }
        : { name: C.base(r.path), parent: C.parent(r.path), dir: false, size: 0, when: r.when };
    }) };
    safe(renderAll);
  }

  // ---------- dialogs ----------
  // A dialog is a list of controls moved through with Up/Down. Each control: { label, ok, input, choices, cls, disabled, stay }.
  var modal = null;
  function showModal(m) {
    closeModal(true);
    modal = m; m.idx = m.idx || 0;
    var box = $('modal');
    box.className = 'show' + (m.wide ? ' wide' : '');
    var html = '<div class="mbox"><div class="mtitle">' + esc(m.title || '') + '</div>' + (m.text ? '<div class="mtext">' + m.text + '</div>' : '') + '<div class="mitems" id="mitems">';
    m.items.forEach(function (it, i) {
      var cls = 'mi' + (it.cls ? ' ' + it.cls : '') + (it.disabled ? ' off' : '');
      if (it.input) html += '<label class="mi field" data-i="' + i + '"><span>' + esc(it.label) + '</span><input id="mi' + i + '" type="' + (it.password ? 'password' : 'text') + '" value="' + esc(it.value || '') + '" autocomplete="off" spellcheck="false"></label>';
      else if (it.choices) html += '<div class="mi choice" data-i="' + i + '"><span>' + esc(it.label) + '</span><b id="mi' + i + '">' + esc(it.choices[it.value][1]) + '</b><i>‹ ›</i></div>';
      else html += '<div class="' + cls + '" data-i="' + i + '">' + esc(it.label) + (it.hint ? '<small>' + esc(it.hint) + '</small>' : '') + '</div>';
    });
    html += '</div>' + (m.note ? '<div class="mnote">' + esc(m.note) + '</div>' : '') + '</div>';
    box.innerHTML = html;
    var nodes = box.querySelectorAll('.mi');
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        node.onclick = function () { if (!modal) return; modal.idx = +node.getAttribute('data-i'); modalFocus(); if (!modal.items[modal.idx].input) modalOk(); };
        node.onmouseover = function () { if (modal) { modal.idx = +node.getAttribute('data-i'); modalFocus(true); } };
      })(nodes[i]);
    }
    while (m.items[m.idx] && m.items[m.idx].disabled && m.idx < m.items.length - 1) m.idx++;
    modalFocus();
  }
  function modalFocus(noInput) {
    if (!modal) return;
    var nodes = $('modal').querySelectorAll('.mi');
    for (var i = 0; i < nodes.length; i++) nodes[i].className = nodes[i].className.replace(/ ?focus/g, '') + (i === modal.idx ? ' focus' : '');
    var it = modal.items[modal.idx], inp = it && it.input ? $('mi' + modal.idx) : null;
    if (inp && !noInput) { try { inp.focus(); } catch (e) {} }
    else if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    // Scroll the list so the focused control shows.
    var box = $('mitems'), f = nodes[modal.idx];
    if (box && f) {
      var top = f.offsetTop, h = box.clientHeight;
      if (top + f.offsetHeight > box.scrollTop + h) box.scrollTop = top + f.offsetHeight - h + 8;
      if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 8);
    }
  }
  function modalValues() {
    var v = {};
    modal.items.forEach(function (it, i) { if (it.key) v[it.key] = it.input ? $('mi' + i).value : it.choices ? it.choices[it.value][0] : it.value; });
    return v;
  }
  function modalOk() {
    var it = modal.items[modal.idx];
    if (!it || it.disabled) return;
    if (it.input) { modalMove(1); return; }
    if (it.choices) { modalSide(1); return; }
    var m = modal, vals = modalValues();
    if (!it.stay) closeModal();
    if (it.ok) it.ok(vals, m);
  }
  function modalMove(d) {
    var n = modal.items.length, i = modal.idx;
    for (var k = 0; k < n; k++) { i = (i + d + n) % n; if (!modal.items[i].disabled) break; }
    modal.idx = i; modalFocus();
  }
  function modalSide(d) {
    var it = modal.items[modal.idx];
    if (it && it.choices) {
      it.value = (it.value + d + it.choices.length) % it.choices.length;
      $('mi' + modal.idx).textContent = it.choices[it.value][1];
      if (it.change) it.change(it.choices[it.value][0]);
      return true;
    }
    return false;
  }
  function closeModal(silent) {
    if (!modal) return;
    var m = modal; modal = null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    $('modal').className = ''; $('modal').innerHTML = '';
    if (!silent && m.onClose) m.onClose();
    if (!silent) safe(renderAll);
  }

  function confirmBox(title, text, okLabel, cb, danger) {
    showModal({ title: title, text: esc(text), items: [
      { label: T('cancel'), ok: function () { cb(false); } },
      { label: okLabel || T('ok'), cls: danger ? 'danger' : 'primary', ok: function () { cb(true); } }
    ], onBack: function () { cb(false); } });
  }
  function promptBox(title, label, value, cb, opts) {
    opts = opts || {};
    showModal({ title: title, text: opts.text ? esc(opts.text) : '', items: [
      { input: true, label: label, value: value, key: 'v', password: !!opts.password },
      { label: opts.okLabel || T('ok'), cls: 'primary', ok: function (v) { cb(v.v); } },
      { label: T('cancel'), ok: function () { cb(null); } }
    ], onBack: function () { cb(null); } });
    var inp = $('mi0');
    if (inp && opts.selectStem && inp.setSelectionRange) { try { inp.setSelectionRange(0, C.stem(value).length); } catch (e) {} }
  }
  function askPassword(name, wrong, cb) {
    promptBox(T('pwTitle'), T('password'), '', function (v) { cb(v === null ? null : v); }, { password: true, text: (wrong ? T('pwWrong') + ' ' : '') + T('pwText', { n: name }) });
  }
  // Same names in the destination: keep both, replace or skip. cb(policy) or cb(null) when cancelled.
  // dest: a TV folder path, or { net: { id, path } } for a network folder.
  function askConflict(dest, names, cb) {
    if (!names.length) return cb('rename');
    call('conflicts', typeof dest === 'string' ? { dest: dest, names: names } : { net: dest.net, names: names }, function (r) {
      var existing = r.returnValue ? r.existing : [];
      if (!existing.length) return cb('rename');
      showModal({ title: existing.length === 1 ? T('conflictTitle1', { n: existing[0] }) : T('conflictTitle', { n: cnt(existing.length) }), text: esc(T('conflictText')), items: [
        { label: T('keepBoth'), cls: 'primary', ok: function () { cb('rename'); } },
        { label: T('replace'), cls: 'danger', ok: function () { cb('overwrite'); } },
        { label: T('skip'), ok: function () { cb('skip'); } },
        { label: T('cancel'), ok: function () { cb(null); } }
      ], onBack: function () { cb(null); } });
    });
  }

  // ---------- the menu ----------
  function actionMenu() {
    if (st.mode === 'dir' && st.loading) return;
    var its = currentItems(), n = its.length, f = n === 1 ? its[0] : null, nsel = selCount();
    var arc = inArchive(), folder = realFolder(), list = [];
    var title = f ? f.name : n ? cnt(n) : (st.mode === 'dir' && st.loc ? C.base(st.loc.path) || '/' : '');
    if (st.mode === 'trash') return trashMenu(its, title);
    if (st.mode === 'dir' && st.loc && st.loc.net) return netMenu(its, title);
    if (f && !nsel) {
      var kind = C.kindOf(f.name, f.dir);
      if (f.dir) list.push({ label: T('open'), ok: openFocused });
      else if (kind === 'archive' && !arc) list.push({ label: T('openArchive'), ok: openFocused });
      else if (kind === 'app' && !arc && st.mode === 'dir') list.push({ label: T('install'), cls: 'primary', ok: function () { confirmInstall(absOf(f)); } });
      else list.push({ label: kind === 'video' || kind === 'audio' ? T('play') : T('viewFile'), ok: openFocused });
      if (!f.dir && !arc && !f.net && !f.ref && kind !== 'archive') list.push({ label: T('edit'), ok: function () { openEditor({ path: absOf(f) }); } });
      if (st.mode !== 'dir' && !f.ref) list.push({ label: T('showInFolder'), ok: function () { if (f.net) go({ path: '/', net: { id: f.net, path: f.parent } }, f.name); else go({ path: f.parent }, f.name); } });
    }
    if (n) list.push({ label: T('toggleSel'), ok: toggleSel });
    if (items().length) {
      list.push({ label: T('selAll'), ok: function () { items().forEach(function (e) { st.sel[selKey(e)] = true; }); safe(renderAll); } });
      list.push({ label: T('selInvert'), ok: function () { items().forEach(function (e) { var k = selKey(e); if (st.sel[k]) delete st.sel[k]; else st.sel[k] = true; }); safe(renderAll); } });
    }
    if (nsel) list.push({ label: T('selNone'), ok: function () { st.sel = {}; safe(renderAll); } });
    if (arc) {
      var aname = C.stem(C.base(st.loc.arc.file));
      if (n) {
        list.push({ label: T('copy'), hint: T('paste'), cls: 'sep', ok: function () { clipFrom('extract', its); } });
        list.push({ label: T('extractHere'), ok: function () { extractEntries(its, C.parent(st.loc.arc.file), null); } });
      }
      list.push({ label: T('extractAll', { n: aname }), ok: function () { extractEntries([], C.parent(st.loc.arc.file), aname); } });
    } else if (n) {
      list.push({ label: T('copy'), cls: 'sep', ok: function () { clipFrom('copy', its); } });
      list.push({ label: T('cut'), ok: function () { clipFrom('cut', its); } });
    }
    if (folder && st.clip) list.push({ label: T('paste'), cls: 'primary', ok: paste });
    if (st.clip) list.push({ label: T('clearClip'), ok: function () { st.clip = null; safe(renderAll); } });
    if (!arc && f && !f.dir && C.isArchive(f.name)) list.push({ label: T('extract'), ok: function () { extractDialog(absOf(f)); } });
    if (folder && n) list.push({ label: T('compress'), ok: function () { compressDialog(its); } });
    if (!arc && f && st.mode === 'dir') list.push({ label: T('rename'), ok: function () { renameItem(f); } });
    if (!arc && n) {
      var canTrash = cfg.useTrash && st.mode === 'dir' && st.place && st.place.trash;
      if (canTrash) list.push({ label: T('toTrash'), cls: 'danger', ok: function () { trashItems(its); } });
      list.push({ label: canTrash ? T('delForever') : T('del'), cls: 'danger', ok: function () { deleteItems(its); } });
    }
    if (folder) {
      list.push({ label: T('newFolder'), cls: 'sep', ok: function () { newItem(false); } });
      list.push({ label: T('newFile'), ok: function () { newItem(true); } });
    }
    if (f) list.push({ label: T('props'), cls: folder ? '' : 'sep', ok: function () { properties(f); } });
    if (f && !f.dir && !arc) list.push({ label: T('checksum'), ok: function () { startChecksum(absOf(f)); } });
    if (folder) {
      var target = f && f.dir && !nsel ? C.join(st.loc.path, f.name) : st.loc.path;
      var targetMarked = st.bookmarks.indexOf(target) >= 0;
      list.push({ label: targetMarked ? T('bookmarkRemove') : T('bookmarkAdd'), hint: target, ok: function () { toggleBookmark(target); } });
      list.push({ label: st.filter ? T('clearFilter') : T('filter'), ok: st.filter ? clearFilter : askFilter });
      list.push({ label: T('searchHere'), ok: askSearch });
      list.push({ label: T('shareHere'), ok: function () { openShare(st.loc.path); } });
    }
    list.push({ label: T('sortView'), ok: sortDialog });
    if (st.mode === 'dir') list.push({ label: T('refresh'), ok: function () { st.counts = {}; reload(); } });
    showModal({ title: title, items: list });
  }

  // ---------- network folders ----------
  function netMenu(its, title) {
    var nf = st.loc.net, sv = serverById(nf.id), n = its.length, f = n === 1 ? its[0] : null, nsel = selCount(), list = [];
    var inShare = netWritable(nf), atTop = !nf.path || nf.path === '/' || (sv && sv.type === 'sftp' && nf.path === sv.home);
    if (f && !nsel) {
      var kind = C.kindOf(f.name, f.dir);
      if (f.dir) list.push({ label: T('open'), ok: openFocused });
      else if (kind !== 'archive' && kind !== 'app') list.push({ label: kind === 'video' || kind === 'audio' ? T('play') : T('viewFile'), ok: openFocused });
      if (!f.dir && kind !== 'archive' && kind !== 'app' && inShare) list.push({ label: T('edit'), ok: function () { openEditor({ net: { id: nf.id, path: absOf(f) } }); } });
    }
    if (n) list.push({ label: T('toggleSel'), ok: toggleSel });
    if (items().length) {
      list.push({ label: T('selAll'), ok: function () { items().forEach(function (e) { st.sel[selKey(e)] = true; }); safe(renderAll); } });
      list.push({ label: T('selInvert'), ok: function () { items().forEach(function (e) { var k = selKey(e); if (st.sel[k]) delete st.sel[k]; else st.sel[k] = true; }); safe(renderAll); } });
    }
    if (nsel) list.push({ label: T('selNone'), ok: function () { st.sel = {}; safe(renderAll); } });
    if (n && inShare) {
      list.push({ label: T('copy'), cls: 'sep', ok: function () { clipFrom('copy', its); } });
      list.push({ label: T('cut'), ok: function () { clipFrom('cut', its); } });
    }
    if (st.clip && inShare) list.push({ label: T('paste'), cls: 'primary', ok: paste });
    if (st.clip) list.push({ label: T('clearClip'), ok: function () { st.clip = null; safe(renderAll); } });
    if (f && inShare) list.push({ label: T('rename'), ok: function () { renameItem(f); } });
    if (n && inShare) list.push({ label: T('del'), cls: 'danger', ok: function () {
      confirmBox(T('netDelTitle', { n: n === 1 ? '“' + its[0].name + '”' : cnt(n) }), T('netDelText'), T('del'), function (y) {
        if (!y) return;
        startTask({ type: 'netdelete', net: nf.id, paths: its.map(absOf) });
        st.sel = {};
      }, true);
    } });
    if (inShare) list.push({ label: T('newFolder'), cls: 'sep', ok: function () { newItem(false); } });
    if (f) list.push({ label: T('props'), ok: function () { properties(f); } });
    list.push({ label: st.filter ? T('clearFilter') : T('filter'), ok: st.filter ? clearFilter : askFilter });
    list.push({ label: T('sortView'), ok: sortDialog });
    list.push({ label: T('refresh'), ok: function () { reload(); } });
    if (sv && (atTop || st.error)) {
      list.push({ label: T('netEdit'), cls: 'sep', ok: function () { serverDialog(sv); } });
      if (sv.type === 'sftp') {
        list.push({ label: T('netTrust'), ok: function () { saveServer({ id: sv.id, type: sv.type, host: sv.host, port: sv.port, user: sv.user, name: sv.name, trustNewKey: true }); } });
        list.push({ label: T('netKey'), ok: showSshKey });
      }
      list.push({ label: T('netRemove'), cls: 'danger', ok: function () { removeServer(sv); } });
    }
    showModal({ title: title || (sv ? sv.name : ''), items: list });
  }

  function loadServers(cb) {
    call('netServers', {}, function (r) {
      if (r.returnValue) { st.servers = r.servers || []; safe(renderSide); }
      if (cb) cb();
    });
  }
  // Add or edit a server. sv: a saved server, or a prefill like { type, host, name }, or null.
  function serverDialog(sv, err) {
    sv = sv || {};
    var editing = !!sv.id, types = [['smb', 'SMB (Windows, NAS, Samba)'], ['sftp', 'SFTP (SSH)']];
    showModal({ title: editing ? T('netTitleEdit', { n: sv.name }) : T('netTitleAdd'), wide: true, note: T('netPassNote'),
      text: err ? '<span style="color:#ff9aae">' + esc(err) + '</span>' : '',
      items: [
        { choices: types, value: sv.type === 'sftp' ? 1 : 0, label: T('netType'), key: 'type' },
        { input: true, label: T('netHost'), value: sv.host || '', key: 'host' },
        { input: true, label: T('netUser') + ' / SFTP: ' + T('netUserSftp'), value: sv.user || '', key: 'user' },
        { input: true, label: editing && sv.hasPass ? T('netPassKeep') : T('netPass'), value: '', key: 'pass', password: true },
        { input: true, label: T('netName'), value: sv.name && sv.name !== sv.host ? sv.name : '', key: 'name' },
        { input: true, label: T('netPort'), value: sv.port ? String(sv.port) : '', key: 'port' },
        { input: true, label: T('netDomain'), value: sv.domain || '', key: 'domain' },
        { label: T('netSaveBtn'), cls: 'primary', ok: function (v) {
          var input = { type: v.type, host: v.host, user: v.user, pass: v.pass, name: v.name, port: v.port, domain: v.domain };
          if (editing) input.id = sv.id;
          saveServer(input, function (e) { serverDialog({ id: sv.id, hasPass: sv.hasPass, type: v.type, host: v.host, user: v.user, name: v.name || sv.name, port: v.port, domain: v.domain }, e); });
        } },
        { label: T('cancel'), ok: function () {} }
      ], idx: sv.host ? 2 : 0 });
  }
  function saveServer(input, onError) {
    toast(T('netChecking', { n: input.host }));
    call('netSave', { server: input }, function (r) {
      if (!r.returnValue) { if (onError) onError(errText(r)); else toast(errText(r), true); return; }
      toast(T('netSaved', { n: r.server.name }));
      loadServers(function () {
        go({ path: '/', net: { id: r.server.id, path: r.server.type === 'sftp' ? r.server.home || '' : '' } });
        st.zone = 'list'; safe(renderAll);
      });
    }, 'netSave');
  }
  function removeServer(sv) {
    confirmBox(T('netRemoveTitle', { n: sv.name }), T('netRemoveText'), T('netRemove'), function (y) {
      if (!y) return;
      call('netRemove', { id: sv.id }, function (r) {
        if (!r.returnValue) return toast(errText(r), true);
        st.servers = r.servers || [];
        if (st.loc && st.loc.net && st.loc.net.id === sv.id) { var p = currentRoot(); go({ path: p.path }); }
        safe(renderAll);
      });
    }, true);
  }
  function findServers() {
    showModal({ title: T('netFind'), text: esc(T('netScanning')), items: [{ label: T('cancel'), ok: function () {} }], scan: true });
    call('netScan', {}, function (r) {
      if (!modal || !modal.scan) return;
      var hosts = r.returnValue ? r.hosts || [] : [];
      var list = hosts.map(function (h) {
        return { label: h.name || h.ip, hint: h.name ? h.ip : '', ok: function () { serverDialog({ type: 'smb', host: h.ip, name: h.name || '' }); } };
      });
      list.push({ label: T('netAdd'), cls: 'sep', ok: function () { serverDialog(null); } });
      list.push({ label: T('close'), ok: function () {} });
      showModal({ title: T('netFound'), text: hosts.length ? '' : esc(r.returnValue ? T('netNoneFound') : errText(r)), items: list });
    }, 'netScan');
  }
  function showSshKey() {
    call('netKey', {}, function (r) {
      if (!r.returnValue) return toast(errText(r), true);
      showModal({ title: T('netKey'), wide: true, text: esc(T('netKeyText')) + '<pre style="white-space:pre-wrap;word-break:break-all;font-size:21px;margin-top:14px">' + esc(r.pubkey) + '</pre>',
        items: [{ label: T('close'), cls: 'primary', ok: function () {} }] });
    });
  }

  // ---------- continue watching ----------
  function refKey(ref) { return ref.net ? 'n:' + ref.net.id + ':' + ref.net.path : ref.archive ? 'a:' + ref.archive + '#' + ref.inner : 'f:' + ref.path; }
  function saveResume(ref, name, t, d) {
    if (!cfg.resume || !ref || !d || !isFinite(d)) return;
    var k = refKey(ref);
    if (t < 30 || t > d - 30 || t > d * 0.95) delete st.resume[k];
    else st.resume[k] = { t: Math.floor(t), d: Math.floor(d), when: Date.now(), name: name, ref: ref };
    var keysList = keys(st.resume);
    if (keysList.length > 40) {
      keysList.sort(function (a, b) { return st.resume[a].when - st.resume[b].when; });
      keysList.slice(0, keysList.length - 40).forEach(function (k2) { delete st.resume[k2]; });
    }
    store.set('resume', st.resume);
  }
  function showContinue() {
    rememberFocus();
    st.mode = 'results'; st.sel = {}; st.fi = 0; st.top = 0; st.zone = 'list';
    var list = keys(st.resume).map(function (k) { return st.resume[k]; }).filter(function (r) { return !r.ref.net || serverById(r.ref.net.id); });
    list.sort(function (a, b) { return b.when - a.when; });
    st.results = { title: T('continueW'), kind: 'continueW', note: '', items: list.map(function (r) {
      var p = r.ref.net ? r.ref.net.path : r.ref.archive ? r.ref.archive : r.ref.path;
      return { name: r.name, parent: r.ref.net ? C.netParent(p) : C.parent(p), dir: false, size: 0, when: r.when, ref: r.ref, resumeAt: r.t, dur: r.d };
    }) };
    if (!list.length) st.results.empty = T('continueNone');
    safe(renderAll);
  }

  function toggleSel() {
    var src = items(), e = src[st.fi];
    if (!e) return;
    var k = selKey(e);
    if (st.sel[k]) delete st.sel[k]; else st.sel[k] = true;
    if (st.fi < src.length - 1) { st.fi++; fixScroll(); }
    safe(renderAll);
  }

  function clipFrom(mode, its) {
    if (mode === 'extract') {
      st.clip = { mode: 'extract', archive: st.loc.arc.file, base: st.loc.arc.inner || '', password: st.loc.arc.password || '', entries: its.map(absOf), names: its.map(function (e) { return e.name; }), count: its.length };
    } else st.clip = { mode: mode, items: its.map(absOf), names: its.map(function (e) { return e.name; }), count: its.length, net: st.loc && st.loc.net ? st.loc.net.id : null };
    st.sel = {};
    safe(renderAll);
  }

  function paste() {
    var c = st.clip;
    if (!c) return;
    var nf = netFolder();
    if (nf) {
      if (c.net || c.mode === 'extract') return toast(T('netNoMix'));
      return askConflict({ net: nf }, c.names, function (policy) {
        if (!policy) return;
        startTask({ type: 'netput', items: c.items, net: nf.id, dir: nf.path, onConflict: policy, move: c.mode === 'cut' });
        if (c.mode !== 'copy') st.clip = null;
        safe(renderAll);
      });
    }
    var dest = st.loc.path;
    if (c.net) {
      return askConflict(dest, c.names, function (policy) {
        if (!policy) return;
        startTask({ type: 'netget', net: c.net, paths: c.items, dest: dest, onConflict: policy, move: c.mode === 'cut' });
        if (c.mode !== 'copy') st.clip = null;
        safe(renderAll);
      });
    }
    askConflict(dest, c.names, function (policy) {
      if (!policy) return;
      if (c.mode === 'extract') startTask({ type: 'extract', archive: c.archive, entries: c.entries, base: c.base, password: c.password, dest: dest, onConflict: policy });
      else startTask({ type: c.mode === 'cut' ? 'move' : 'copy', items: c.items, dest: dest, onConflict: policy });
      if (c.mode !== 'copy') st.clip = null;
      safe(renderAll);
    });
  }

  function extractEntries(its, dest, newFolder) {
    var a = st.loc.arc;
    var start = function (pw) {
      var names = its.map(function (e) { return e.name; });
      var run = function (policy) { startTask({ type: 'extract', archive: a.file, entries: its.map(absOf), base: its.length ? (a.inner || '') : '', password: pw, dest: dest, newFolder: newFolder, onConflict: policy }); };
      if (newFolder || !names.length) return run('rename');
      askConflict(dest, names, function (policy) { if (policy) run(policy); });
    };
    if (a.meta && a.meta.encrypted && !a.password) return askPassword(C.base(a.file), false, function (pw) { if (pw !== null) { a.password = pw; start(pw); } });
    start(a.password || '');
  }

  function extractDialog(file) {
    var stem = C.stem(C.base(file)), dir = C.parent(file);
    showModal({ title: T('extractTitle', { n: C.base(file) }), items: [
      { label: T('intoFolder', { n: stem }), cls: cfg.extractToFolder ? 'primary' : '', ok: function () { extractArchive(file, dir, stem, ''); } },
      { label: T('here'), cls: cfg.extractToFolder ? '' : 'primary', ok: function () { extractArchive(file, dir, null, ''); } },
      { label: T('cancel'), ok: function () {} }
    ], idx: cfg.extractToFolder ? 0 : 1 });
  }
  function extractArchive(file, dest, newFolder, password) {
    startTask({ type: 'extract', archive: file, entries: [], base: '', password: password || '', dest: dest, newFolder: newFolder }, function (task) {
      // Encrypted archive: ask, then try again.
      if (task.state === 'failed' && task.errCode === 'BAD_PASSWORD') askPassword(C.base(file), !!password, function (pw) { if (pw !== null) extractArchive(file, dest, newFolder, pw); });
    });
  }

  // taskWatch: what to do when a task ends. mine: tasks started here (a quick one can end before its first update arrives).
  var taskWatch = {}, mine = {}, ended = {};
  function startTask(p, onEnd) {
    call('task', p, function (r) {
      if (!r.returnValue) return toast(T('tErr', { t: typeName(p.type), e: errText(r) }), true);
      mine[r.id] = true;
      // The task may already have ended while this answer was on its way.
      var t = null;
      for (var i = 0; i < st.tasks.length; i++) if (st.tasks[i].id === r.id && isFinal(st.tasks[i].state)) t = st.tasks[i];
      if (ended[r.id] && t) { if (onEnd) onEnd(t); return; }
      if (onEnd) taskWatch[r.id] = onEnd;
      toast(T('tAdded', { t: typeName(p.type) }));
      if (t) { taskEnded(t); afterTaskEnds(); }
    });
  }
  function isFinal(state) { return state === 'done' || state === 'failed' || state === 'cancelled'; }
  var refreshAfter = false;
  function taskEnded(t) {
    if (ended[t.id]) return;
    ended[t.id] = true;
    if (t.state === 'done') {
      var skip = t.result && t.result.skipped ? ' (' + T('skipped', { n: t.result.skipped }) + ')' : '';
      toast(T('tOk', { t: taskTitle(t) }) + skip);
      if (['copy', 'move', 'delete', 'trash', 'extract', 'compress', 'restore', 'netget', 'netput', 'netdelete'].indexOf(t.type) >= 0) refreshAfter = true;
    } else if (t.state === 'failed' && !taskWatch[t.id]) toast(T('tErr', { t: taskTitle(t), e: T.has('e' + t.errCode) ? T('e' + t.errCode) : t.error }), true);
    if (taskWatch[t.id]) { var w = taskWatch[t.id]; delete taskWatch[t.id]; w(t); }
  }
  function afterTaskEnds() {
    if (refreshAfter && st.mode === 'dir' && st.loc && !st.loc.arc && !st.loc.net && !modal) { st.counts = {}; reload(); }
    else if (refreshAfter && st.mode === 'dir' && st.loc && st.loc.net && !modal) reload();
    refreshAfter = false;
  }

  function renameItem(e) {
    var full = absOf(e);
    promptBox(T('rename'), T('renameTo'), e.name, function (v) {
      if (v === null || v === e.name || !v.trim()) return;
      call('rename', st.loc && st.loc.net ? { net: { id: st.loc.net.id, path: full }, name: v.trim() } : { path: full, name: v.trim() }, function (r) {
        if (!r.returnValue) return toast(errText(r), true);
        reload(v.trim());
      });
    }, { selectStem: !e.dir });
  }

  function trashItems(its) {
    var title = T('trashTitle', { n: its.length === 1 ? '“' + its[0].name + '”' : cnt(its.length) });
    confirmBox(title, T('trashText'), T('toTrash'), function (yes) {
      if (!yes) return;
      var paths = its.map(absOf);
      st.sel = {};
      startTask({ type: 'trash', items: paths }, function (task) {
        if (task.state === 'failed' && task.errCode === 'NO_TRASH') {
          confirmBox(T('noTrashTitle'), T('noTrashText', { n: its.length === 1 ? its[0].name : cnt(its.length) }), T('delForever'), function (y) {
            if (y) startTask({ type: 'delete', items: paths });
          }, true);
        }
      });
    }, true);
  }
  function deleteItems(its) {
    var title = T('delTitle', { n: its.length === 1 ? '“' + its[0].name + '”' : cnt(its.length) });
    confirmBox(title, T('delText'), T('del'), function (yes) {
      if (!yes) return;
      startTask({ type: 'delete', items: its.map(absOf) });
      st.sel = {};
    }, true);
  }

  function newItem(isFile) {
    promptBox(isFile ? T('newFile') : T('newFolder'), isFile ? T('newFileName') : T('newFolderName'), isFile ? 'notes.txt' : '', function (v) {
      if (!v || !v.trim()) return;
      call('mkdir', st.loc.net ? { net: st.loc.net, name: v.trim() } : { dir: st.loc.path, name: v.trim(), file: isFile }, function (r) {
        if (!r.returnValue) return toast(errText(r), true);
        reload(v.trim());
        if (isFile) openEditor({ path: r.path });
      });
    }, { selectStem: isFile });
  }

  function compressDialog(its) {
    var first = its[0], name = its.length === 1 ? C.stem(first.name) : C.base(st.loc.path) || 'archive';
    var fmt = store.get('cmpFormat', 0), lvl = store.get('cmpLevel', 1);
    showModal({ title: T('cmpTitle', { n: its.length === 1 ? first.name : cnt(its.length) }), note: T('cmpPwNote'), items: [
      { input: true, label: T('cmpName'), value: name, key: 'name' },
      { choices: [['zip', 'ZIP'], ['7z', '7z']], value: fmt, label: T('cmpFormat'), key: 'format' },
      { choices: [['fast', T('fast')], ['normal', T('normal')], ['best', T('best')]], value: lvl, label: T('cmpLevel'), key: 'level' },
      { input: true, label: T('cmpPw'), value: '', key: 'password', password: true },
      { label: T('start'), cls: 'primary', ok: function (v) {
        var fi = v.format === '7z' ? 1 : 0, li = ['fast', 'normal', 'best'].indexOf(v.level);
        store.set('cmpFormat', fi); store.set('cmpLevel', li);
        var level = v.format === '7z' ? [1, 3, 7][li] : [1, 5, 9][li];
        startTask({ type: 'compress', items: its.map(absOf), dest: st.loc.path, name: (v.name || name).trim(), format: v.format, level: level, password: v.password || '' });
        st.sel = {};
      } },
      { label: T('cancel'), ok: function () {} }
    ] });
  }

  function sortDialog() {
    var sorts = [['name', T('byName')], ['size', T('bySize')], ['date', T('byDate')], ['type', T('byType')]];
    var idx = 0; sorts.forEach(function (s, i) { if (s[0] === cfg.sort) idx = i; });
    var onoff = [[false, T('off')], [true, T('on')]];
    function apply() {
      saveCfg();
      var cur = items()[st.fi];
      if (st.mode === 'dir') arrange();
      st.fi = 0;
      var src = items();
      for (var i = 0; i < src.length; i++) if (src[i] === cur) st.fi = i;
      fixScroll(); safe(renderList); safe(renderTop);
    }
    showModal({ title: T('sortView'), items: [
      { choices: [['list', T('list')], ['grid', T('grid')]], value: cfg.view === 'grid' ? 1 : 0, label: T('viewMode'), change: function (v) { cfg.view = v; apply(); } },
      { choices: sorts, value: idx, label: T('sortBy'), change: function (v) { cfg.sort = v; apply(); } },
      { choices: onoff, value: cfg.desc ? 1 : 0, label: T('desc'), change: function (v) { cfg.desc = v; apply(); } },
      { choices: onoff, value: cfg.foldersFirst ? 1 : 0, label: T('foldersFirst'), change: function (v) { cfg.foldersFirst = v; apply(); } },
      { choices: onoff, value: cfg.hidden ? 1 : 0, label: T('hidden'), change: function (v) { cfg.hidden = v; apply(); } },
      { label: T('close'), cls: 'primary', ok: function () {} }
    ] });
  }
  function toggleView() {
    cfg.view = cfg.view === 'grid' ? 'list' : 'grid'; saveCfg();
    fixScroll(); safe(renderAll);
  }

  function toggleBookmark(p) {
    var i = st.bookmarks.indexOf(p);
    if (i >= 0) st.bookmarks.splice(i, 1); else st.bookmarks.push(p);
    store.set('bookmarks', st.bookmarks);
    safe(renderSide);
    toast(i >= 0 ? T('bookmarkRemove') + ': ' + C.base(p) : T('bookmarks') + ': ' + C.base(p));
  }

  function askFilter() {
    promptBox(T('filterTitle'), T('filterFor'), st.filter, function (q) {
      if (q === null) return;
      st.filter = q.trim(); st.fi = 0; st.top = 0; arrange(); safe(renderAll);
    });
  }
  function clearFilter() { st.filter = ''; arrange(); st.fi = 0; st.top = 0; safe(renderAll); }

  function kindLabel(e, s) {
    if (s && s.dir) return T('folder');
    var k = C.kindOf(e.name);
    return { archive: T('archiveT'), app: T('app'), image: T('image'), video: T('video'), audio: T('audio'), text: T('text') }[k] || T('file');
  }
  function properties(e) {
    var params, arc = inArchive();
    var onNet = st.mode === 'dir' && st.loc && st.loc.net;
    if (arc) params = { path: st.loc.arc.file, archive: true, inner: absOf(e), password: st.loc.arc.password || '' };
    else if (onNet) params = { net: { id: st.loc.net.id, path: absOf(e) }, deep: true };
    else params = { path: absOf(e), deep: true };
    function show(s, busy) {
      var rows = [[T('name'), e.name]];
      rows.push([T('pPath'), arc ? st.loc.arc.file + ' › ' + (C.parent(absOf(e)) || '/') : onNet ? ((serverById(st.loc.net.id) || {}).name || '') + ' › ' + (C.netParent(absOf(e)) || '/') : C.parent(absOf(e))]);
      rows.push([T('pType'), kindLabel(e, s || e)]);
      rows.push([T('pSize'), busy ? T('calc') : C.size(s ? s.size : e.size) + (s && s.size >= 1024 ? ' (' + s.size + ' bytes)' : '') + (s && s.truncated ? '+' : '')]);
      if (s && s.dir && s.files !== undefined) rows.push([T('pFiles'), T('filesDirs', { f: s.files, d: s.dirs || 0 })]);
      if (s && s.packed >= 0 && s.packed !== undefined) rows.push([T('pPacked'), C.size(s.packed)]);
      if (s && s.method) rows.push([T('pMethod'), s.method]);
      if (s && s.enc) rows.push([T('pEnc'), T('yes')]);
      rows.push([T('pModified'), C.date((s && s.mtime) || e.mtime)]);
      if (s && s.mode) rows.push([T('pMode'), s.mode + (s.uid !== undefined ? ' · uid ' + s.uid + ' gid ' + s.gid : '')]);
      if (s && s.link) rows.push([T('pLink'), s.link]);
      var text = '<table class="props">' + rows.map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</table>';
      if (modal && modal.props) { $('modal').querySelector('.mtext').innerHTML = text; return; }
      showModal({ title: T('propsTitle'), text: text, wide: true, props: true, items: [{ label: T('close'), cls: 'primary', ok: function () {} }] });
    }
    show(null, true);
    call('stat', params, function (r) { if (modal && modal.props) show(r.returnValue ? r.stat : null, false); });
  }

  function startChecksum(file) {
    startTask({ type: 'checksum', items: [file] }, function (task) {
      if (task.state !== 'done' || !task.result) return;
      var r = task.result;
      var text = '<table class="props"><tr><th>MD5</th><td>' + esc(r.md5) + '</td></tr><tr><th>SHA-1</th><td>' + esc(r.sha1) + '</td></tr><tr><th>SHA-256</th><td>' + esc(r.sha256) + '</td></tr><tr><th>' + esc(T('pSize')) + '</th><td>' + esc(C.size(r.size)) + '</td></tr></table>';
      showModal({ title: T('sumsTitle', { n: C.base(r.path) }), text: text, wide: true, items: [{ label: T('close'), cls: 'primary', ok: function () {} }] });
    });
  }

  function confirmInstall(file) {
    confirmBox(T('installTitle', { n: C.base(file) }), T('installText'), T('install'), function (yes) {
      if (!yes) return;
      startTask({ type: 'install', items: [file] }, function (task) { if (task.state === 'done') toast(T('installed', { n: C.base(file) })); });
    });
  }

  // ---------- search, library, scans ----------
  function askSearch() {
    var root = st.mode !== 'dir' && st.results && st.results.root ? st.results.root : realFolder() || currentRoot().path;
    promptBox(T('searchTitle', { n: root }), T('searchFor'), st.results && st.results.kind === 'search' ? st.results.q : '', function (q) {
      if (q === null || !q.trim()) return;
      runSearch(root, q.trim(), '', T('search') + ': “' + q.trim() + '”');
    });
  }
  function runCategory(kind) {
    var pl = currentRoot();
    runSearch(pl.path, '', kind, T(kind) + ' · ' + placeLabel(pl), kind);
  }
  function runSearch(root, q, kind, title, key) {
    rememberFocus();
    st.mode = 'results'; st.fi = 0; st.top = 0; st.sel = {}; st.zone = 'list';
    var res = st.results = { title: title, kind: key || 'search', q: q, root: root, items: [], busy: true, busyText: T('scanning', { n: root }) };
    safe(renderAll);
    call('search', { path: root, q: q, kind: kind }, function (r) {
      if (st.results !== res) return;
      res.busy = false;
      res.items = r.returnValue ? C.arrange(r.results || [], { sort: kind ? 'date' : 'name', desc: !!kind, foldersFirst: !kind, hidden: true }) : [];
      res.truncated = !!r.truncated;
      if (!r.returnValue) toast(errText(r), true);
      safe(renderAll);
    }, 'search');
  }
  function startScan(kind) {
    var pl = currentRoot();
    rememberFocus();
    st.mode = 'results'; st.fi = 0; st.top = 0; st.sel = {}; st.zone = 'list';
    var res = st.results = { title: T(kind), kind: kind, root: pl.path, items: [], busy: true, busyText: T('scanning', { n: pl.path }) };
    safe(renderAll);
    startTask({ type: kind, root: pl.path, label: placeLabel(pl) }, function (task) {
      if (st.results !== res) return;
      res.busy = false;
      if (task.state !== 'done') { res.busyText = ''; safe(renderAll); return; }
      showScanResult(task, res);
    });
  }
  function showScanResult(task, res) {
    res = res || { title: T(task.type), kind: task.type, root: task.dest };
    res.busy = false;
    var r = task.result || {};
    if (task.type === 'largest') res.items = r.results || [];
    else {
      var list = [], g = 0;
      (r.groups || []).forEach(function (grp) {
        g++;
        grp.items.forEach(function (it, i) { list.push({ name: it.name, parent: it.parent, size: it.size, mtime: it.mtime, dir: false, group: g, gi: i + 1, gn: grp.items.length }); });
      });
      res.items = list;
      res.note = r.wasted ? C.size(r.wasted) + ' in extra copies' : '';
    }
    res.truncated = !!r.truncated;
    st.mode = 'results'; st.results = res; st.fi = 0; st.top = 0; st.sel = {};
    safe(renderAll);
  }

  // ---------- recycle bin ----------
  function showTrash() {
    rememberFocus();
    st.mode = 'trash'; st.fi = 0; st.top = 0; st.sel = {}; st.zone = 'list';
    var res = st.results = { title: T('trash'), kind: 'trash', items: [], busy: true };
    safe(renderAll);
    call('trashList', {}, function (r) {
      if (st.results !== res) return;
      res.busy = false;
      res.items = (r.items || []).map(function (it) { return { id: it.id, name: it.name, orig: it.orig, deleted: it.deleted, dir: it.dir, size: it.size, root: it.root, parent: C.parent(it.orig) }; });
      safe(renderAll);
    });
  }
  function byRoot(its) {
    var out = {};
    its.forEach(function (e) { (out[e.root] = out[e.root] || []).push(e); });
    return out;
  }
  function trashMenu(its, title) {
    var list = [], n = its.length, all = items();
    if (n) {
      list.push({ label: T('restore'), cls: 'primary', ok: function () {
        var g = byRoot(its);
        for (var root in g) if (g.hasOwnProperty(root)) startTask({ type: 'restore', root: root, ids: g[root].map(function (e) { return e.id; }), names: g[root].map(function (e) { return e.name; }) }, function () { showTrash(); });
        st.sel = {};
      } });
      list.push({ label: T('toggleSel'), ok: toggleSel });
      list.push({ label: T('delForever'), cls: 'danger', ok: function () {
        confirmBox(T('purgeTitle', { n: n === 1 ? '“' + its[0].name + '”' : cnt(n) }), T('delText'), T('del'), function (y) {
          if (!y) return;
          var g = byRoot(its);
          for (var root in g) if (g.hasOwnProperty(root)) startTask({ type: 'purge', root: root, ids: g[root].map(function (e) { return e.id; }), names: g[root].map(function (e) { return e.name; }) }, function () { showTrash(); });
          st.sel = {};
        }, true);
      } });
    }
    if (all.length) {
      list.push({ label: T('selAll'), ok: function () { all.forEach(function (e) { st.sel[selKey(e)] = true; }); safe(renderAll); } });
      list.push({ label: T('emptyTrash'), cls: 'danger', ok: function () {
        confirmBox(T('emptyTitle'), T('emptyText', { n: cnt(all.length) }), T('emptyTrash'), function (y) {
          if (!y) return;
          var g = byRoot(all);
          for (var root in g) if (g.hasOwnProperty(root)) startTask({ type: 'purge', root: root, ids: g[root].map(function (e) { return e.id; }) }, function () { showTrash(); });
        }, true);
      } });
    }
    list.push({ label: T('close'), ok: function () {} });
    showModal({ title: title || T('trash'), items: list });
  }

  // ---------- tasks ----------
  var TYPE_KEYS = { copy: 'tCopy', move: 'tMove', 'delete': 'tDelete', trash: 'tTrash', restore: 'tRestore', purge: 'tPurge', extract: 'tExtract', compress: 'tCompress', checksum: 'tChecksum', largest: 'tLargest', duplicates: 'tDuplicates', install: 'tInstall',
    netget: 'tNetget', netput: 'tNetput', netdelete: 'tNetdelete' };
  function typeName(type) { return T(TYPE_KEYS[type] || type); }
  function taskTitle(t) {
    var what = t.names && t.names.length ? (t.count > 1 ? t.names[0] + ' +' + (t.count - 1) : t.names[0]) : '';
    return typeName(t.type) + (what ? ': ' + what : '');
  }
  var lastStates = {};
  function onWatch(r) {
    if (r.share) { var was = st.share.on, ups = st.share.uploads; st.share = r.share; if (modal && modal.share) renderShareModal(); if (was !== st.share.on) safe(renderSide); if (st.share.uploads !== ups && realFolder()) reload(); }
    if (!r.tasks) return;
    st.tasks = r.tasks;
    st.tasks.forEach(function (t) {
      var prev = lastStates[t.id];
      // Tasks that had already ended before Pouch opened stay quiet.
      if (prev !== t.state && isFinal(t.state) && (prev || mine[t.id])) taskEnded(t);
      lastStates[t.id] = t.state;
    });
    afterTaskEnds();
    safe(renderBar); safe(renderSide);
    if (modal && modal.tasks) renderTaskModal();
  }
  function subscribe() {
    call('watch', { subscribe: true }, function (r) {
      if (r.returnValue === false) { setTimeout(subscribe, 3000); return; }
      onWatch(r);
    }, 'watch');
  }
  function taskItems() {
    var list = st.tasks.slice().reverse().map(function (t) {
      var stateTxt = T({ queued: 'tQueued', running: 'tRunning', done: 'tDone', failed: 'tFailed', cancelled: 'tCancelled' }[t.state]);
      var phase = t.phase ? T('phase' + t.phase.charAt(0).toUpperCase() + t.phase.slice(1)) + ' · ' : '';
      var detail = t.state === 'running' ? phase + t.pct + '%' + (t.cur ? ' · ' + t.cur : '') : t.state === 'failed' ? (T.has('e' + t.errCode) ? T('e' + t.errCode) : t.error) : '';
      var dest = t.result && t.result.dir ? t.result.dir : t.dest;
      return { label: taskTitle(t), hint: stateTxt + (detail ? ' · ' + detail : '') + (dest ? ' · ' + T('to', { p: dest }) : ''), cls: 'task ' + t.state, stay: true, id: t.id,
        ok: function () {
          if (t.state === 'running' || t.state === 'queued') return confirmBox(T('tCancel'), taskTitle(t), T('yes'), function (y) { if (y) call('cancel', { id: t.id }); openTasks(); }, true);
          if (t.state !== 'done' || !t.result) return;
          closeModal(true);
          if (t.type === 'largest' || t.type === 'duplicates') return showScanResult(t);
          if (t.type === 'checksum') return startChecksumShow(t);
          var r = t.result;
          if (r.dir) return go({ path: r.dir });
          if (r.paths && r.paths.length) return go({ path: C.parent(r.paths[0]) }, C.base(r.paths[0]));
          safe(renderAll);
        } };
    });
    if (!list.length) list.push({ label: T('tNone'), disabled: true });
    list.push({ label: T('tClear'), cls: 'sep', stay: true, ok: function () { call('clearTasks', {}); } });
    list.push({ label: T('close'), cls: 'primary', ok: function () {} });
    return list;
  }
  function startChecksumShow(t) {
    var r = t.result;
    var text = '<table class="props"><tr><th>MD5</th><td>' + esc(r.md5) + '</td></tr><tr><th>SHA-1</th><td>' + esc(r.sha1) + '</td></tr><tr><th>SHA-256</th><td>' + esc(r.sha256) + '</td></tr></table>';
    showModal({ title: T('sumsTitle', { n: C.base(r.path) }), text: text, wide: true, items: [{ label: T('close'), cls: 'primary', ok: function () {} }] });
  }
  function openTasks() { showModal({ title: T('tasks'), wide: true, tasks: true, items: taskItems() }); }
  function renderTaskModal() {
    var idx = modal.idx, id = modal.items[idx] && modal.items[idx].id;
    var list = taskItems(), keep = 0;
    list.forEach(function (it, i) { if (id && it.id === id) keep = i; });
    showModal({ title: T('tasks'), wide: true, tasks: true, items: list, idx: id ? keep : Math.min(idx, list.length - 1) });
  }

  // ---------- Wi-Fi transfer ----------
  var shareFolder = null;
  function openShare(folder) {
    shareFolder = folder || (st.share.on ? st.share.root : realFolder() || currentRoot().path);
    showModal({ title: T('shareTitle'), share: true, wide: true, items: [] });
    renderShareModal();
  }
  function renderShareModal() {
    var s = st.share, text, list;
    if (s.on) {
      var ip = s.ips && s.ips[0], addr = ip ? 'http://' + ip + ':' + s.port + '/' : '';
      var qr = '';
      if (ip && window.qrcode) {
        try { var q = window.qrcode(0, 'M'); q.addData(addr + '?k=' + s.key); q.make(); qr = '<div class="qr">' + q.createSvgTag(7, 0) + '</div>'; } catch (e) {}
      }
      text = qr + '<div>' + esc(T('shareFolder', { p: s.root })) + '</div>' +
        (ip ? '<div style="margin-top:18px">' + esc(T('shareOpen')) + '</div><div class="shareurl">' + esc(addr) + '</div><div class="sharepin">' + esc(T('sharePin', { p: s.pin })) + '</div>' : '<div class="shareurl">' + esc(T('shareNoIp')) + '</div>') +
        (s.uploads ? '<div>' + esc(T('shareUploads', { n: s.uploads, f: s.lastUpload })) + '</div>' : '') +
        '<div class="mnote" style="clear:both">' + esc(T('shareAuto')) + '</div>';
      list = [{ label: T('shareStop'), cls: 'danger', stay: true, ok: function () { call('shareStop', {}, function (r) { if (r.share) { st.share = r.share; renderShareModal(); safe(renderSide); } }); } },
        { label: T('close'), cls: 'primary', ok: function () {} }];
    } else {
      text = esc(T('shareIntro')) + '<div style="margin-top:16px;color:#fff">' + esc(T('shareFolder', { p: shareFolder })) + '</div>';
      list = [{ label: T('shareStart'), cls: 'primary', stay: true, ok: function () {
        call('shareStart', { path: shareFolder }, function (r) {
          if (!r.returnValue) return toast(errText(r), true);
          st.share = r.share; renderShareModal(); safe(renderSide);
        });
      } }, { label: T('close'), ok: function () {} }];
    }
    if (!modal || !modal.share) return;
    var idx = Math.min(modal.idx || 0, list.length - 1);
    showModal({ title: T('shareTitle'), share: true, wide: true, text: text, items: list, idx: idx });
  }

  // ---------- viewers ----------
  var viewer = null, slideTimer = null;
  function previewParams(ref) { return ref.net ? { net: ref.net } : ref.archive ? { path: ref.archive, archive: true, inner: ref.inner, password: ref.password || '' } : { path: ref.path }; }
  function openViewer(e, ref, kind) {
    stopSlides();
    var v = $('viewer');
    v.className = 'show';
    v.innerHTML = '<div class="vhead">' + esc(e.name) + '<small>' + esc(kind === 'image' ? T('imgHelp') : kind === 'video' ? T('vidHelp') : kind === 'audio' ? T('audHelp') : '') + '</small></div><div class="vbody"><div class="msg">' + esc(T('loading')) + '</div></div>';
    viewer = { kind: kind, e: e, ref: ref, zoom: 1, rot: 0, px: 0, py: 0 };
    call('preview', previewParams(ref), function (r) {
      if (!viewer || viewer.e !== e) return;
      var body = v.querySelector('.vbody');
      if (!r.returnValue) { body.innerHTML = '<div class="msg bad">' + esc(errText(r)) + '</div>'; return; }
      viewer.url = r.url;
      if (kind === 'image') { body.innerHTML = '<img src="' + esc(r.url) + '" alt="">'; viewer.img = body.querySelector('img'); applyImage(); }
      else if (kind === 'video' || kind === 'audio') {
        var tracks = '';
        (r.subtitles || []).forEach(function (s, i) { tracks += '<track kind="subtitles" label="' + esc(s.label) + '" src="' + esc(s.url) + '"' + (i === 0 ? ' default' : '') + '>'; });
        body.innerHTML = '<video src="' + esc(r.url) + '" autoplay crossorigin="anonymous"' + (kind === 'audio' ? ' class="audio"' : '') + '>' + tracks + '</video>' +
          (kind === 'audio' ? '<div class="audioname">' + esc(e.name) + '</div><div class="audiopos"></div>' : '');
        viewer.media = body.querySelector('video');
        viewer.subs = r.subtitles || [];
        if (kind === 'video') {
          var osd = document.createElement('div');
          osd.className = 'vctl';
          osd.innerHTML = '<span class="ost"></span><span class="otime"></span><span class="oextra"></span><div class="obar"><i></i></div>';
          v.appendChild(osd);
          v.className = 'show video';
          viewer.osd = osd;
          showOsd(viewer);
        }
        watchMedia(viewer, body);
      } else if (kind === 'text' && ref.net) {
        // On a server the service reads the text (up to 512 KB) and turns old code pages into Unicode.
        call('readText', { net: ref.net }, function (t) {
          if (!viewer || viewer.e !== e) return;
          if (!t.returnValue) { body.innerHTML = '<div class="msg bad">' + esc(t.errorCode === 'TOO_LARGE' ? T('tooLargeView') : t.errorCode === 'BINARY' ? T('binary') : errText(t)) + '</div>'; return; }
          body.innerHTML = '<pre></pre>';
          body.querySelector('pre').textContent = t.text || '';
          viewer.pre = body.querySelector('pre');
        });
      } else if (kind === 'text') {
        var xhr = new XMLHttpRequest(), LIMIT = 256 * 1024;
        xhr.open('GET', r.url + '&n=' + LIMIT + '&enc=1', true);
        xhr.onload = function () {
          if (!viewer || viewer.e !== e) return;
          body.innerHTML = '<pre></pre>' + (e.size > LIMIT ? '<div class="vnote">' + esc(T('viewerText', { n: C.size(LIMIT) })) + '</div>' : '');
          body.querySelector('pre').textContent = xhr.responseText || '';
          viewer.pre = body.querySelector('pre');
        };
        xhr.onerror = function () { body.innerHTML = '<div class="msg bad">' + esc(T('noAccess', { e: 'file server' })) + '</div>'; };
        xhr.send();
      } else body.innerHTML = '<div class="msg">' + esc(e.name) + '</div>';
    });
  }
  // How to open an entry of the folder that is shown.
  function refFor(e) {
    if (st.loc.net) return { net: { id: st.loc.net.id, path: C.netJoin(st.loc.net.path, e.name) } };
    if (st.loc.arc) return { archive: st.loc.arc.file, inner: C.join(st.loc.arc.inner || '', e.name), password: st.loc.arc.password };
    return { path: C.join(st.loc.path, e.name) };
  }
  function clock(s) {
    s = Math.floor(+s || 0);
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; s = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  // Video: the progress bar and title show for a few seconds after a key, and stay while paused.
  function paintOsd(v) {
    if (!v || !v.osd || !v.media) return;
    var m = v.media, d = m.duration, t = m.currentTime || 0, o = v.osd;
    o.querySelector('.ost').textContent = m.paused ? '❚❚' : '▶';
    var note = v.osdNote && Date.now() - v.osdNoteAt < 1500 ? '   ' + v.osdNote : '';
    o.querySelector('.otime').textContent = clock(t) + (d && isFinite(d) ? ' / ' + clock(d) : '') + note;
    var extra = [], tr = m.textTracks, sub = '';
    if (tr) for (var i = 0; i < tr.length; i++) if (tr[i].mode === 'showing') sub = tr[i].label || String(i + 1);
    if (tr && tr.length) extra.push(sub && !/^subtitles?$/i.test(sub) ? T('osdSubs', { n: sub }) : T(sub ? 'osdSubsOn' : 'osdSubsOff'));
    if (d && isFinite(d) && d > t) extra.push(T('osdLeft', { t: clock(d - t) }));
    o.querySelector('.oextra').textContent = extra.join(' · ');
    o.querySelector('.obar i').style.width = (d && isFinite(d) ? Math.min(100, t / d * 100) : 0) + '%';
  }
  function showOsd(v, ms) {
    if (!v || !v.osd || viewer !== v) return;
    var box = $('viewer');
    if (!/ osdon/.test(box.className)) box.className += ' osdon';
    paintOsd(v);
    clearTimeout(v.osdTimer);
    v.osdTimer = setTimeout(function () {
      if (viewer !== v || (v.media && v.media.paused)) return;
      box.className = box.className.replace(/ osdon/g, '');
    }, ms || 4000);
  }
  function applyImage() {
    if (!viewer || !viewer.img) return;
    var t = 'translate(-50%, -50%) translate(' + viewer.px + 'px,' + viewer.py + 'px) scale(' + viewer.zoom + ') rotate(' + viewer.rot + 'deg)';
    viewer.img.style.webkitTransform = t; viewer.img.style.transform = t;
  }
  function closeViewer() {
    stopSlides();
    if (!viewer) return;
    stopWatch(viewer);
    clearTimeout(viewer.osdTimer);
    if (viewer.media) {
      if (viewer.kind === 'video') saveResume(viewer.ref, viewer.e.name, viewer.media.currentTime, viewer.media.duration);
      try { viewer.media.pause(); viewer.media.removeAttribute('src'); viewer.media.load(); } catch (x) {}
    }
    viewer = null;
    $('viewer').className = ''; $('viewer').innerHTML = '';
  }
  function stopSlides() { if (slideTimer) { clearInterval(slideTimer); slideTimer = null; } }
  // Next/previous picture or song in the same folder.
  function viewerStep(d) {
    if (!viewer || st.mode !== 'dir') return;
    if (viewer.media && viewer.kind === 'video') saveResume(viewer.ref, viewer.e.name, viewer.media.currentTime, viewer.media.duration);
    stopWatch(viewer);
    var want = viewer.kind, list = st.list, i = st.fi;
    for (var k = 0; k < list.length; k++) {
      i = (i + d + list.length) % list.length;
      if (!list[i].dir && C.kindOf(list[i].name) === want) break;
    }
    if (i === st.fi) return;
    st.fi = i; fixScroll(); safe(renderList);
    var e = list[i], slides = !!slideTimer;
    openViewer(e, refFor(e), want);
    if (slides) slideTimer = setInterval(function () { viewerStep(1); }, 5000);
  }
  function viewerKey(k) {
    var m = viewer.media;
    if (viewer.upNext !== null && viewer.upNext !== undefined) {
      if (k === K.OK) { var nx = viewer.upNext; cancelUpNext(); playNext(nx); }
      else if (k === K.BACK || k === K.ESC || k === K.BKSP) cancelUpNext();
      return;
    }
    if (k === K.BACK || k === K.ESC || k === K.BKSP || k === K.STOP) { closeViewer(); return; }
    if (m && viewer.osd) setTimeout(function () { showOsd(viewer); }, 0);
    if (m) {
      if (k === K.OK || k === K.PLAYPAUSE || k === K.PLAY || k === K.PAUSE) {
        if (m.paused) { viewer.userPaused = false; m.play(); } else { viewer.userPaused = true; m.pause(); }
      }
      else if (k === K.RIGHT || k === K.FF) seekHeld(m, k, 1);
      else if (k === K.LEFT || k === K.RW) seekHeld(m, k, -1);
      else if (k === K.UP) { seek(m, 60); viewer.osdNote = '+1 min'; viewer.osdNoteAt = Date.now(); }
      else if (k === K.DOWN) { seek(m, -60); viewer.osdNote = '−1 min'; viewer.osdNoteAt = Date.now(); }
      else if (k === K.CHUP || k === K.PGUP) viewerStep(-1);
      else if (k === K.CHDN || k === K.PGDN) viewerStep(1);
      else if (k === K.YELLOW) toggleSubs(m);
      else if (k === K.RED) nextAudio(m);
      return;
    }
    if (viewer.pre) {
      var p = viewer.pre;
      if (k === K.DOWN) p.scrollTop += 120; else if (k === K.UP) p.scrollTop -= 120;
      else if (k === K.PGDN || k === K.CHDN || k === K.RIGHT) p.scrollTop += 800; else if (k === K.PGUP || k === K.CHUP || k === K.LEFT) p.scrollTop -= 800;
      return;
    }
    if (viewer.kind !== 'image') return;
    if (k === K.OK) { viewer.zoom = viewer.zoom >= 4 ? 1 : viewer.zoom * 2; viewer.px = 0; viewer.py = 0; applyImage(); return; }
    if (k === K.YELLOW) { viewer.rot = (viewer.rot + 90) % 360; applyImage(); return; }
    if (k === K.GREEN || k === K.PLAY || k === K.PLAYPAUSE) {
      if (slideTimer) { stopSlides(); toast(T('slideshowOff')); } else { slideTimer = setInterval(function () { viewerStep(1); }, 5000); toast(T('slideshowOn')); }
      return;
    }
    if (viewer.zoom > 1) {
      var step = 200;
      if (k === K.LEFT) viewer.px += step; else if (k === K.RIGHT) viewer.px -= step; else if (k === K.UP) viewer.py += step; else if (k === K.DOWN) viewer.py -= step;
      applyImage(); return;
    }
    if (k === K.RIGHT || k === K.DOWN || k === K.CHDN) viewerStep(1);
    else if (k === K.LEFT || k === K.UP || k === K.CHUP) viewerStep(-1);
  }
  function seek(m, s) { try { m.currentTime = Math.max(0, Math.min((m.duration || 1e9) - 1, m.currentTime + s)); } catch (x) {} }
  // Holding Left or Right seeks further the longer it is held: 10 s, then 30 s, then 2 minutes per step.
  var held = { key: 0, at: 0, n: 0 };
  function seekHeld(m, k, dir) {
    var now = Date.now();
    if (held.key === k && now - held.at < 450) held.n++; else held.n = 0;
    held.key = k; held.at = now;
    var step = held.n < 6 ? 10 : held.n < 16 ? 30 : 120;
    seek(m, dir * step);
    var note = (dir > 0 ? '+' : '−') + (step < 60 ? step + ' s' : step / 60 + ' min');
    if (viewer && viewer.osd) { viewer.osdNote = note; viewer.osdNoteAt = now; showOsd(viewer); }
    else toast(note + ' · ' + clock(m.currentTime) + ' / ' + clock(m.duration));
  }
  // Red: the next audio track, where the TV's browser lets apps choose (videos with several languages).
  function nextAudio(m) {
    var at = m.audioTracks;
    if (!at || at.length === undefined) return toast(T('audioNone'));
    if (at.length < 2) return toast(T('audioOne'));
    var cur = 0;
    for (var i = 0; i < at.length; i++) if (at[i].enabled) cur = i;
    var next = (cur + 1) % at.length;
    for (var j = 0; j < at.length; j++) at[j].enabled = j === next;
    var tr = at[next];
    toast(T('audioTrack', { n: tr.label || tr.language || String(next + 1) }));
  }

  // Video and music: resume, Up next, and recovery when playback gets stuck or the TV pauses it by itself.
  function watchMedia(v, body) {
    var m = v.media, kind = v.kind;
    v.lastT = -1; v.sameFor = 0; v.retries = 0; v.userPaused = false;
    m.addEventListener('loadedmetadata', function () {
      if (v.resumeAt) { try { m.currentTime = v.resumeAt; } catch (e) {} v.resumeAt = 0; return; }
      if (v.started) return;
      v.started = true;
      var r = kind === 'video' && cfg.resume ? st.resume[refKey(v.ref)] : null;
      if (r && r.t > 30 && (!m.duration || r.t < m.duration - 30)) { try { m.currentTime = r.t; } catch (e) {} toast(T('resumeFrom', { t: clock(r.t) })); }
    }, false);
    m.addEventListener('ended', function () {
      if (viewer !== v) return;
      if (kind === 'audio') return viewerStep(1);
      saveResume(v.ref, v.e.name, m.duration, m.duration);
      startUpNext(v);
    }, false);
    m.addEventListener('pause', function () {
      // The TV sometimes pauses by itself (an input change, a notice). Go on unless the user paused.
      if (viewer !== v || v.userPaused || m.ended) return;
      setTimeout(function () { if (viewer === v && m.paused && !v.userPaused && !m.ended && !v.upNext) { try { m.play(); } catch (e) {} } }, 1500);
    }, false);
    if (kind === 'audio') m.addEventListener('timeupdate', function () { var p = body.querySelector('.audiopos'); if (p) p.textContent = clock(m.currentTime) + ' / ' + clock(m.duration); }, false);
    if (v.osd) {
      m.addEventListener('timeupdate', function () { if (/ osdon/.test($('viewer').className)) paintOsd(v); }, false);
      m.addEventListener('pause', function () { if (viewer === v) showOsd(v); }, false);
      m.addEventListener('play', function () { if (viewer === v) showOsd(v, 2500); }, false);
    }
    v.watch = setInterval(function () {
      if (viewer !== v) return stopWatch(v);
      v.ticks = (v.ticks || 0) + 1;
      if (kind === 'video' && m.currentTime > 0 && v.ticks % 5 === 0) saveResume(v.ref, v.e.name, m.currentTime, m.duration);
      if (m.paused || m.ended || v.upNext) { v.sameFor = 0; v.lastT = m.currentTime; return; }
      if (m.currentTime === v.lastT) v.sameFor += 2; else { v.sameFor = 0; v.retries = 0; }
      v.lastT = m.currentTime;
      if (v.sameFor < 12) return;
      // No progress for 12 seconds: load the video again where it was, twice at most.
      v.sameFor = 0;
      if (v.retries >= 2) { toast(T('stuckFail'), true); v.retries = 0; return; }
      v.retries++;
      toast(T('stuckRetry'));
      v.resumeAt = m.currentTime;
      var src = v.url;
      try { m.src = ''; m.load(); m.src = src; m.load(); m.play(); } catch (e) {}
    }, 2000);
  }
  function stopWatch(v) { if (v && v.watch) { clearInterval(v.watch); v.watch = null; } cancelUpNext(); }
  // Up next: when a video ends, the next video in the folder starts after a 10-second countdown.
  function nextVideo() {
    if (st.mode !== 'dir') return -1;
    for (var i = st.fi + 1; i < st.list.length; i++) if (!st.list[i].dir && C.kindOf(st.list[i].name) === 'video') return i;
    return -1;
  }
  function startUpNext(v) {
    var i = nextVideo();
    if (i < 0) return;
    var e = st.list[i], left = 10, box = document.createElement('div');
    box.className = 'upnext';
    $('viewer').appendChild(box);
    function paint() { box.innerHTML = '<b>' + esc(T('upNext', { s: left, n: e.name })) + '</b><small>' + esc(T('upNextHint')) + '</small>'; }
    paint();
    v.upNext = i; v.upNextBox = box;
    v.upNextTimer = setInterval(function () {
      if (viewer !== v) return cancelUpNext();
      left--;
      if (left <= 0) { var nx = v.upNext; cancelUpNext(); playNext(nx); return; }
      paint();
    }, 1000);
  }
  function cancelUpNext() {
    var v = viewer;
    if (!v || v.upNext === undefined || v.upNext === null) return;
    clearInterval(v.upNextTimer);
    if (v.upNextBox && v.upNextBox.parentNode) v.upNextBox.parentNode.removeChild(v.upNextBox);
    v.upNext = null; v.upNextBox = null;
  }
  function playNext(i) {
    if (i === null || i === undefined || !st.list[i]) return;
    stopWatch(viewer);
    st.fi = i; fixScroll(); safe(renderList);
    openViewer(st.list[i], refFor(st.list[i]), 'video');
  }
  function toggleSubs(m) {
    var tr = m.textTracks;
    if (!tr || !tr.length) return;
    var cur = -1;
    for (var i = 0; i < tr.length; i++) if (tr[i].mode === 'showing') cur = i;
    for (var j = 0; j < tr.length; j++) tr[j].mode = 'disabled';
    var next = cur + 1 < tr.length ? cur + 1 : -1;
    if (next >= 0) { tr[next].mode = 'showing'; toast(T('subsOn', { n: tr[next].label || next + 1 })); } else toast(T('subsOff'));
  }

  // ---------- text editor ----------
  var editor = null;
  // ref: { path } on the TV or { net: { id, path } } on a server.
  function openEditor(ref) {
    if (typeof ref === 'string') ref = { path: ref };
    var file = ref.net ? ref.net.path : ref.path;
    call('readText', ref.net ? { net: ref.net } : { path: ref.path }, function (r) {
      if (!r.returnValue) return toast(r.errorCode === 'TOO_LARGE' ? T('tooLargeEdit') : r.errorCode === 'BINARY' ? T('binary') : errText(r), true);
      addRecent(ref);
      var v = $('viewer');
      v.className = 'show';
      v.innerHTML = '<div class="vhead">' + esc(T('editTitle', { n: C.base(file) })) + '<small>' + esc(T('editHelp')) + '</small></div><div class="vbody"><textarea id="edit" spellcheck="false"></textarea></div>' +
        (!r.utf8 ? '<div class="vnote">' + esc(T('readOnlyEnc')) + '</div>' : '');
      var ta = $('edit');
      ta.value = r.text;
      editor = { file: file, ref: ref, ta: ta, orig: r.text };
      try { ta.focus(); ta.setSelectionRange(0, 0); ta.scrollTop = 0; } catch (e) {}
    });
  }
  function closeEditor() { editor = null; $('viewer').className = ''; $('viewer').innerHTML = ''; safe(renderAll); }
  function saveEditor(cb) {
    var ed = editor;
    call('writeText', ed.ref.net ? { net: ed.ref.net, text: ed.ta.value } : { path: ed.ref.path, text: ed.ta.value }, function (r) {
      if (!r.returnValue) return toast(errText(r), true);
      ed.orig = ed.ta.value; toast(T('saved'));
      if (cb) cb();
    });
  }
  function editorKey(ev) {
    var k = ev.keyCode;
    if (k === K.GREEN) { saveEditor(); ev.preventDefault(); return; }
    if (k === K.BACK || k === K.ESC) {
      ev.preventDefault();
      if (editor.ta.value === editor.orig) return closeEditor();
      showModal({ title: T('unsaved', { n: C.base(editor.file) }), items: [
        { label: T('save'), cls: 'primary', ok: function () { saveEditor(closeEditor); } },
        { label: T('discard'), cls: 'danger', ok: closeEditor },
        { label: T('cancel'), ok: function () { try { editor.ta.focus(); } catch (e) {} } }
      ], onBack: function () { try { editor.ta.focus(); } catch (e) {} } });
    }
    // Every other key edits the text.
  }

  // ---------- settings, help, about ----------
  function openSettings() {
    var onoff = [[false, T('off')], [true, T('on')]];
    function set(k) { return function (v) { cfg[k] = v; saveCfg(); if (k === 'hidden' && st.mode === 'dir') { arrange(); } safe(renderAll); }; }
    showModal({ title: T('setTitle'), wide: true, items: [
      { choices: onoff, value: cfg.useTrash ? 1 : 0, label: T('setTrash'), change: set('useTrash') },
      { choices: onoff, value: cfg.counts ? 1 : 0, label: T('setCounts'), change: set('counts') },
      { choices: onoff, value: cfg.thumbs ? 1 : 0, label: T('setThumbs'), change: set('thumbs') },
      { choices: onoff, value: cfg.extractToFolder ? 1 : 0, label: T('setExtract'), change: set('extractToFolder') },
      { choices: onoff, value: cfg.hidden ? 1 : 0, label: T('hidden'), change: set('hidden') },
      { choices: [['dark', T('dark')], ['light', T('light')]], value: cfg.theme === 'light' ? 1 : 0, label: T('setTheme'), change: set('theme') },
      { choices: onoff, value: cfg.details ? 1 : 0, label: T('setDetails'), change: set('details') },
      { choices: onoff, value: cfg.collage ? 1 : 0, label: T('setCollage'), change: set('collage') },
      { choices: onoff, value: cfg.resume ? 1 : 0, label: T('setResume'), change: set('resume') },
      { choices: onoff, value: cfg.sounds ? 1 : 0, label: T('setSounds'), change: set('sounds') },
      { label: T('setTour'), cls: 'sep', ok: function () { startTour(); } },
      { label: T('setLog'), ok: showLog },
      { label: T('setAbout'), ok: openAbout },
      { label: T('setReset'), cls: 'danger', ok: function () { store.set('cfg', {}); loadCfg(); toast(T('resetDone')); if (st.mode === 'dir') arrange(); safe(renderAll); } },
      { label: T('close'), cls: 'primary', ok: function () {} }
    ] });
  }
  function openHelp() {
    var rows = T('keys').map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('');
    showModal({ title: T('helpTitle'), wide: true, text: '<table class="props keys">' + rows + '</table>', items: [
      { label: T('setTour'), ok: function () { startTour(); } },
      { label: T('setLog'), ok: showLog },
      { label: T('close'), cls: 'primary', ok: function () {} }
    ], idx: 2 });
  }
  function openAbout() {
    var i = st.info || { sevenZip: {} };
    var text = esc('Pouch ' + VERSION + ' · file manager and archive viewer for LG webOS TVs.') + '<div class="ver">' +
      esc('Service on Node.js ' + (i.node || '?') + ' (' + (i.arch || '?') + '), ' + (i.root ? 'running as root' : 'running without root') + '. Archives by 7-Zip ' + ((i.sevenZip && i.sevenZip.version) || '?') + ' (GNU LGPL). Inspired by Fluffy for Android TV.') + '</div>';
    showModal({ title: T('about'), wide: true, text: text, items: [{ label: T('close'), cls: 'primary', ok: function () {} }] });
  }
  function showLog() {
    call('log', {}, function (r) {
      var v = $('viewer');
      v.className = 'show'; v.innerHTML = '<div class="vhead">' + esc(r.file || 'log') + '</div><div class="vbody"><pre></pre></div>';
      v.querySelector('pre').textContent = r.log || '';
      viewer = { kind: 'text', e: {}, pre: v.querySelector('pre') };
      viewer.pre.scrollTop = 1e9;
    });
  }

  // ---------- first-launch tour ----------
  var tour = null;
  var TOUR_TARGET = [null, 'side', 'main', 'tool:menu', 'tool:select', 'main', 'tool:tasks', 'side:share', 'side:netAdd', 'side:help'];
  function startTour() {
    closeModal(true); closeViewer();
    st.zone = 'list'; safe(renderAll);
    tour = { i: 0, btn: 1 };
    $('tour').className = 'show';
    renderTour();
  }
  function rectOf(target) {
    if (st.zone === 'side') { st.zone = 'list'; renderSide(); }
    if (!target) return null;
    var el = null, parts = target.split(':');
    if (parts[0] === 'side' && parts[1]) {
      // Scroll the side panel to the item (as if it had the focus) so the highlight can show it.
      var its = sideItems();
      for (var i = 0; i < its.length; i++) if (its[i].key === parts[1]) { st.zone = 'side'; st.sideIdx = i; renderSide(); el = document.querySelector('#sidein .sitem[data-i="' + i + '"]'); break; }
    } else if (parts[0] === 'tool') el = document.querySelector('#tools .tool[data-tool="' + parts[1] + '"]');
    else el = $(parts[0]);
    if (!el || !el.getBoundingClientRect) return null;
    var r = el.getBoundingClientRect();
    return { left: r.left - 8, top: r.top - 8, width: r.width + 16, height: r.height + 16 };
  }
  function renderTour() {
    var steps = T('tour'), s = steps[tour.i], r = rectOf(TOUR_TARGET[tour.i]), spot = $('tourspot'), box = $('tourbox');
    var last = tour.i === steps.length - 1;
    if (r) { spot.style.display = 'block'; spot.style.left = r.left + 'px'; spot.style.top = r.top + 'px'; spot.style.width = r.width + 'px'; spot.style.height = r.height + 'px'; }
    else { spot.style.display = 'block'; spot.style.left = '960px'; spot.style.top = '540px'; spot.style.width = '0px'; spot.style.height = '0px'; }
    // The box is 844 px wide with its padding: keep it on screen and off the highlighted part.
    var BOXW = 844, bx = 538, by = 300;
    if (r) {
      if (r.top + r.height < 200) {
        // A button in the top bar: the box goes under it.
        by = r.top + r.height + 30;
        bx = Math.max(40, Math.min(1920 - BOXW - 40, r.left + r.width / 2 - BOXW / 2));
      } else {
        if (r.left + r.width / 2 < 960) bx = Math.min(1920 - BOXW - 40, r.left + r.width + 40);
        else bx = Math.max(40, r.left - BOXW - 40);
        by = Math.max(60, Math.min(1080 - 440, r.top + (r.height > 500 ? 120 : 0)));
      }
      if (r.width > 1200) { bx = 538; by = 600; }
    }
    box.style.left = bx + 'px'; box.style.top = by + 'px';
    var pips = ''; for (var i = 0; i < steps.length; i++) pips += '<i class="' + (i === tour.i ? 'on' : '') + '"></i>';
    var btns = [['skip', T('tourSkip')], ['next', last ? T('tourDone') : T('next')]];
    if (tour.i > 0) btns.splice(1, 0, ['back', T('back')]);
    if (tour.btn >= btns.length) tour.btn = btns.length - 1;
    tour.btns = btns;
    box.innerHTML = '<div class="step">' + esc(T('tourStep', { i: tour.i + 1, n: steps.length })) + '</div><h2>' + esc(s[0]) + '</h2><p>' + esc(s[1]) + '</p>' +
      btns.map(function (b, j) { return '<span class="tbtn' + (j === tour.btn ? ' focus' : '') + '" data-b="' + b[0] + '">' + esc(b[1]) + '</span>'; }).join('') + '<span class="pips">' + pips + '</span>';
    var nodes = box.querySelectorAll('.tbtn');
    for (var n = 0; n < nodes.length; n++) (function (node) { node.onclick = function () { tourDo(node.getAttribute('data-b')); }; })(nodes[n]);
  }
  function tourDo(b) {
    var steps = T('tour');
    if (b === 'skip' || (b === 'next' && tour.i === steps.length - 1)) return endTour();
    tour.i = Math.max(0, Math.min(steps.length - 1, tour.i + (b === 'back' ? -1 : 1)));
    tour.btn = tour.i === 0 ? 1 : 2;
    renderTour();
  }
  function endTour() {
    tour = null; $('tour').className = ''; store.set('tourDone', VERSION);
    st.zone = 'list'; safe(renderAll);
  }
  function tourKey(k) {
    if (k === K.BACK || k === K.ESC) return endTour();
    if (k === K.LEFT) { tour.btn = Math.max(0, tour.btn - 1); return renderTour(); }
    if (k === K.RIGHT) { tour.btn = Math.min(tour.btns.length - 1, tour.btn + 1); return renderTour(); }
    if (k === K.OK) return tourDo(tour.btns[tour.btn][0]);
  }

  // ---------- keys ----------
  function listKey(k) {
    var src = items(), n = src.length, grid = isGrid();
    if (k === K.UP) {
      if (grid ? st.fi < COLS : st.fi === 0) { st.zone = 'tool'; return safe(renderAll); }
      st.fi -= grid ? COLS : 1;
    } else if (k === K.DOWN) { if (st.fi + (grid ? COLS : 1) < n) st.fi += grid ? COLS : 1; else if (grid && Math.floor(st.fi / COLS) < Math.floor((n - 1) / COLS)) st.fi = n - 1; }
    else if (k === K.PGDN || k === K.CHDN) st.fi = Math.min(n - 1, st.fi + perPage());
    else if (k === K.PGUP || k === K.CHUP) st.fi = Math.max(0, st.fi - perPage());
    else if (k === K.LEFT) {
      if (grid && st.fi % COLS > 0) st.fi--;
      else { st.zone = 'side'; syncSide(); return safe(renderAll); }
    } else if (k === K.RIGHT) {
      if (grid && st.fi % COLS < COLS - 1 && st.fi < n - 1) st.fi++;
      else return actionMenu();
    } else if (k === K.OK) return openFocused();
    else return;
    if (st.fi < 0) st.fi = 0;
    fixScroll(); safe(renderList); safe(renderTop);
  }
  function syncSide() {
    var its = sideItems();
    for (var i = 0; i < its.length; i++) if (!its[i].head && sideActive(its[i])) { st.sideIdx = i; return; }
    if (!sideFocusable(its, st.sideIdx)) for (var j = 0; j < its.length; j++) if (sideFocusable(its, j)) { st.sideIdx = j; return; }
  }
  function sideKey(k) {
    var its = sideItems(), i = st.sideIdx;
    if (k === K.UP || k === K.DOWN) {
      var d = k === K.UP ? -1 : 1;
      do { i += d; } while (i >= 0 && i < its.length && !sideFocusable(its, i));
      if (i >= 0 && i < its.length) st.sideIdx = i;
    } else if (k === K.RIGHT) { st.zone = 'list'; return safe(renderAll); }
    else if (k === K.OK) return sideOk(st.sideIdx);
    else return;
    safe(renderSide);
  }
  function toolKey(k) {
    var n = toolList().length;
    if (k === K.LEFT) st.toolIdx = Math.max(0, st.toolIdx - 1);
    else if (k === K.RIGHT) st.toolIdx = Math.min(n - 1, st.toolIdx + 1);
    else if (k === K.DOWN) st.zone = 'list';
    else if (k === K.OK) return toolDo(toolList()[st.toolIdx][0]);
    else return;
    safe(renderAll);
  }
  function toolDo(name) {
    if (name === 'up') { if (!up()) { st.zone = 'side'; syncSide(); safe(renderAll); } }
    else if (name === 'select') { st.zone = 'list'; toggleSel(); }
    else if (name === 'menu') actionMenu();
    else if (name === 'view') toggleView();
    else openTasks();
  }
  function back() {
    if (st.zone === 'tool') { st.zone = 'list'; return safe(renderAll); }
    if (st.zone === 'list') {
      if (selCount()) { st.sel = {}; return safe(renderAll); }
      if (st.filter) return clearFilter();
      if (up()) return;
      st.zone = 'side'; syncSide(); return safe(renderAll);
    }
    confirmBox('Close Pouch?', '', T('yes'), function (y) { if (y) { try { window.close(); } catch (e) {} } });
  }

  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode;
    if (k >= K.LEFT && k <= K.DOWN) beep('move');
    else if (k === K.OK) beep('ok');
    else if (k === K.BACK || k === K.ESC) beep('back');
    var inInput = document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA');
    if (tour) { tourKey(k); ev.preventDefault(); return; }
    if (modal) {
      if (k === K.BACK || k === K.ESC || (k === K.BKSP && !inInput)) { var m = modal; closeModal(); if (m.onBack) m.onBack(); ev.preventDefault(); return; }
      if (k === K.UP) modalMove(-1);
      else if (k === K.DOWN) modalMove(1);
      else if ((k === K.LEFT || k === K.RIGHT) && !inInput) modalSide(k === K.LEFT ? -1 : 1);
      else if (k === K.OK) { if (inInput) modalMove(1); else modalOk(); }
      else return;
      ev.preventDefault(); return;
    }
    if (editor) return editorKey(ev);
    if (viewer) { viewerKey(k); ev.preventDefault(); return; }
    if (k === K.BACK || k === K.ESC || k === K.BKSP) { back(); ev.preventDefault(); return; }
    if (k === K.RED) { if (!up()) { st.zone = 'side'; syncSide(); safe(renderAll); } }
    else if (k === K.GREEN) openTasks();
    else if (k === K.YELLOW) { if (st.zone === 'list') toggleSel(); }
    else if (k === K.BLUE || k === K.INFO) actionMenu();
    else if (k === K.ZERO) toggleView();
    else if (st.zone === 'side') sideKey(k);
    else if (st.zone === 'tool') toolKey(k);
    else listKey(k);
    ev.preventDefault();
  }, false);

  // Pointer (Magic Remote): rows and tiles, the side panel, the top buttons.
  function attachPointer() {
    $('rows').onclick = function (ev) {
      var r = closest(ev.target, 'row') || closest(ev.target, 'tile'); if (!r) return;
      st.zone = 'list'; st.fi = +r.getAttribute('data-i'); safe(renderAll); openFocused();
    };
    $('rows').onmouseover = function (ev) {
      var r = closest(ev.target, 'row') || closest(ev.target, 'tile'); if (!r || modal || viewer || tour) return;
      var i = +r.getAttribute('data-i'); if (st.zone === 'list' && st.fi === i) return;
      st.zone = 'list'; st.fi = i; safe(renderList); safe(renderSide); safe(renderTop);
    };
    $('side').onclick = function (ev) { var r = closest(ev.target, 'sitem'); if (!r || !r.getAttribute('data-i')) return; st.zone = 'side'; st.sideIdx = +r.getAttribute('data-i'); safe(renderSide); sideOk(st.sideIdx); };
    $('tools').onclick = function (ev) { var r = closest(ev.target, 'tool'); if (r) toolDo(r.getAttribute('data-tool')); };
    $('list').onmousewheel = function (ev) {
      var n = items().length, step = isGrid() ? COLS : 3;
      st.top = Math.max(0, Math.min(Math.max(0, n - perPage()), st.top + (ev.wheelDelta < 0 ? step : -step)));
      if (isGrid()) st.top -= st.top % COLS;
      st.fi = Math.max(st.top, Math.min(st.fi, st.top + perPage() - 1));
      safe(renderList);
    };
  }

  // ---------- start ----------
  var started = false;
  function start() {
    if (started) return;
    started = true;
    attachPointer();
    safe(renderAll);
    call('status', {}, function (r) {
      if (!r.returnValue || !r.sevenZip) {
        st.error = T('noService', { e: r.errorText || r.errorCode || 'no answer' });
        safe(renderAll);
        return;
      }
      st.info = r;
      subscribe();
      loadServers();
      loadPlaces(function () {
        var last = store.get('last', null), first = null;
        st.places.forEach(function (p) { if (!first && p.kind === 'usb') first = p; });
        if (!first) first = st.places[0];
        var lastPlace = last ? placeFor(last) : null;
        if (lastPlace && lastPlace.kind !== 'root') { st.place = lastPlace; go({ path: last }); }
        else if (first) { st.place = first; go({ path: first.path }); }
        safe(renderAll);
        if (store.get('tourDone', '') === '') setTimeout(startTour, 600);
      });
    });
    // Drives come and go: look again every few seconds.
    setInterval(function () { loadPlaces(); }, 6000);
    document.addEventListener('webOSRelaunch', function () { loadPlaces(); }, false);
    setInterval(function () { if (st.loc && !st.loc.arc && st.mode === 'dir' && !st.error) store.set('last', st.loc.path); }, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, false); else start();
  window.__pouch = { st: st, cfg: cfg, go: go, taskState: function () { return { last: lastStates, mine: mine, ended: ended, watch: keys(taskWatch) }; }, startTour: startTour, tour: function () { return tour; }, viewer: function () { return viewer; }, saveResume: saveResume };
})();
