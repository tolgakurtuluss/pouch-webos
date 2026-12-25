// Pouch JS service (com.tk.pouch.service): file access, archives (through the bundled 7-Zip),
// background tasks and the local file server for the viewers.
// Plain ES5 for Node.js 0.12 (webOS 3) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawn;
var Service = require('webos-service');
var S = require('./sevenzip');
var F = require('./fsops');
var Archives = require('./archives').Archives;
var Tasks = require('./tasks').Tasks;
var FileServer = require('./fileserver').FileServer;

var VERSION = '0.1.1';
var service = new Service('com.tk.pouch.service');
var LOG_FILE = '/tmp/pouch.log';

function log(msg) {
  console.log('[pouch] ' + msg);
  try { fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + msg + '\n'); } catch (e) {}
}
try { var ls = fs.statSync(LOG_FILE); if (ls.size > 512 * 1024) fs.writeFileSync(LOG_FILE, ''); } catch (e) {}

var uid = typeof process.getuid === 'function' ? process.getuid() : -1;
var seven = new S.SevenZip({
  log: log,
  candidates: [path.join(__dirname, 'bin', '7zz')].concat(process.env.POUCH_7ZZ ? [process.env.POUCH_7ZZ] : []),
  copyDirs: ['/media/developer/temp/pouch', '/tmp/pouch-bin'],
  threads: 2
});
var sevenState = { ok: false, error: '', version: '' };
var sevenReady = [];
seven.init(function (err, bin) {
  sevenState.ok = !err; sevenState.error = err ? err.message : ''; sevenState.version = seven.version;
  log('node ' + process.version + ', uid ' + uid + ', 7-Zip ' + (err ? 'missing: ' + err.message : seven.version + ' at ' + bin));
  var w = sevenReady; sevenReady = null; w.forEach(function (f) { f(); });
});
function whenSeven(fn) { if (sevenReady) sevenReady.push(fn); else fn(); }

var archives = new Archives({ seven: seven, log: log });
var subscribers = [];
var tasks = new Tasks({ seven: seven, archives: archives, log: log, onChange: function () { pushTasks(); keepAliveCheck(); } });
var files = new FileServer({ log: log });

function merge(a, b) { for (var k in b) if (b.hasOwnProperty(k)) a[k] = b[k]; return a; }
function ok(message, payload) { message.respond(merge({ returnValue: true }, payload || {})); }
function fail(message, err, extra) {
  message.respond(merge({ returnValue: false, errorCode: (err && err.code) || 'ERROR', errorText: String((err && err.message) || err || 'error').slice(0, 400) }, extra || {}));
}
function absPath(p) {
  if (typeof p !== 'string' || p.charAt(0) !== '/' || p.indexOf('\u0000') >= 0) return null;
  return path.resolve(p);
}
function codeErr(msg, code) { var e = new Error(msg); e.code = code; return e; }

// ---------- keep the service alive while the app is open or a task runs ----------
var keepAlive = null, keepAliveBusy = false;
function keepAliveCheck() {
  var need = subscribers.length > 0 || tasks.busy();
  if (need && !keepAlive && !keepAliveBusy) {
    keepAliveBusy = true;
    try { service.activityManager.create('pouch-keepalive', function (a) { keepAlive = a; keepAliveBusy = false; }); } catch (e) { keepAliveBusy = false; log('keepalive: ' + e.message); }
  } else if (!need && keepAlive) {
    try { service.activityManager.complete(keepAlive, function () {}); } catch (e) {}
    keepAlive = null;

  }
}

function pushTasks() {
  var view = tasks.view();
  for (var i = 0; i < subscribers.length; i++) {
    try { subscribers[i].respond({ returnValue: true, subscribed: true, tasks: view }); } catch (e) { log('push: ' + e.message); }
  }
}

