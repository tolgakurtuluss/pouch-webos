// Pouch for LG webOS TVs: the TV app. Talks to com.tk.pouch.service over Luna.
// Plain ES5 for Chromium 38 (webOS 3): no let/const, arrows, classes, Promise-only APIs or fetch.
(function () {
  'use strict';
  var VERSION = '0.1.1';
  var SVC = 'luna://com.tk.pouch.service/';
  var K = { OK: 13, BACK: 461, ESC: 27, BKSP: 8, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    PGUP: 33, PGDN: 34, CHUP: 427, CHDN: 428, PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, FF: 417, RW: 412, STOP: 413, INFO: 457 };
  var ROW_H = 66, VISIBLE = 12;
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
      if (cb) cb(o);
    };
    b.call(method.indexOf('luna://') === 0 ? method : SVC + method, JSON.stringify(params || {}));
  }

  // ---------- state ----------
  var store = {
    get: function (k, d) { try { var v = JSON.parse(localStorage.getItem('pouch.' + k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('pouch.' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var view = { sort: store.get('sort', 'name'), desc: store.get('desc', false), foldersFirst: store.get('foldersFirst', true), hidden: store.get('hidden', false) };
  var st = {
    info: null, places: [], place: null,
    loc: null,           // { path } or { path, arc: { file, inner, password, meta } }
    entries: [], list: [], fi: 0, top: 0, sel: {},
    mode: 'dir',          // dir | search
    search: null,         // { root, q, results, truncated }
    clip: null,           // { mode: copy|cut|extract, items, archive, base, password }
    zone: 'list', sideIdx: 0, toolIdx: 0,
    tasks: [], memo: {}, loading: false, error: ''
  };

  // ---------- DOM helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function cnt(n) { return n === 1 ? T('item') : T('items', { n: n }); }
  function errText(r) {
    var code = r && r.errorCode;
    if (code && T.has('e' + code)) return T('e' + code);
    return (r && r.errorText) || 'error';
  }

  var ICONS = {
    folder: '<svg viewBox="0 0 48 48"><path d="M4 12a4 4 0 0 1 4-4h11l5 5h16a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#f4b740"/><path d="M4 18h40v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#ffcd5a"/></svg>',
    archive: '<svg viewBox="0 0 48 48"><rect x="8" y="5" width="32" height="38" rx="4" fill="#a77bf3"/><path d="M22 5h4v4h-4zM26 9h4v4h-4zM22 13h4v4h-4zM26 17h4v4h-4z" fill="#e9dcff"/><rect x="21" y="23" width="10" height="9" rx="2" fill="#e9dcff"/><rect x="24" y="26" width="4" height="3" fill="#a77bf3"/></svg>',
    image: '<svg viewBox="0 0 48 48"><rect x="6" y="8" width="36" height="32" rx="4" fill="#38b2ac"/><circle cx="17" cy="18" r="4" fill="#e6fffa"/><path d="M10 36l10-11 7 7 5-5 6 9z" fill="#e6fffa"/></svg>',
    video: '<svg viewBox="0 0 48 48"><rect x="6" y="9" width="36" height="30" rx="4" fill="#e85d75"/><path d="M20 17l12 7-12 7z" fill="#fff"/></svg>',
    audio: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#f08c3a"/><path d="M21 14v14.5a5 5 0 1 0 3 4.5V19h7v-5z" fill="#fff"/></svg>',
    text: '<svg viewBox="0 0 48 48"><path d="M11 5h18l9 9v29H11z" fill="#5b8def"/><path d="M29 5v9h9" fill="#a9c4ff"/><path d="M16 22h16M16 28h16M16 34h10" stroke="#fff" stroke-width="3"/></svg>',
    file: '<svg viewBox="0 0 48 48"><path d="M11 5h18l9 9v29H11z" fill="#8a94a6"/><path d="M29 5v9h9" fill="#c6cdd8"/></svg>',
    usb: '<svg viewBox="0 0 48 48"><rect x="15" y="4" width="18" height="12" rx="2" fill="#c6cdd8"/><rect x="11" y="15" width="26" height="29" rx="5" fill="#5b8def"/><path d="M19 8h3v4h-3zM26 8h3v4h-3z" fill="#5b6b82"/></svg>',
    internal: '<svg viewBox="0 0 48 48"><rect x="5" y="10" width="38" height="24" rx="3" fill="#38b2ac"/><rect x="18" y="36" width="12" height="4" fill="#38b2ac"/></svg>',
    developer: '<svg viewBox="0 0 48 48"><rect x="5" y="9" width="38" height="30" rx="4" fill="#8a94a6"/><path d="M14 20l6 4-6 4M24 30h10" stroke="#fff" stroke-width="3" fill="none"/></svg>',
    root: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#e85d75"/><path d="M24 12v14M18 32h12" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>',
    tasks: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#3fb950"/><path d="M16 24l6 6 11-12" stroke="#fff" stroke-width="4" fill="none"/></svg>',
    search: '<svg viewBox="0 0 48 48"><circle cx="21" cy="21" r="11" stroke="#a9c4ff" stroke-width="5" fill="none"/><path d="M29 29l10 10" stroke="#a9c4ff" stroke-width="5" stroke-linecap="round"/></svg>',
    about: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#5b8def"/><path d="M24 22v12" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="15" r="2.5" fill="#fff"/></svg>'
  };
  function iconFor(e, inArchive) {
    var k = C.kindOf(e.name, e.dir);
    if (k === 'archive' && inArchive) k = 'file';
    return ICONS[k] || ICONS.file;
  }

  // ---------- toast ----------
  var toastTimer = null;
  function toast(msg, bad) {
    var t = $('toast');
    t.textContent = msg; t.className = bad ? 'show bad' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, bad ? 6000 : 3500);
  }

  // ---------- places / sidebar ----------
  function placeLabel(p) {
    if (p.kind === 'usb') return p.label && !/^USB \d+$/.test(p.label) ? p.label : T('usb') + (p.label ? ' ' + p.label.replace(/^USB /, '') : '');
    return T(p.kind);
  }
  function sideItems() {
    var items = st.places.map(function (p) { return { type: 'place', place: p }; });
    items.push({ type: 'tasks' }, { type: 'search' }, { type: 'about' });
    return items;
  }
  function renderSide() {
    var box = $('side'), items = sideItems(), html = '<div class="sidehead">' + esc(T('places')) + '</div>';
    items.forEach(function (it, i) {
      var cls = 'sitem' + (st.zone === 'side' && st.sideIdx === i ? ' focus' : '');
      var label, sub = '', icon;
      if (it.type === 'place') {
        var p = it.place;
        if (st.place && st.place.path === p.path && st.mode === 'dir') cls += ' active';
        label = placeLabel(p); icon = ICONS[p.kind] || ICONS.usb;
        sub = p.total ? T('free', { f: C.size(p.free), t: C.size(p.total) }) : p.path;
        if (i === st.places.length - 1) cls += ' last';
      } else if (it.type === 'tasks') {
        var running = st.tasks.filter(function (x) { return x.state === 'running' || x.state === 'queued'; }).length;
        label = T('tasks') + (running ? ' (' + running + ')' : ''); icon = ICONS.tasks;
      } else if (it.type === 'search') { label = T('search'); icon = ICONS.search; if (st.mode === 'search') cls += ' active'; }
      else { label = T('about'); icon = ICONS.about; }
      html += '<div class="' + cls + '" data-i="' + i + '"><span class="ico">' + icon + '</span><span class="stext"><b>' + esc(label) + '</b>' +
        (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></div>';
    });
    box.innerHTML = html;
  }
  function sideOk(i) {
    var it = sideItems()[i];
    if (!it) return;
    if (it.type === 'place') { st.place = it.place; st.mode = 'dir'; go({ path: it.place.path }); focusZone('list'); }
    else if (it.type === 'tasks') openTasks();
    else if (it.type === 'search') askSearch();
    else openAbout();
  }
  function loadPlaces(cb) {
    call('places', {}, function (r) {
      if (r.returnValue) {
        var old = st.places.map(function (p) { return p.path; }).join('|');
        st.places = r.places || [];
        if (st.place) for (var i = 0; i < st.places.length; i++) if (st.places[i].path === st.place.path) st.place = st.places[i];
        if (old !== st.places.map(function (p) { return p.path; }).join('|') || st.zone === 'side') renderSide();
      }
      if (cb) cb(r);
    });
  }
  function placeFor(path) {
    var best = null;
    st.places.forEach(function (p) {
      if (path === p.path || path.indexOf(p.path === '/' ? '/' : p.path + '/') === 0) { if (!best || p.path.length > best.path.length) best = p; }
    });
    return best;
  }

  // ---------- listing ----------
  function memoKey() { return st.loc ? C.locKey(st.loc) : ''; }
  function rememberFocus() {
    if (!st.loc || st.mode !== 'dir') return;
    var cur = st.list[st.fi];
    st.memo[memoKey()] = { name: cur ? cur.name : '', top: st.top };
  }

  // Opens a location. loc: { path } or { path, arc: { file, inner, password } }. focusName puts focus on an entry.
  function go(loc, focusName) {
    rememberFocus();
    var seqNo = ++go.seq;
    st.mode = 'dir'; st.search = null;
    st.loc = loc; st.sel = {}; st.loading = true; st.error = '';
    if (!loc.arc) st.place = placeFor(loc.path) || st.place;
    safe(renderAll);
    var params = loc.arc ? { path: loc.arc.file, archive: true, inner: loc.arc.inner || '', password: loc.arc.password || '' } : { path: loc.path };
    var timer = setTimeout(function () { if (seqNo === go.seq && st.loading) safe(renderList); }, 300);
    // No answer at all (service stopped or stuck): say so instead of showing "Loading" for ever.
    var noAnswer = setTimeout(function () {
      if (seqNo !== go.seq || !st.loading) return;
      st.loading = false; st.error = T('noAnswer'); safe(renderAll);
    }, loc.arc ? 120000 : 20000);
    call('list', params, function (r) {
      clearTimeout(timer); clearTimeout(noAnswer);
      if (seqNo !== go.seq) return;
      st.loading = false;
      if (!r.returnValue) {
        if (loc.arc && r.errorCode === 'BAD_PASSWORD') {
          return askPassword(C.base(loc.arc.file), !!loc.arc.password, function (pw) {
            if (pw === null) { st.loading = false; return up(); }
            loc.arc.password = pw; go(loc, focusName);
          });
        }
        st.entries = []; st.list = []; st.error = (loc.arc ? T('eNOT_ARCHIVE') + ' (' + errText(r) + ')' : T('noAccess') + ' (' + errText(r) + ')');
        if (r.errorCode === 'ENOENT' && !loc.arc) st.error = T('notFound');
        renderAll();
        return;
      }
      if (loc.arc) loc.arc.meta = r.archive || null;
      st.entries = r.entries || [];
      arrange();
      var memo = st.memo[memoKey()];
      var want = focusName || (memo && memo.name);
      st.fi = 0; st.top = memo ? memo.top : 0;
      if (want) for (var i = 0; i < st.list.length; i++) if (st.list[i].name === want) { st.fi = i; break; }
      fixScroll();
      renderAll();
      if (loc.arc && r.archive && r.archive.unsafe) toast(T('unsafe', { n: r.archive.unsafe }), true);
    });
  }
  go.seq = 0;

  function arrange() { st.list = C.arrange(st.entries, view); if (st.fi >= st.list.length) st.fi = Math.max(0, st.list.length - 1); }
  function reload(keepName) {
    if (!st.loc || st.mode !== 'dir') return;
    var cur = st.list[st.fi];
    var memoTop = st.top;
    go(st.loc, keepName || (cur && cur.name));
    st.top = memoTop;
  }

  function up() {
    if (st.mode === 'search') { st.mode = 'dir'; st.search = null; renderAll(); return true; }
    if (!st.loc) return false;
    if (st.loc.arc) {
      var a = st.loc.arc;
      if (a.inner) { var pi = C.parent(a.inner); go({ path: a.file, arc: { file: a.file, inner: pi, password: a.password } }, C.base(a.inner)); }
      else go({ path: C.parent(a.file) }, C.base(a.file));
      return true;
    }
    var root = st.place ? st.place.path : '/';
    if (st.loc.path === root || st.loc.path === '/') return false;
    go({ path: C.parent(st.loc.path) }, C.base(st.loc.path));
    return true;
  }

  function fixScroll() {
    var n = st.list.length;
    if (st.fi < st.top) st.top = st.fi;
    if (st.fi >= st.top + VISIBLE) st.top = st.fi - VISIBLE + 1;
    st.top = Math.max(0, Math.min(st.top, Math.max(0, n - VISIBLE)));
  }

  function currentItems() {
    // Selected entries, or the focused one when nothing is selected.
    var names = Object.keys(st.sel).filter(function (k) { return st.sel[k]; });
    var src = st.mode === 'search' ? (st.search ? st.search.results : []) : st.list;
    if (names.length) return src.filter(function (e) { return st.sel[selKey(e)]; });
    var f = src[st.fi];
    return f ? [f] : [];
  }
  function selKey(e) { return st.mode === 'search' ? e.parent + '/' + e.name : e.name; }
  function absOf(e) {
    if (st.mode === 'search') return C.join(e.parent, e.name);
    if (st.loc.arc) return C.join(st.loc.arc.inner || '', e.name);
    return C.join(st.loc.path, e.name);
  }

  // ---------- render ----------
  function renderAll() { renderSide(); renderTop(); renderList(); renderBar(); }
  // Runs fn and shows any error on screen, so one bad value never leaves the app stuck.
  function safe(fn) {
    try { fn(); } catch (e) { showError(e); }
  }
  function showError(e) {
    var msg = (e && e.message) || String(e);
    try { toast(T('appError', { e: msg }), true); } catch (x) {}
    try { if (window.console) console.error(e); } catch (x) {}
  }
  window.onerror = function (msg, src, line) { showError((msg || 'error') + (line ? ' (' + String(src || '').split('/').pop() + ':' + line + ')' : '')); };

  function renderTop() {
    var crumb = '';
    if (st.mode === 'search' && st.search) crumb = '<span class="seg">' + esc(T('search')) + ': “' + esc(st.search.q) + '”</span><span class="sep">›</span><span class="seg dim">' + esc(st.search.root) + '</span>';
    else if (st.loc) {
      var parts = C.crumbs(st.loc, st.place ? st.place.path : '/', st.place ? placeLabel(st.place) : '/');
      if (parts.length > 5) parts = [parts[0], { label: '…' }].concat(parts.slice(-3));
      crumb = parts.map(function (p, i) { return '<span class="seg' + (i === parts.length - 1 ? ' last' : '') + '">' + esc(p.label) + '</span>'; }).join('<span class="sep">›</span>');
    }
    $('crumb').innerHTML = crumb;
    var tools = [['up', T('up'), 'red'], ['select', T('select'), 'yellow'], ['menu', T('menu'), 'blue'], ['tasks', T('tasks'), 'green']];
    $('tools').innerHTML = tools.map(function (t, i) {
      return '<span class="tool' + (st.zone === 'tool' && st.toolIdx === i ? ' focus' : '') + '" data-tool="' + t[0] + '"><i class="dot ' + t[2] + '"></i>' + esc(t[1]) + '</span>';
    }).join('');
    var badge = '';
    if (st.info && st.info.root) badge = '<span class="badge root">' + esc(T('rootOn')) + '</span>';
    $('badges').innerHTML = badge;
    $('cols').innerHTML = '<span class="c1">' + esc(T('size')) + '</span><span class="c2">' + esc(T('modified')) + '</span>';
  }

  function renderList() {
    var rows = $('rows'), head = $('listinfo'), src, inArc = !!(st.loc && st.loc.arc);
    if (st.mode === 'search') src = st.search ? st.search.results : [];
    else src = st.list;
    var info = '';
    if (st.mode === 'search') info = st.search && st.search.busy ? T('searching') : T('results', { n: src.length }) + (st.search && st.search.truncated ? ' · ' + T('truncated') : '');
    else if (st.loading) info = inArc ? T('opening') : T('loading');
    else if (!st.error) {
      info = cnt(src.length);
      if (inArc && st.loc.arc.meta) info += ' · ' + T('archiveInfo', { n: st.loc.arc.meta.count }) + (st.loc.arc.meta.encrypted ? ' · ' + T('encInfo') : '') + ' · ' + C.size(st.loc.arc.meta.size);
    }
    var nsel = Object.keys(st.sel).filter(function (k) { return st.sel[k]; }).length;
    if (nsel) info += ' · ' + T('selected', { n: nsel });
    head.textContent = info;
    if (st.loading && !src.length) { rows.innerHTML = '<div class="msg">' + esc(info) + '</div>'; return; }
    if (st.error) { rows.innerHTML = '<div class="msg bad">' + esc(st.error) + '</div>'; return; }
    if (!src.length) { rows.innerHTML = '<div class="msg">' + esc(st.mode === 'search' ? (st.search && st.search.busy ? T('searching') : T('noResults')) : T('empty')) + '</div>'; return; }
    var html = '';
    for (var i = st.top; i < Math.min(src.length, st.top + VISIBLE); i++) {
      var e = src[i], focus = st.zone === 'list' && i === st.fi, sel = st.sel[selKey(e)];
      var sub = st.mode === 'search' ? '<small>' + esc(T('inFolder', { p: e.parent })) + '</small>' : '';
      html += '<div class="row' + (focus ? ' focus' : '') + (sel ? ' sel' : '') + (e.broken ? ' broken' : '') + '" data-i="' + i + '">' +
        '<span class="chk">' + (sel ? '✓' : '') + '</span><span class="ico">' + iconFor(e, inArc) + '</span>' +
        '<span class="nm">' + esc(e.name) + (e.link ? ' <em>↪</em>' : '') + (e.enc ? ' <em>🔒</em>' : '') + sub + '</span>' +
        '<span class="sz">' + (e.dir ? '' : esc(C.size(e.size))) + '</span><span class="dt">' + esc(C.date(e.mtime)) + '</span></div>';
    }
    rows.innerHTML = html;
    var bar = $('scroll'), n = src.length;
    if (n > VISIBLE) {
      bar.style.display = 'block';
      var h = Math.max(40, Math.round(800 * VISIBLE / n));
      bar.style.height = h + 'px';
      bar.style.top = (70 + Math.round((800 - h) * st.top / Math.max(1, n - VISIBLE))) + 'px';
    } else bar.style.display = 'none';
  }

  function renderBar() {
    var txt = '';
    if (st.clip) txt = T(st.clip.mode === 'copy' ? 'clipCopy' : st.clip.mode === 'cut' ? 'clipCut' : 'clipExtract', { n: st.clip.count });
    else if (st.info && !st.info.sevenZip.ok) txt = T('noSeven');
    else if (st.info && !st.info.root) txt = T('limited');
    else txt = T('help');
    var running = st.tasks.filter(function (x) { return x.state === 'running'; })[0];
    var task = running ? '<span class="tbar"><b>' + esc(taskTitle(running)) + '</b> ' + running.pct + '%<i style="width:' + running.pct + '%"></i></span>' : '';
    $('bar').innerHTML = '<span class="hint' + (st.clip ? ' clip' : '') + '">' + esc(txt) + '</span>' + task +
      '<span class="keys"><i class="dot red"></i>' + esc(T('keyRed')) + '<i class="dot green"></i>' + esc(T('keyGreen')) +
      '<i class="dot yellow"></i>' + esc(T('keyYellow')) + '<i class="dot blue"></i>' + esc(T('keyBlue')) + '</span>';
  }

  function focusZone(z) { st.zone = z; renderAll(); }

  // ---------- opening entries ----------
  function openFocused() {
    var src = st.mode === 'search' ? (st.search ? st.search.results : []) : st.list;
    var e = src[st.fi];
    if (!e) return;
    if (st.mode === 'search') {
      if (e.dir) { st.mode = 'dir'; go({ path: C.join(e.parent, e.name) }); return; }
      openFile(e, { path: C.join(e.parent, e.name) });
      return;
    }
    if (st.loc.arc) {
      var inner = C.join(st.loc.arc.inner || '', e.name);
      if (e.dir) return go({ path: st.loc.arc.file, arc: { file: st.loc.arc.file, inner: inner, password: st.loc.arc.password } });
      return openFile(e, { archive: st.loc.arc.file, inner: inner, password: st.loc.arc.password });
    }
    var full = C.join(st.loc.path, e.name);
    if (e.dir) return go({ path: full });
    if (C.kindOf(e.name) === 'archive') {
      if (st.info && !st.info.sevenZip.ok) return toast(T('noSeven'), true);
      return go({ path: full, arc: { file: full, inner: '', password: '' } });
    }
    openFile(e, { path: full });
  }

  function openFile(e, ref) {
    var kind = C.kindOf(e.name);
    if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text') return openViewer(e, ref, kind);
    if (kind === 'archive' && ref.archive) return openViewer(e, ref, 'file');
    actionMenu();
  }

  // ---------- modal framework ----------
  // A modal is a list of controls moved through with Up/Down. Each control: { html, ok, left, right, input }.
  var modal = null;
  function showModal(m) {
    closeModal(true);
    modal = m; m.idx = m.idx || 0;
    var box = $('modal');
    box.className = 'show' + (m.wide ? ' wide' : '');
    var html = '<div class="mbox"><div class="mtitle">' + esc(m.title || '') + '</div>' + (m.text ? '<div class="mtext">' + m.text + '</div>' : '') + '<div class="mitems">';
    m.items.forEach(function (it, i) {
      if (it.input) html += '<label class="mi field" data-i="' + i + '"><span>' + esc(it.label) + '</span><input id="mi' + i + '" type="' + (it.password ? 'password' : 'text') + '" value="' + esc(it.value || '') + '" autocomplete="off" spellcheck="false"></label>';
      else if (it.choices) html += '<div class="mi choice" data-i="' + i + '"><span>' + esc(it.label) + '</span><b id="mi' + i + '">' + esc(it.choices[it.value][1]) + '</b><i>‹ ›</i></div>';
      else html += '<div class="mi' + (it.cls ? ' ' + it.cls : '') + (it.disabled ? ' off' : '') + '" data-i="' + i + '">' + esc(it.label) + (it.hint ? '<small>' + esc(it.hint) + '</small>' : '') + '</div>';
    });
    html += '</div>' + (m.note ? '<div class="mnote">' + esc(m.note) + '</div>' : '') + '</div>';
    box.innerHTML = html;
    var nodes = box.querySelectorAll('.mi');
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        node.onclick = function () { modal.idx = +node.getAttribute('data-i'); modalFocus(); if (!m.items[modal.idx].input) modalOk(); };
        node.onmouseover = function () { if (modal) { modal.idx = +node.getAttribute('data-i'); modalFocus(true); } };
      })(nodes[i]);
    }
    while (m.items[m.idx] && m.items[m.idx].disabled) m.idx++;
    modalFocus();
  }
  function modalFocus(noInput) {
    var nodes = $('modal').querySelectorAll('.mi');
    for (var i = 0; i < nodes.length; i++) nodes[i].className = nodes[i].className.replace(/ ?focus/g, '') + (i === modal.idx ? ' focus' : '');
    var it = modal.items[modal.idx], inp = it && it.input ? $('mi' + modal.idx) : null;
    if (inp && !noInput) { try { inp.focus(); } catch (e) {} }
    else if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    var f = nodes[modal.idx];
    if (f && f.scrollIntoView && f.parentNode.scrollHeight > f.parentNode.clientHeight) f.scrollIntoView(false);
  }
  function modalValues() {
    var v = {};
    modal.items.forEach(function (it, i) { if (it.key) v[it.key] = it.input ? $('mi' + i).value : it.value; });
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
    if (!silent) renderAll();
  }

  function confirmBox(title, text, okLabel, cb, danger) {
    showModal({ title: title, text: esc(text), items: [
      { label: T('cancel'), ok: function () { cb(false); } },
      { label: okLabel || T('ok'), cls: danger ? 'danger' : 'primary', ok: function () { cb(true); } }
    ], idx: 0, onBack: function () { cb(false); } });
  }

  function promptBox(title, label, value, cb, opts) {
    opts = opts || {};
    showModal({ title: title, text: opts.text ? esc(opts.text) : '', items: [
      { input: true, label: label, value: value, key: 'v', password: !!opts.password },
      { label: T('ok'), cls: 'primary', ok: function (v) { cb(v.v); } },
      { label: T('cancel'), ok: function () { cb(null); } }
    ], onBack: function () { cb(null); } });
    // Select the name without its extension, like desktop file managers.
    var inp = $('mi0');
    if (inp && opts.selectStem && inp.setSelectionRange) { var s = C.stem(value); try { inp.setSelectionRange(0, s.length); } catch (e) {} }
  }

  function askPassword(name, wrong, cb) {
    promptBox(T('pwTitle'), T('password'), '', function (v) { cb(v === null ? null : v); }, { password: true, text: (wrong ? T('pwWrong') + '. ' : '') + T('pwText', { n: name }) });
  }

  // ---------- actions ----------
  function actionMenu() {
    if (st.mode === 'dir' && st.loading) return;
    var items = currentItems(), n = items.length, inArc = !!(st.loc && st.loc.arc && st.mode === 'dir');
    var f = items.length === 1 ? items[0] : null;
    var selCount = Object.keys(st.sel).filter(function (k) { return st.sel[k]; }).length;
    var canWrite = st.mode === 'dir' && !inArc && st.loc && !st.error;
    var list = [];
    var title = n === 1 ? f.name : cnt(n);
    if (f && selCount === 0) list.push({ label: f.dir ? T('open') : T('view'), ok: openFocused });
    if (n) list.push({ label: T('toggleSel'), ok: toggleSel });
    if (st.mode === 'dir' && st.list.length) list.push({ label: T('selAll'), ok: function () { st.list.forEach(function (e) { st.sel[e.name] = true; }); renderAll(); } });
    if (selCount) list.push({ label: T('selNone'), ok: function () { st.sel = {}; renderAll(); } });
    if (inArc) {
      if (n) {
        list.push({ label: T('copy'), hint: T('paste'), ok: function () { clipFrom('extract', items); } });
        list.push({ label: T('extractHere'), ok: function () { extractEntries(items, C.parent(st.loc.arc.file), null); } });
      }
      var aname = C.stem(C.base(st.loc.arc.file));
      list.push({ label: T('extractAll', { n: aname }), ok: function () { extractEntries([], C.parent(st.loc.arc.file), aname); } });
    } else if (n) {
      list.push({ label: T('copy'), ok: function () { clipFrom('copy', items); } });
      list.push({ label: T('cut'), ok: function () { clipFrom('cut', items); } });
    }
    if (canWrite && st.clip) list.push({ label: T('paste'), cls: 'primary', ok: paste });
    if (st.clip) list.push({ label: T('clearClip'), ok: function () { st.clip = null; renderAll(); } });
    if (!inArc && f && !f.dir && C.kindOf(f.name) === 'archive') {
      var full = absOf(f), stem = C.stem(f.name), dir = C.parent(full);
      list.push({ label: T('extractHere'), ok: function () { extractArchive(full, dir, null); } });
      list.push({ label: T('extractTo', { n: stem }), ok: function () { extractArchive(full, dir, stem); } });
    }
    if (canWrite && n) list.push({ label: T('compress'), ok: function () { compressDialog(items); } });
    if (!inArc && f && st.mode === 'dir') list.push({ label: T('rename'), ok: function () { renameItem(f); } });
    if (!inArc && n) list.push({ label: T('del'), cls: 'danger', ok: function () { deleteItems(items); } });
    if (canWrite) list.push({ label: T('newFolder'), ok: newFolder });
    if (f) list.push({ label: T('props'), ok: function () { properties(f); } });
    if (st.mode === 'dir' && !inArc && st.loc) list.push({ label: T('searchHere'), ok: askSearch });
    list.push({ label: T('sortView'), ok: sortDialog });
    showModal({ title: title, items: list });
  }

  function toggleSel() {
    var src = st.mode === 'search' ? (st.search ? st.search.results : []) : st.list, e = src[st.fi];
    if (!e) return;
    var k = selKey(e);
    st.sel[k] = !st.sel[k];
    if (st.fi < src.length - 1) { st.fi++; fixScroll(); }
    renderAll();
  }

  function clipFrom(mode, items) {
    if (mode === 'extract') {
      st.clip = { mode: 'extract', archive: st.loc.arc.file, base: st.loc.arc.inner || '', password: st.loc.arc.password || '', entries: items.map(absOf), count: items.length };
    } else st.clip = { mode: mode, items: items.map(absOf), count: items.length };
    st.sel = {};
    renderAll();
  }

  function paste() {
    var c = st.clip, dest = st.loc.path;
    if (!c) return;
    if (c.mode === 'extract') startTask({ type: 'extract', archive: c.archive, entries: c.entries, base: c.base, password: c.password, dest: dest });
    else startTask({ type: c.mode === 'cut' ? 'move' : 'copy', items: c.items, dest: dest });
    if (c.mode !== 'copy') st.clip = null;
    renderAll();
  }

  function extractEntries(items, dest, newFolder) {
    var a = st.loc.arc;
    var go2 = function (pw) {
      startTask({ type: 'extract', archive: a.file, entries: items.map(absOf), base: items.length ? (a.inner || '') : '', password: pw, dest: dest, newFolder: newFolder });
    };
    if (a.meta && a.meta.encrypted && !a.password) {
      return askPassword(C.base(a.file), false, function (pw) { if (pw !== null) { a.password = pw; go2(pw); } });
    }
    go2(a.password || '');
  }

  function extractArchive(file, dest, newFolder, password) {
    startTask({ type: 'extract', archive: file, entries: [], base: '', password: password || '', dest: dest, newFolder: newFolder }, function (task) {
      // Encrypted archive: ask, then try again.
      if (task && task.errCode === 'BAD_PASSWORD') askPassword(C.base(file), !!password, function (pw) { if (pw !== null) extractArchive(file, dest, newFolder, pw); });
    });
  }

  var taskWatch = {};
  function startTask(p, onEnd) {
    call('task', p, function (r) {
      if (!r.returnValue) return toast(T('tErr', { t: typeName(p.type), e: errText(r) }), true);
      if (onEnd) taskWatch[r.id] = onEnd;
      toast(T('tAdded', { t: typeName(p.type) }));
    });
  }

  function renameItem(e) {
    var full = absOf(e);
    promptBox(T('rename'), T('renameTo'), e.name, function (v) {
      if (v === null || v === e.name || !v.trim()) return;
      call('rename', { path: full, name: v.trim() }, function (r) {
        if (!r.returnValue) return toast(r.errorCode === 'EEXIST' ? T('inUse') : r.errorCode === 'PROTECTED' ? T('protectedErr') : errText(r), true);
        if (st.mode === 'search') return runSearch(st.search.root, st.search.q);
        reload(v.trim());
      });
    }, { selectStem: !e.dir });
  }

  function deleteItems(items) {
    var title = T('delTitle', { n: items.length === 1 ? '“' + items[0].name + '”' : cnt(items.length) });
    confirmBox(title, T('delText'), T('del'), function (yes) {
      if (!yes) return;
      startTask({ type: 'delete', items: items.map(absOf) });
      st.sel = {};
    }, true);
  }

  function newFolder() {
    promptBox(T('newFolder'), T('newFolderName'), '', function (v) {
      if (!v || !v.trim()) return;
      call('mkdir', { dir: st.loc.path, name: v.trim() }, function (r) {
        if (!r.returnValue) return toast(r.errorCode === 'EEXIST' ? T('inUse') : errText(r), true);
        reload(v.trim());
      });
    });
  }

  function compressDialog(items) {
    var first = items[0], name = items.length === 1 ? C.stem(first.name) : C.base(st.loc.path) || 'archive';
    var fmt = store.get('cmpFormat', 0), lvl = store.get('cmpLevel', 1);
    showModal({ title: T('cmpTitle', { n: items.length === 1 ? first.name : cnt(items.length) }), note: T('cmpPwNote'), items: [
      { input: true, label: T('cmpName'), value: name, key: 'name' },
      { choices: [['zip', 'ZIP'], ['7z', '7z']], value: fmt, label: T('cmpFormat'), key: 'format' },
      { choices: [['fast', T('fast')], ['normal', T('normal')], ['best', T('best')]], value: lvl, label: T('cmpLevel'), key: 'level' },
      { input: true, label: T('cmpPw'), value: '', key: 'password', password: true },
      { label: T('start'), cls: 'primary', ok: function (v) {
        var f = ['zip', '7z'][v.format];
        store.set('cmpFormat', v.format); store.set('cmpLevel', v.level);
        var level = f === '7z' ? [1, 3, 7][v.level] : [1, 5, 9][v.level];
        startTask({ type: 'compress', items: items.map(absOf), dest: st.loc.path, name: (v.name || name).trim(), format: f, level: level, password: v.password || '' });
        st.sel = {};
      } },
      { label: T('cancel'), ok: function () {} }
    ] });
  }

  function sortDialog() {
    var sorts = [['name', T('byName')], ['size', T('bySize')], ['date', T('byDate')]];
    var idx = 0; sorts.forEach(function (s, i) { if (s[0] === view.sort) idx = i; });
    var onoff = [[false, T('off')], [true, T('on')]];
    function apply() { store.set('sort', view.sort); store.set('desc', view.desc); store.set('foldersFirst', view.foldersFirst); store.set('hidden', view.hidden); var cur = st.list[st.fi]; arrange(); if (cur) for (var i = 0; i < st.list.length; i++) if (st.list[i] === cur) st.fi = i; fixScroll(); renderList(); }
    showModal({ title: T('sortView'), items: [
      { choices: sorts, value: idx, label: T('sortBy'), change: function (v) { view.sort = v; apply(); } },
      { choices: onoff, value: view.desc ? 1 : 0, label: T('desc'), change: function (v) { view.desc = v; apply(); } },
      { choices: onoff, value: view.foldersFirst ? 1 : 0, label: T('foldersFirst'), change: function (v) { view.foldersFirst = v; apply(); } },
      { choices: onoff, value: view.hidden ? 1 : 0, label: T('hidden'), change: function (v) { view.hidden = v; apply(); } },
      { label: T('close'), cls: 'primary', ok: function () {} }
    ] });
  }

  function properties(e) {
    var rows = [], params;
    if (st.mode === 'dir' && st.loc.arc) params = { path: st.loc.arc.file, archive: true, inner: absOf(e), password: st.loc.arc.password || '' };
    else params = { path: absOf(e), deep: true };
    function show(s, busy) {
      rows = [];
      rows.push([T('name'), e.name]);
      rows.push([T('pPath'), st.mode === 'dir' && st.loc.arc ? st.loc.arc.file + ' › ' + (C.parent(absOf(e)) || '/') : C.parent(absOf(e))]);
      rows.push([T('pType'), s && s.dir ? T('folder') : C.kindOf(e.name) === 'archive' ? T('archiveT') : T('file')]);
      rows.push([T('pSize'), busy ? T('calc') : C.size(s ? s.size : e.size) + (s && s.size >= 1024 ? ' (' + (s.size).toLocaleString() + ' B)' : '') + (s && s.truncated ? '+' : '')]);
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

  // ---------- search ----------
  function askSearch() {
    var root = st.mode === 'search' && st.search ? st.search.root : (st.loc && !st.loc.arc ? st.loc.path : (st.place ? st.place.path : '/'));
    promptBox(T('searchTitle', { n: root }), T('searchFor'), st.search ? st.search.q : '', function (q) {
      if (q === null || !q.trim()) return;
      runSearch(root, q.trim());
    });
  }
  function runSearch(root, q) {
    rememberFocus();
    st.mode = 'search'; st.search = { root: root, q: q, results: [], busy: true }; st.fi = 0; st.top = 0; st.sel = {}; st.zone = 'list';
    renderAll();
    call('search', { path: root, q: q }, function (r) {
      if (!st.search || st.search.q !== q) return;
      st.search.busy = false;
      st.search.results = r.returnValue ? C.arrange(r.results || [], { sort: 'name', foldersFirst: true, hidden: true }) : [];
      st.search.truncated = !!r.truncated;
      if (!r.returnValue) toast(errText(r), true);
      renderAll();
    }, 'search');
  }

  // ---------- tasks ----------
  function typeName(type) { return T({ copy: 'tCopy', move: 'tMove', delete: 'tDelete', extract: 'tExtract', compress: 'tCompress' }[type] || type); }
  function taskTitle(t) {
    var what = t.names && t.names.length ? (t.count > 1 ? t.names[0] + ' +' + (t.count - 1) : t.names[0]) : '';
    return typeName(t.type) + (what ? ': ' + what : '');
  }
  var lastStates = {};
  function onTasks(list) {
    st.tasks = list || [];
    var refresh = false;
    st.tasks.forEach(function (t) {
      var prev = lastStates[t.id];
      if (prev && prev !== t.state && (t.state === 'done' || t.state === 'failed')) {
        if (t.state === 'done') { toast(T('tOk', { t: taskTitle(t) })); refresh = true; }
        else toast(T('tErr', { t: taskTitle(t), e: T.has('e' + t.errCode) ? T('e' + t.errCode) : t.error }), true);
        if (taskWatch[t.id]) { var w = taskWatch[t.id]; delete taskWatch[t.id]; if (t.state === 'failed') w(t); }
      }
      lastStates[t.id] = t.state;
    });
    if (refresh && st.mode === 'dir' && st.loc && !st.loc.arc && !modal) reload();
    renderBar(); renderSide();
    if (modal && modal.tasks) renderTaskModal();
  }
  function subscribeTasks() {
    call('tasks', { subscribe: true }, function (r) {
      if (r.returnValue === false) { setTimeout(subscribeTasks, 3000); return; }
      if (r.tasks) onTasks(r.tasks);
    }, 'tasks');
  }
  function taskItems() {
    var items = st.tasks.slice().reverse().map(function (t) {
      var stateTxt = T({ queued: 'tQueued', running: 'tRunning', done: 'tDone', failed: 'tFailed', cancelled: 'tCancelled' }[t.state]);
      var detail = t.state === 'running' ? t.pct + '%' + (t.cur ? ' · ' + t.cur : '') : t.state === 'failed' ? (T.has('e' + t.errCode) ? T('e' + t.errCode) : t.error) : '';
      var dest = t.result && t.result.dir ? t.result.dir : t.dest;
      return { label: taskTitle(t), hint: stateTxt + (detail ? ' · ' + detail : '') + (dest ? ' · ' + T('to', { p: dest }) : ''), cls: 'task ' + t.state, stay: true, id: t.id,
        ok: function () {
          if (t.state === 'running' || t.state === 'queued') confirmBox(T('tCancel'), taskTitle(t), T('yes'), function (y) { if (y) call('cancel', { id: t.id }); openTasks(); }, true);
          else if (t.state === 'done' && t.result && (t.result.dir || t.result.paths)) {
            var target = t.result.dir || C.parent(t.result.paths[0]);
            closeModal(true); go({ path: target }, t.result.dir ? null : C.base(t.result.paths[0]));
          }
        } };
    });
    if (!items.length) items.push({ label: T('tNone'), disabled: true });
    items.push({ label: T('tClear'), stay: true, ok: function () { call('clearTasks', {}); } });
    items.push({ label: T('close'), cls: 'primary', ok: function () {} });
    return items;
  }
  function openTasks() { showModal({ title: T('tasks'), wide: true, tasks: true, items: taskItems() }); }
  function renderTaskModal() {
    var idx = modal.idx, id = modal.items[idx] && modal.items[idx].id;
    var items = taskItems(), keep = 0;
    items.forEach(function (it, i) { if (id && it.id === id) keep = i; });
    showModal({ title: T('tasks'), wide: true, tasks: true, items: items, idx: id ? keep : Math.min(idx, items.length - 1) });
  }

  // ---------- viewer ----------
  var viewer = null;
  function openViewer(e, ref, kind) {
    var params = ref.archive ? { path: ref.archive, archive: true, inner: ref.inner, password: ref.password || '' } : { path: ref.path };
    var v = $('viewer');
    v.className = 'show'; v.innerHTML = '<div class="vhead">' + esc(e.name) + '</div><div class="vbody"><div class="msg">' + esc(T('loading')) + '</div></div>';
    viewer = { kind: kind, e: e, ref: ref };
    call('preview', params, function (r) {
      if (!viewer || viewer.e !== e) return;
      if (!r.returnValue) { v.querySelector('.vbody').innerHTML = '<div class="msg bad">' + esc(errText(r)) + '</div>'; return; }
      viewer.url = r.url;
      var body = v.querySelector('.vbody');
      if (kind === 'image') body.innerHTML = '<img src="' + esc(r.url) + '">';
      else if (kind === 'video' || kind === 'audio') {
        body.innerHTML = '<video src="' + esc(r.url) + '" autoplay' + (kind === 'audio' ? ' class="audio"' : '') + '></video>' + (kind === 'audio' ? '<div class="audioname">' + esc(e.name) + '</div>' : '');
        viewer.media = body.querySelector('video');
      } else if (kind === 'text') {
        var xhr = new XMLHttpRequest(), LIMIT = 256 * 1024;
        xhr.open('GET', r.url + '&n=' + LIMIT, true);
        xhr.onload = function () {
          if (!viewer || viewer.e !== e) return;
          var txt = xhr.responseText || '';
          body.innerHTML = '<pre tabindex="0"></pre>' + (e.size > LIMIT ? '<div class="vnote">' + esc(T('viewerText', { n: C.size(LIMIT) })) + '</div>' : '');
          body.querySelector('pre').textContent = txt;
          viewer.pre = body.querySelector('pre');
        };
        xhr.onerror = function () { body.innerHTML = '<div class="msg bad">' + esc(T('noAccess')) + '</div>'; };
        xhr.send();
      } else {
        body.innerHTML = '<div class="msg">' + esc(e.name) + '</div>';
      }
    });
  }
  function closeViewer() {
    if (!viewer) return;
    if (viewer.media) { try { viewer.media.pause(); viewer.media.removeAttribute('src'); viewer.media.load(); } catch (x) {} }
    viewer = null;
    $('viewer').className = ''; $('viewer').innerHTML = '';
  }
  // Next/previous picture in the same folder.
  function viewerStep(d) {
    if (!viewer || viewer.kind !== 'image' || st.mode !== 'dir') return;
    var i = st.fi;
    for (var k = 0; k < st.list.length; k++) {
      i = (i + d + st.list.length) % st.list.length;
      if (!st.list[i].dir && C.kindOf(st.list[i].name) === 'image') break;
    }
    if (i === st.fi) return;
    st.fi = i; fixScroll(); renderList();
    var e = st.list[i];
    if (st.loc.arc) openViewer(e, { archive: st.loc.arc.file, inner: C.join(st.loc.arc.inner || '', e.name), password: st.loc.arc.password }, 'image');
    else openViewer(e, { path: C.join(st.loc.path, e.name) }, 'image');
  }
  function viewerKey(k) {
    var m = viewer.media;
    if (k === K.BACK || k === K.ESC || k === K.BKSP || k === K.STOP) { closeViewer(); return; }
    if (m) {
      if (k === K.OK || k === K.PLAYPAUSE || k === K.PLAY || k === K.PAUSE) { if (m.paused) m.play(); else m.pause(); }
      else if (k === K.RIGHT || k === K.FF) { try { m.currentTime = Math.min((m.duration || 1e9) - 1, m.currentTime + 10); } catch (x) {} }
      else if (k === K.LEFT || k === K.RW) { try { m.currentTime = Math.max(0, m.currentTime - 10); } catch (x) {} }
      return;
    }
    if (viewer.pre) {
      var p = viewer.pre;
      if (k === K.DOWN) p.scrollTop += 120; else if (k === K.UP) p.scrollTop -= 120;
      else if (k === K.PGDN || k === K.CHDN || k === K.RIGHT) p.scrollTop += 800; else if (k === K.PGUP || k === K.CHUP || k === K.LEFT) p.scrollTop -= 800;
      return;
    }
    if (k === K.RIGHT || k === K.DOWN) viewerStep(1);
    else if (k === K.LEFT || k === K.UP) viewerStep(-1);
  }

  // ---------- about ----------
  function openAbout() {
    var i = st.info || { sevenZip: {} };
    var text = esc(T('aboutText', { v: i.sevenZip.version || '?', node: i.node || '?', root: i.root ? T('rootYes') : T('rootNo') })) +
      '<div class="ver">Pouch ' + VERSION + '</div>';
    showModal({ title: 'Pouch', text: text, wide: true, items: [
      { label: T('viewLog'), ok: function () {
        call('log', {}, function (r) {
          var v = $('viewer');
          v.className = 'show'; v.innerHTML = '<div class="vhead">' + esc(r.file || 'log') + '</div><div class="vbody"><pre></pre></div>';
          v.querySelector('pre').textContent = r.log || '';
          viewer = { kind: 'text', e: {}, pre: v.querySelector('pre') };
          viewer.pre.scrollTop = 1e9;
        });
      } },
      { label: T('close'), cls: 'primary', ok: function () {} }
    ] });
  }

  // ---------- keys ----------
  function listKey(k) {
    var src = st.mode === 'search' ? (st.search ? st.search.results : []) : st.list, n = src.length;
    if (k === K.UP) { if (st.fi > 0) st.fi--; else { st.zone = 'tool'; renderAll(); return; } }
    else if (k === K.DOWN) { if (st.fi < n - 1) st.fi++; }
    else if (k === K.PGDN || k === K.CHDN) st.fi = Math.min(n - 1, st.fi + VISIBLE - 1);
    else if (k === K.PGUP || k === K.CHUP) st.fi = Math.max(0, st.fi - VISIBLE + 1);
    else if (k === K.LEFT) { st.zone = 'side'; syncSide(); renderAll(); return; }
    else if (k === K.RIGHT) { actionMenu(); return; }
    else if (k === K.OK) { openFocused(); return; }
    else return;
    if (st.fi < 0) st.fi = 0;
    fixScroll(); renderList(); renderTop();
  }
  function syncSide() {
    var items = sideItems();
    for (var i = 0; i < items.length; i++) {
      if (st.mode === 'search' && items[i].type === 'search') { st.sideIdx = i; return; }
      if (items[i].type === 'place' && st.place && items[i].place.path === st.place.path && st.mode === 'dir') { st.sideIdx = i; return; }
    }
  }
  function sideKey(k) {
    var n = sideItems().length;
    if (k === K.UP) st.sideIdx = Math.max(0, st.sideIdx - 1);
    else if (k === K.DOWN) st.sideIdx = Math.min(n - 1, st.sideIdx + 1);
    else if (k === K.RIGHT) { st.zone = 'list'; renderAll(); return; }
    else if (k === K.OK) { sideOk(st.sideIdx); return; }
    else return;
    renderSide();
  }
  function toolKey(k) {
    if (k === K.LEFT) st.toolIdx = Math.max(0, st.toolIdx - 1);
    else if (k === K.RIGHT) st.toolIdx = Math.min(3, st.toolIdx + 1);
    else if (k === K.DOWN) { st.zone = 'list'; }
    else if (k === K.OK) { toolDo(['up', 'select', 'menu', 'tasks'][st.toolIdx]); return; }
    else return;
    renderAll();
  }
  function toolDo(name) {
    if (name === 'up') { if (!up()) { st.zone = 'side'; syncSide(); renderAll(); } }
    else if (name === 'select') { st.zone = 'list'; toggleSel(); }
    else if (name === 'menu') actionMenu();
    else openTasks();
  }

  function back() {
    if (st.zone === 'tool') { st.zone = 'list'; renderAll(); return; }
    if (st.zone === 'list') {
      var nsel = Object.keys(st.sel).filter(function (k) { return st.sel[k]; }).length;
      if (nsel) { st.sel = {}; renderAll(); return; }
      if (up()) return;
      st.zone = 'side'; syncSide(); renderAll(); return;
    }
    confirmBox(T('exitQ'), '', T('yes'), function (y) { if (y) { try { window.close(); } catch (e) {} } });
  }

  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode;
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (viewer) { viewerKey(k); ev.preventDefault(); return; }
    if (modal) {
      if (k === K.BACK || k === K.ESC || (k === K.BKSP && !inInput)) { var m = modal; closeModal(); if (m.onBack) m.onBack(); ev.preventDefault(); return; }
      if (k === K.UP) modalMove(-1);
      else if (k === K.DOWN) modalMove(1);
      else if ((k === K.LEFT || k === K.RIGHT) && !inInput) modalSide(k === K.LEFT ? -1 : 1);
      else if (k === K.OK) { if (inInput) { modalMove(1); } else modalOk(); }
      else return;
      ev.preventDefault(); return;
    }
    if (k === K.BACK || k === K.ESC || k === K.BKSP) { back(); ev.preventDefault(); return; }
    if (k === K.RED) { if (!up()) { st.zone = 'side'; syncSide(); renderAll(); } }
    else if (k === K.GREEN) openTasks();
    else if (k === K.YELLOW) { if (st.zone === 'list') toggleSel(); }
    else if (k === K.BLUE || k === K.INFO) actionMenu();
    else if (st.zone === 'side') sideKey(k);
    else if (st.zone === 'tool') toolKey(k);
    else listKey(k);
    ev.preventDefault();
  }, false);

  // Pointer (Magic Remote): rows, sidebar, tools.
  function attachPointer() {
    $('rows').onclick = function (ev) {
      var r = closest(ev.target, 'row'); if (!r) return;
      st.zone = 'list'; st.fi = +r.getAttribute('data-i'); renderAll(); openFocused();
    };
    $('rows').onmouseover = function (ev) {
      var r = closest(ev.target, 'row'); if (!r || modal || viewer) return;
      var i = +r.getAttribute('data-i'); if (st.zone === 'list' && st.fi === i) return;
      st.zone = 'list'; st.fi = i; renderList(); renderSide(); renderTop();
    };
    $('side').onclick = function (ev) { var r = closest(ev.target, 'sitem'); if (!r) return; st.zone = 'side'; st.sideIdx = +r.getAttribute('data-i'); renderSide(); sideOk(st.sideIdx); };
    $('tools').onclick = function (ev) { var r = closest(ev.target, 'tool'); if (r) toolDo(r.getAttribute('data-tool')); };
    $('list').onmousewheel = function (ev) {
      var n = (st.mode === 'search' ? (st.search ? st.search.results : []) : st.list).length;
      st.top = Math.max(0, Math.min(Math.max(0, n - VISIBLE), st.top + (ev.wheelDelta < 0 ? 3 : -3)));
      st.fi = Math.max(st.top, Math.min(st.fi, st.top + VISIBLE - 1));
      renderList();
    };
  }
  function closest(node, cls) {
    while (node && node !== document.body) { if (node.className && (' ' + node.className + ' ').indexOf(' ' + cls + ' ') >= 0) return node; node = node.parentNode; }
    return null;
  }

  // ---------- start ----------
  function start() {
    attachPointer();
    renderAll();
    call('status', {}, function (r) {
      if (!r.returnValue || !r.sevenZip) {
        st.error = T('noService', { e: r.errorText || r.errorCode || 'no answer' });
        safe(renderAll);
        return;
      }
      st.info = r;
      subscribeTasks();
      loadPlaces(function () {
        var last = store.get('last', null);
        var first = null;
        st.places.forEach(function (p) { if (!first && p.kind === 'usb') first = p; });
        if (!first) first = st.places[0];
        var lastPlace = last ? placeFor(last) : null;
        if (lastPlace && lastPlace.kind !== 'root') { st.place = lastPlace; go({ path: last }); }
        else if (first) { st.place = first; go({ path: first.path }); }
        renderAll();
      });
    });
    // Drives come and go: look again every few seconds.
    setInterval(function () { loadPlaces(); }, 6000);
    document.addEventListener('webOSRelaunch', function () { loadPlaces(); }, false);
    window.addEventListener('beforeunload', function () { if (st.loc && !st.loc.arc) store.set('last', st.loc.path); });
    setInterval(function () { if (st.loc && !st.loc.arc && st.mode === 'dir') store.set('last', st.loc.path); }, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, false); else start();
  window.__pouch = { st: st, view: view, go: go };
})();