// ---------- methods ----------
// Not "info" or "quit": webos-service registers those itself, and a later register() with the same name
// keeps the built-in handler (Pouch 0.1.0 hung on "Loading" because "info" answered with the method list).
service.register('status', function (message) {
  whenSeven(function () {
    files.start(function () {
      ok(message, { version: VERSION, node: process.version, uid: uid, root: uid === 0, sevenZip: sevenState,
        http: { port: files.port, token: files.token }, protectedNote: 'system folders cannot be deleted or moved' });
    });
  });
});

// Task list as a subscription; the app keeps this open, which also keeps the service running.
service.register('tasks', function (message) {
  if (message.isSubscription) subscribers.push(message);
  keepAliveCheck();
  ok(message, { subscribed: !!message.isSubscription, tasks: tasks.view() });
}, function (message) {
  subscribers = subscribers.filter(function (m) { return m !== message; });
  keepAliveCheck();
});

service.register('places', function (message) {
  findPlaces(function (list) { ok(message, { places: list, root: uid === 0 }); });
});

service.register('list', function (message) {
  var p = message.payload || {}, dir = absPath(p.path);
  if (!dir) return fail(message, codeErr('bad path', 'BAD_PATH'));
  if (p.archive) {
    return whenSeven(function () {
      archives.list(dir, p.inner || '', p.password || '', function (err, res) {
        if (err) return fail(message, err);
        ok(message, { path: dir, inner: p.inner || '', entries: res.entries, archive: res.archive });
      });
    });
  }
  F.list(dir, function (err, entries) {
    if (err) return fail(message, err);
    ok(message, { path: dir, entries: entries });
  });
});

service.register('stat', function (message) {
  var p = message.payload || {}, target = absPath(p.path);
  if (!target) return fail(message, codeErr('bad path', 'BAD_PATH'));
  if (p.archive) {
    return whenSeven(function () {
      archives.stat(target, p.inner || '', p.password || '', function (err, res) { if (err) return fail(message, err); ok(message, { stat: res }); });
    });
  }
  fs.lstat(target, function (err, st) {
    if (err) return fail(message, err);
    var res = { name: path.basename(target), path: target, dir: st.isDirectory(), size: st.size, mtime: +st.mtime, mode: (st.mode & 4095).toString(8),
      uid: st.uid, gid: st.gid, link: '', protected: F.isProtected(target) };
    var finish = function () {
      if (!res.dir || !p.deep) return ok(message, { stat: res });
      F.measure([target], { timeMs: 8000, limit: 200000 }, function (e, m) {
        if (!e) { res.files = m.files; res.dirs = Math.max(0, m.dirs - 1); res.size = m.bytes; res.truncated = m.truncated; }
        ok(message, { stat: res });
      });
    };
    if (!st.isSymbolicLink()) return finish();
    fs.readlink(target, function (e, t) {
      res.link = e ? '?' : t;
      fs.stat(target, function (e2, st2) { if (!e2) { res.dir = st2.isDirectory(); res.size = st2.size; } finish(); });
    });
  });
});

service.register('mkdir', function (message) {
  var p = message.payload || {}, dir = absPath(p.dir), name = cleanName(p.name);
  if (!dir || !name) return fail(message, codeErr('bad name', 'BAD_NAME'));
  var target = path.join(dir, name);
  fs.mkdir(target, 493, function (err) {
    if (err) return fail(message, err);
    archives.forgetUnder(dir);
    ok(message, { path: target });
  });
});

service.register('rename', function (message) {
  var p = message.payload || {}, src = absPath(p.path), name = cleanName(p.name);
  if (!src || !name) return fail(message, codeErr('bad name', 'BAD_NAME'));
  if (F.isProtected(src)) return fail(message, codeErr('protected', 'PROTECTED'));
  var target = path.join(path.dirname(src), name);
  if (target === src) return ok(message, { path: src });
  if (F.exists(target)) return fail(message, codeErr('name in use', 'EEXIST'));
  fs.rename(src, target, function (err) {
    if (err) return fail(message, err);
    archives.forgetUnder(path.dirname(src));
    ok(message, { path: target });
  });
});

service.register('task', function (message) {
  var p = message.payload || {};
  whenSeven(function () {
    if ((p.type === 'extract' || p.type === 'compress') && !sevenState.ok) return fail(message, codeErr('7-Zip is not available: ' + sevenState.error, 'NO_7ZIP'));
    var r = tasks.add(p);
    if (r.error) return fail(message, codeErr(r.error, r.error === 'protected' ? 'PROTECTED' : 'BAD_TASK'));
    keepAliveCheck();
    ok(message, { id: r.id });
  });
});

service.register('cancel', function (message) {
  ok(message, { cancelled: tasks.cancel((message.payload || {}).id) });
});

service.register('clearTasks', function (message) {
  tasks.clearFinished();
  ok(message, {});
});

// One search at a time; a new one stops the old.
var searchState = { id: 0 };
service.register('search', function (message) {
  var p = message.payload || {}, root = absPath(p.path);
  if (!root) return fail(message, codeErr('bad path', 'BAD_PATH'));
  var id = ++searchState.id;
  F.search(root, p.q, { max: 400, timeMs: 20000, isCancelled: function () { return id !== searchState.id; } }, function (err, res) {
    if (err) return fail(message, err);
    ok(message, { path: root, q: p.q, results: res.results, truncated: res.truncated });
  });
});

// Viewer URL for a file. For an archive entry, the entry is extracted to a small preview folder first.
var PREVIEW_DIRS = [{ dir: '/media/developer/temp/pouch-preview', max: 512 * 1024 * 1024 }, { dir: '/tmp/pouch-preview', max: 48 * 1024 * 1024 }];
var previewSeq = 0;
service.register('preview', function (message) {
  var p = message.payload || {}, target = absPath(p.path);
  if (!target) return fail(message, codeErr('bad path', 'BAD_PATH'));
  files.start(function () {
    if (!p.archive) return ok(message, { url: files.urlFor(target), path: target });
    whenSeven(function () {
      archives.stat(target, p.inner || '', p.password || '', function (err, st) {
        if (err) return fail(message, err);
        if (st.dir) return fail(message, codeErr('folder', 'IS_DIR'));
        var spot = null;
        for (var i = 0; i < PREVIEW_DIRS.length && !spot; i++) {
          try {
            mkdirSync(PREVIEW_DIRS[i].dir);
            if (fs.accessSync) fs.accessSync(PREVIEW_DIRS[i].dir, 2);
            spot = PREVIEW_DIRS[i];
          } catch (e) {}
        }
        if (!spot) return fail(message, codeErr('no preview folder', 'NO_SPACE'));
        if (st.size > spot.max) return fail(message, codeErr('too large to preview', 'TOO_LARGE'), { max: spot.max });
        // Keep only the newest previews.
        try {
          var old = fs.readdirSync(spot.dir).sort(function (a, b) { return (+a) - (+b); });
          old.slice(0, Math.max(0, old.length - 2)).forEach(function (d) { F.removeTree(path.join(spot.dir, d), null, function () {}); });
        } catch (e) {}
        var dest = path.join(spot.dir, String(Date.now()) + (++previewSeq));
        mkdirSync(dest);
        var inner = String(p.inner).replace(/^\/+|\/+$/g, '');
        seven.extract(target, dest, [inner], p.password || '', null, function (xe) {
          if (xe) { F.removeTree(dest, null, function () {}); return fail(message, xe); }
          var out = path.join(dest, inner);
          if (!F.exists(out)) return fail(message, codeErr('entry not extracted', 'ENOENT'));
          ok(message, { url: files.urlFor(out), path: out });
        });
      });
    });
  });
});

service.register('log', function (message) {
  var text = '';
  try { text = fs.readFileSync(LOG_FILE, 'utf8').split('\n').slice(-120).join('\n'); } catch (e) {}
  ok(message, { log: text, file: LOG_FILE });
});

function mkdirSync(d) {
  if (F.exists(d)) return;
  mkdirSync(path.dirname(d));
  try { fs.mkdirSync(d); } catch (e) { if (!F.exists(d)) throw e; }
}

function cleanName(n) {
  var s = String(n || '').trim();
  if (!s || s === '.' || s === '..' || /[\/\u0000]/.test(s) || s.length > 255) return '';
  return s;
}

// ---------- places: USB drives, internal storage, the whole file system ----------
function lunaCall(uri, params, cb) {
  var done = false;
  var t = setTimeout(function () { if (!done) { done = true; cb({ returnValue: false, errorText: 'timeout' }); } }, 3000);
  try {
    service.call(uri, params || {}, function (m) { if (done) return; done = true; clearTimeout(t); cb((m && m.payload) || {}); });
  } catch (e) { if (!done) { done = true; clearTimeout(t); cb({ returnValue: false, errorText: e.message }); } }
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }
function subdirs(p) { try { return fs.readdirSync(p).map(function (n) { return path.join(p, n); }).filter(isDir); } catch (e) { return []; } }

function df(p, cb) {
  var out = '', done = false, child;
  try { child = spawn('df', ['-Pk', p], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return cb(null); }
  var t = setTimeout(function () { try { child.kill(); } catch (e) {} }, 2500);
  child.on('error', function () { if (!done) { done = true; clearTimeout(t); cb(null); } });
  child.stdout.on('data', function (d) { out += d; });
  child.on('close', function () {
    if (done) return; done = true; clearTimeout(t);
    var lines = out.trim().split('\n'), cols = (lines[lines.length - 1] || '').trim().split(/\s+/);
    if (lines.length < 2 || cols.length < 6) return cb(null);
    cb({ total: +cols[1] * 1024, free: +cols[3] * 1024, mount: cols[5] });
  });
}

function findPlaces(cb) {
  var usb = [];
  // webOS mounts USB drives at /tmp/usb/sdX/sdXN; other spots seen on some firmware are checked too.
  subdirs('/tmp/usb').forEach(function (dev) { subdirs(dev).forEach(function (part) { usb.push(part); }); });
  ['/media', '/mnt', '/run/media'].forEach(function (base) {
    subdirs(base).forEach(function (d) { if (/^(usb|sd[a-z])/i.test(path.basename(d))) usb.push(d); });
  });
  var seen = {};
  usb = usb.filter(function (d) { if (seen[d]) return false; seen[d] = 1; return true; });
  lunaCall('luna://com.webos.service.pdm/getAttachedStorageDeviceList', {}, function (r) {
    var labels = {};
    (function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 6) return;
      if (o.length !== undefined) { for (var i = 0; i < o.length; i++) walk(o[i], depth + 1); return; }
      var mount = o.mountName || o.mountPath || o.mountpoint;
      var label = o.volumeLabel || o.driveName || o.deviceName || o.productName;
      if (typeof mount === 'string' && label) labels[mount] = String(label);
      for (var k in o) if (o.hasOwnProperty(k) && typeof o[k] === 'object') walk(o[k], depth + 1);
    })(r, 0);
    var list = usb.map(function (d, i) { return { kind: 'usb', path: d, label: labels[d] || ('USB ' + (i + 1)), sub: d }; });
    if (isDir('/media/internal')) list.push({ kind: 'internal', path: '/media/internal', label: 'internal', sub: '/media/internal' });
    if (isDir('/media/developer')) list.push({ kind: 'developer', path: '/media/developer', label: 'developer', sub: '/media/developer' });
    list.push({ kind: 'root', path: '/', label: 'root', sub: '/' });
    F.each(list, 3, function (pl, done) {
      if (pl.kind === 'root') return done();
      df(pl.path, function (d) { if (d) { pl.free = d.free; pl.total = d.total; } done(); });
    }, function () { cb(list); });
  });
}

// A crash in one request should not take the whole service down without a trace.
process.on('uncaughtException', function (e) { log('uncaught: ' + ((e && e.stack) || e)); });

log('service up ' + VERSION);
