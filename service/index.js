// Pouch JS service (com.tk.pouch.service): file access, archives (through the bundled 7-Zip), the recycle bin,
// background tasks, Wi-Fi transfer, network servers (SMB, SFTP) and the local file server for the viewers.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
// Method names: never "info" or "quit". webos-service registers those itself and keeps its own handler.
'use strict';
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawn;
var Service = require('webos-service');
var S = require('./sevenzip');
var F = require('./fsops');
var Trash = require('./trash');
var media = require('./media');
var Archives = require('./archives').Archives;
var Tasks = require('./tasks').Tasks;
var FileServer = require('./fileserver').FileServer;
var Share = require('./share').Share;
var N = require('./netfs');

var VERSION = '0.4.0';
var service = new Service('com.tk.pouch.service');
var LOG_FILE = '/tmp/pouch.log';

function log(msg) {
  console.log('[pouch] ' + msg);
  try { fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + msg + '\n'); } catch (e) {}
}
try { var ls = fs.statSync(LOG_FILE); if (ls.size > 512 * 1024) fs.writeFileSync(LOG_FILE, ''); } catch (e) {}

var uid = typeof process.getuid === 'function' ? process.getuid() : -1;
// 32-bit ARM first (every webOS TV runs 32-bit programs), then 64-bit ARM for a TV without 32-bit support.
var seven = new S.SevenZip({
  log: log,
  candidates: [path.join(__dirname, 'bin', '7zz'), path.join(__dirname, 'bin', '7zz-arm64')].concat(process.env.POUCH_7ZZ ? [process.env.POUCH_7ZZ] : []),
  copyDirs: ['/media/developer/temp/pouch', '/tmp/pouch-bin'],
  threads: 2
});
if (process.env.POUCH_7ZZ) seven.candidates = [process.env.POUCH_7ZZ];
var sevenState = { ok: false, error: '', version: '' };
var sevenReady = [];
seven.init(function (err, bin) {
  sevenState.ok = !err; sevenState.error = err ? err.message : ''; sevenState.version = seven.version;
  log('node ' + process.version + ' ' + process.arch + ', uid ' + uid + ', 7-Zip ' + (err ? 'missing: ' + err.message : seven.version + ' at ' + bin));
  var w = sevenReady; sevenReady = null; w.forEach(function (f) { f(); });
});
function whenSeven(fn) { if (sevenReady) sevenReady.push(fn); else fn(); }

var placesCache = [];
var archives = new Archives({ seven: seven, log: log });
// The network helper: 32-bit ARM first, then 64-bit ARM. POUCH_NET (tests) points at one built for this computer.
var net = new N.Net({
  log: log,
  candidates: process.env.POUCH_NET ? [process.env.POUCH_NET] : [path.join(__dirname, 'bin', 'pouchnet'), path.join(__dirname, 'bin', 'pouchnet-arm64')],
  dataDirs: (process.env.POUCH_DATA ? [process.env.POUCH_DATA] : []).concat(['/media/internal/.pouch', '/media/developer/.pouch', '/var/lib/pouch', '/tmp/pouch-data'])
});
var subscribers = [];
var tasks = new Tasks({ seven: seven, archives: archives, log: log, trashRoot: trashRoot, install: installIpk, net: net,
  onChange: function () { pushAll(); keepAliveCheck(); } });
var files = new FileServer({ log: log, videoThumb: videoThumb });

// Video thumbnails from webOS's own thumbnailer (com.webos.service.videothumbnailer, which LG's Media Player uses).
// One at a time, cached in /tmp for this TV session; a video it can't do is not asked again.
var THUMB_DIR = '/tmp/pouch-thumbs', thumbQueue = [], thumbBusy = false, thumbFailed = {}, thumbOff = false;
function videoThumb(file, cb) {
  if (thumbOff || process.env.POUCH_NO_VTHUMB) return cb(new Error('off'));
  fs.stat(file, function (se, st) {
    if (se || !st.isFile()) return cb(se || new Error('not a file'));
    var key = require('crypto').createHash('md5').update(file + '|' + st.size + '|' + (+st.mtime)).digest('hex');
    var out = path.join(THUMB_DIR, key + '.jpg');
    if (thumbFailed[key]) return cb(new Error('no thumbnail'));
    fs.stat(out, function (oe, os) {
      if (!oe && os.size > 0) return cb(null, out);
      thumbQueue.push({ file: file, out: out, key: key, cb: cb });
      nextThumb();
    });
  });
}
function nextThumb() {
  if (thumbBusy || !thumbQueue.length) return;
  var job = thumbQueue.shift();
  thumbBusy = true;
  try { fs.mkdirSync(THUMB_DIR); } catch (e) {}
  try { fs.chmodSync(THUMB_DIR, 511); } catch (e) {}
  // seekTime in seconds; a short video can't seek that far, so try nearer the start.
  var seeks = [60, 10, 0];
  (function attempt(i) {
    lunaCallWait('luna://com.webos.service.videothumbnailer/getThumbnail',
      { videoPath: job.file, outputPath: job.out, imageType: 'jpg', width: 480, height: 270, seekTime: seeks[i] }, 20000, function (r) {
        var made = false;
        try { made = fs.statSync(job.out).size > 0; } catch (e) {}
        if (made) return finish(null);
        if (r.returnValue === false && /seek/i.test(String(r.errorText)) && i + 1 < seeks.length) return attempt(i + 1);
        // No such service, or apps may not use it: stop asking for this session.
        if (/not found|unknown service|denied|permission|no such|timeout/i.test(String(r.errorText || r.errorCode))) { thumbOff = true; log('video thumbnails off: ' + (r.errorText || r.errorCode)); }
        finish(new Error(r.errorText || 'no thumbnail'));
      });
  })(0);
  function finish(err) {
    if (err) thumbFailed[job.key] = true;
    thumbBusy = false;
    var waiting = [job].concat(thumbQueue.filter(function (j) { return j.key === job.key; }));
    thumbQueue = thumbQueue.filter(function (j) { return j.key !== job.key; });
    waiting.forEach(function (j) { try { j.cb(err, err ? null : job.out); } catch (e) {} });
    nextThumb();
  }
}
var share = new Share({ log: log, onChange: function () { pushAll(); } });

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
function register(name, fn, cancel) {
  service.register(name, function (message) {
    try { fn(message); } catch (e) { log(name + ': ' + ((e && e.stack) || e)); fail(message, e); }
  }, cancel);
}

// ---------- keep the service alive while the app is open or a task runs ----------
var keepAlive = null, keepAliveBusy = false, shareIdle = null;
function keepAliveCheck() {
  var need = subscribers.length > 0 || tasks.busy();
  if (need && !keepAlive && !keepAliveBusy) {
    keepAliveBusy = true;
    try { service.activityManager.create('pouch-keepalive', function (a) { keepAlive = a; keepAliveBusy = false; }); } catch (e) { keepAliveBusy = false; log('keepalive: ' + e.message); }
  } else if (!need && keepAlive) {
    try { service.activityManager.complete(keepAlive, function () {}); } catch (e) {}
    keepAlive = null;
  }
  // Wi-Fi transfer goes off two minutes after Pouch closes.
  clearTimeout(shareIdle);
  if (!subscribers.length && share.server) shareIdle = setTimeout(function () { if (!subscribers.length) share.stop(); }, 120000);
}

function pushAll() {
  var payload = { returnValue: true, subscribed: true, tasks: tasks.view(), share: share.state() };
  for (var i = 0; i < subscribers.length; i++) {
    try { subscribers[i].respond(payload); } catch (e) { log('push: ' + e.message); }
  }
}

// ---------- methods ----------
register('status', function (message) {
  whenSeven(function () {
    files.start(function () {
      ok(message, { version: VERSION, node: process.version, arch: process.arch, uid: uid, root: uid === 0, sevenZip: sevenState,
        http: { file: files.base('f'), thumb: files.base('t'), vtt: files.base('v') } });
    });
  });
});

// Tasks and Wi-Fi transfer state as a subscription; the app keeps this open, which also keeps the service running.
register('watch', function (message) {
  if (message.isSubscription) subscribers.push(message);
  keepAliveCheck();
  ok(message, { subscribed: !!message.isSubscription, tasks: tasks.view(), share: share.state() });
}, function (message) {
  subscribers = subscribers.filter(function (m) { return m !== message; });
  keepAliveCheck();
});

register('places', function (message) {
  findPlaces(function (list) { placesCache = list; ok(message, { places: list, root: uid === 0 }); });
});

register('list', function (message) {
  var p = message.payload || {};
  if (p.net) return netCall(message, 'list', { path: p.net.path || '' }, function (r) { return { net: p.net.id, path: r.path !== undefined ? r.path : p.net.path || '', entries: r.entries || [] }; });
  var dir = absPath(p.path);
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

// How many items each folder holds (for the visible rows only).
register('counts', function (message) {
  var paths = ((message.payload || {}).paths || []).slice(0, 40).map(absPath).filter(function (x) { return x; });
  var out = {};
  F.each(paths, 6, function (p, done) {
    fs.readdir(p, function (e, names) { if (!e) out[p] = names.filter(function (n) { return n !== Trash.DIR; }).length; done(); });
  }, function () { ok(message, { counts: out }); });
});

// Folder previews: up to 4 pictures from inside each folder (or one level further down), newest names first.
var PIC = /\.(jpe?g|png|gif|webp|bmp)$/i, VID = /\.(mp4|m4v|mkv|webm|avi|mov|ts|m2ts|mpg|wmv)$/i;
register('peek', function (message) {
  var paths = ((message.payload || {}).paths || []).slice(0, 30).map(absPath).filter(function (x) { return x; });
  var out = {};
  F.each(paths, 3, function (dir, done) {
    var found = [], vids = [];
    function scan(d, depth, cb) {
      fs.readdir(d, function (e, names) {
        if (e) return cb();
        names = names.filter(function (n) { return n.charAt(0) !== '.'; }).sort();
        names.forEach(function (n) { if (found.length < 4 && PIC.test(n)) found.push(path.join(d, n)); else if (vids.length < 4 && VID.test(n)) vids.push(path.join(d, n)); });
        if (found.length >= 4 || depth >= 1) return cb();
        // Folders rarely have a file extension; checking only those keeps this quick on big folders.
        var subs = names.filter(function (n) { return !/\.[A-Za-z0-9]{1,5}$/.test(n); }).slice(0, 12), i = 0;
        (function next() {
          if (found.length >= 4 || i >= subs.length) return cb();
          var sub = path.join(d, subs[i++]);
          fs.stat(sub, function (se, st) { if (se || !st.isDirectory()) return next(); scan(sub, depth + 1, next); });
        })();
      });
    }
    // A folder of videos (and no pictures) shows frames of its videos, like LG's Media Player.
    scan(dir, 0, function () { if (found.length) out[dir] = found; else if (vids.length) out[dir] = vids; done(); });
  }, function () { ok(message, { previews: out }); });
});

register('stat', function (message) {
  var p = message.payload || {};
  if (p.net) {
    return netCall(message, 'stat', { path: p.net.path || '' }, null, function (r, done) {
      var e = r.entry || {}, res = { name: e.name || N.base(p.net.path), path: p.net.path, dir: !!e.dir, size: e.size || 0, mtime: e.mtime || 0, link: '' };
      if (!res.dir || !p.deep) return done({ stat: res });
      net.req('size', { c: p.net.id, path: p.net.path }, null, function (se, sr) {
        if (!se) { res.size = sr.size; res.files = sr.files; res.dirs = Math.max(0, sr.dirs - 1); }
        done({ stat: res });
      });
    });
  }
  var target = absPath(p.path);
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

register('mkdir', function (message) {
  var p = message.payload || {};
  if (p.net) {
    var nn = cleanName(p.name);
    if (!nn || p.file) return fail(message, codeErr('bad name', 'BAD_NAME'));
    var np = N.join(p.net.path || '', nn);
    return netCall(message, 'mkdir', { path: np }, function () { return { path: np }; });
  }
  var dir = absPath(p.dir), name = cleanName(p.name);
  if (!dir || !name) return fail(message, codeErr('bad name', 'BAD_NAME'));
  var target = path.join(dir, name);
  if (F.exists(target)) return fail(message, codeErr('name in use', 'EEXIST'));
  var make = p.file ? function (cb) { fs.writeFile(target, '', cb); } : function (cb) { fs.mkdir(target, 493, cb); };
  make(function (err) {
    if (err) return fail(message, err);
    archives.forgetUnder(dir);
    ok(message, { path: target });
  });
});

register('rename', function (message) {
  var p = message.payload || {};
  if (p.net) {
    var rn = cleanName(p.name);
    if (!rn) return fail(message, codeErr('bad name', 'BAD_NAME'));
    var to = N.join(N.parent(p.net.path), rn);
    return netCall(message, 'rename', { path: p.net.path, to: to }, function () { return { path: to }; });
  }
  var src = absPath(p.path), name = cleanName(p.name);
  if (!src || !name) return fail(message, codeErr('bad name', 'BAD_NAME'));
  if (F.isProtected(src)) return fail(message, codeErr('protected', 'PROTECTED'));
  var target = path.join(path.dirname(src), name);
  if (target === src) return ok(message, { path: src });
  if (F.exists(target) && target.toLowerCase() !== src.toLowerCase()) return fail(message, codeErr('name in use', 'EEXIST'));
  fs.rename(src, target, function (err) {
    if (err) return fail(message, err);
    archives.forgetUnder(path.dirname(src));
    ok(message, { path: target });
  });
});

// Which of these names already exist in dest (to ask before pasting or extracting).
register('conflicts', function (message) {
  var p = message.payload || {};
  if (p.net) {
    var want = (p.names || []).map(String);
    return netCall(message, 'list', { path: p.net.path || '' }, function (r) {
      var have = {};
      (r.entries || []).forEach(function (e) { have[e.name.toLowerCase()] = true; });
      return { existing: want.filter(function (n) { return have[n.toLowerCase()]; }) };
    });
  }
  var dest = absPath(p.dest);
  if (!dest) return fail(message, codeErr('bad path', 'BAD_PATH'));
  var names = (p.names || []).map(String).filter(function (n) { return n && n.indexOf('/') < 0; });
  ok(message, { existing: names.filter(function (n) { return F.exists(path.join(dest, n)); }) });
});

// Text editor: read up to 512 KB as text, and save it back (through a temporary file, so a failed save keeps the old one).
var TEXT_MAX = 512 * 1024;
register('readText', function (message) {
  var np = (message.payload || {}).net;
  if (np) {
    return netCall(message, 'read', { path: np.path, max: TEXT_MAX + 1 }, null, function (r, done) {
      var buf = new Buffer(r.data || '', 'base64');
      if (buf.length > TEXT_MAX) return fail(message, codeErr('too large to edit', 'TOO_LARGE'), { max: TEXT_MAX });
      for (var i = 0; i < Math.min(buf.length, 8000); i++) if (buf[i] === 0) return fail(message, codeErr('not a text file', 'BINARY'));
      done({ text: media.decodeText(buf), size: buf.length, utf8: buf.toString('utf8').indexOf('\uFFFD') < 0 });
    });
  }
  var target = absPath((message.payload || {}).path);
  if (!target) return fail(message, codeErr('bad path', 'BAD_PATH'));
  fs.stat(target, function (err, st) {
    if (err) return fail(message, err);
    if (!st.isFile()) return fail(message, codeErr('not a file', 'IS_DIR'));
    if (st.size > TEXT_MAX) return fail(message, codeErr('too large to edit', 'TOO_LARGE'), { max: TEXT_MAX });
    fs.readFile(target, function (re, buf) {
      if (re) return fail(message, re);
      for (var i = 0; i < Math.min(buf.length, 8000); i++) if (buf[i] === 0) return fail(message, codeErr('not a text file', 'BINARY'));
      var utf8 = buf.toString('utf8');
      ok(message, { text: media.decodeText(buf), size: st.size, mtime: +st.mtime, utf8: utf8.indexOf('\uFFFD') < 0 });
    });
  });
});
register('writeText', function (message) {
  var p = message.payload || {};
  if (p.net) {
    if (typeof p.text !== 'string') return fail(message, codeErr('bad request', 'BAD_PATH'));
    var tmpDir = scratchDir();
    if (!tmpDir) return fail(message, codeErr('no scratch folder', 'NO_SPACE'));
    var tmpFile = path.join(tmpDir, 'save-' + Date.now());
    return fs.writeFile(tmpFile, p.text, 'utf8', function (we) {
      if (we) return fail(message, we);
      net.req('put', { c: p.net.id, src: tmpFile, path: p.net.path, overwrite: true }, null, function (pe) {
        fs.unlink(tmpFile, function () {});
        if (pe) return fail(message, pe);
        ok(message, { path: p.net.path, size: Buffer.byteLength(p.text, 'utf8') });
      });
    });
  }
  var target = absPath(p.path);
  if (!target || typeof p.text !== 'string') return fail(message, codeErr('bad request', 'BAD_PATH'));
  if (F.isProtected(target)) return fail(message, codeErr('protected', 'PROTECTED'));
  var tmp = target + '.pouch-save', mode = 420;
  try { mode = fs.statSync(target).mode & 4095; } catch (e) {}
  fs.writeFile(tmp, p.text, { encoding: 'utf8', mode: mode }, function (we) {
    if (we) { fs.unlink(tmp, function () {}); return fail(message, we); }
    fs.rename(tmp, target, function (re) {
      if (re) { fs.unlink(tmp, function () {}); return fail(message, re); }
      ok(message, { path: target, size: Buffer.byteLength(p.text, 'utf8') });
    });
  });
});

register('task', function (message) {
  var p = message.payload || {};
  whenSeven(function () {
    if ((p.type === 'extract' || p.type === 'compress') && !sevenState.ok) return fail(message, codeErr('7-Zip is not available: ' + sevenState.error, 'NO_7ZIP'));
    var r = tasks.add(p);
    if (r.error) return fail(message, codeErr(r.error, r.error === 'protected' ? 'PROTECTED' : 'BAD_TASK'));
    keepAliveCheck();
    ok(message, { id: r.id });
  });
});

register('cancel', function (message) { ok(message, { cancelled: tasks.cancel((message.payload || {}).id) }); });
register('clearTasks', function (message) { tasks.clearFinished(); ok(message, {}); });

// One search at a time; a new one stops the old. kind: images, videos, music, documents, archives, apps.
var KIND = {
  images: /\.(jpe?g|png|gif|webp|bmp|heic)$/i, videos: /\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|mpe?g|wmv|flv|3gp)$/i,
  music: /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|wma)$/i, documents: /\.(pdf|txt|md|docx?|xlsx?|pptx?|odt|ods|odp|rtf|csv|epub)$/i,
  archives: /\.(zip|7z|rar|tar|tgz|gz|bz2|tbz2|xz|txz|zst|iso)$/i, apps: /\.ipk$/i
};
var searchState = { id: 0 };
register('search', function (message) {
  var p = message.payload || {}, root = absPath(p.path);
  if (!root) return fail(message, codeErr('bad path', 'BAD_PATH'));
  var id = ++searchState.id;
  F.search(root, p.q, { max: 400, timeMs: 20000, kind: KIND[p.kind] || null, isCancelled: function () { return id !== searchState.id; } }, function (err, res) {
    if (err) return fail(message, err);
    ok(message, { path: root, q: p.q, kind: p.kind || '', results: res.results, truncated: res.truncated });
  });
});

// Recycle bin of every drive that has one.
register('trashList', function (message) {
  var roots = placesCache.filter(function (pl) { return pl.trash; }).map(function (pl) { return pl.path; });
  var out = [];
  F.each(roots, 2, function (root, done) {
    Trash.list(root, function (e, items) { items.forEach(function (it) { it.root = root; out.push(it); }); done(); });
  }, function () {
    out.sort(function (a, b) { return b.deleted - a.deleted; });
    ok(message, { items: out });
  });
});

register('shareStart', function (message) {
  var root = absPath((message.payload || {}).path);
  if (!root) return fail(message, codeErr('bad path', 'BAD_PATH'));
  share.start(root, function (err, state) {
    if (err) return fail(message, err);
    lunaCall('luna://com.palm.connectionmanager/getStatus', {}, function (r) {
      var ip = ipOf(r);
      if (ip && state.ips.indexOf(ip) < 0) state.ips.unshift(ip);
      ok(message, { share: state });
    });
  });
});
register('shareStop', function (message) { share.stop(); ok(message, { share: share.state() }); });

// Viewer URL for a file. For an archive entry, the entry is extracted to a small preview folder first.
// Videos also get the address of same-name subtitles (.srt, .vtt, .ass or .ssa) next to them.
var PREVIEW_DIRS = [{ dir: '/media/developer/temp/pouch-preview', max: 512 * 1024 * 1024 }, { dir: '/tmp/pouch-preview', max: 48 * 1024 * 1024 }];
var previewSeq = 0;
register('preview', function (message) {
  var p = message.payload || {};
  if (p.net) return netPreview(message, p.net);
  var target = absPath(p.path);
  if (!target) return fail(message, codeErr('bad path', 'BAD_PATH'));
  files.start(function () {
    if (!p.archive) return ok(message, { url: files.urlFor(target), path: target, subtitles: subtitlesFor(target) });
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

function subtitlesFor(video) {
  var dir = path.dirname(video), stem = path.basename(video).replace(/\.[^.]+$/, '').toLowerCase(), out = [];
  try {
    fs.readdirSync(dir).forEach(function (n) {
      var m = /^(.*)\.(srt|vtt|ass|ssa)$/i.exec(n);
      if (!m) return;
      var s = m[1].toLowerCase();
      if (s === stem || s.indexOf(stem + '.') === 0) out.push({ name: n, label: s === stem ? 'Subtitles' : m[1].slice(stem.length + 1), url: files.urlFor(path.join(dir, n), 'v') });
    });
  } catch (e) {}
  return out.slice(0, 8);
}

// ---------- network servers ----------
// netCall: one helper request for a Luna method. shape(r) gives the answer; or then(r, done) for more steps.
function netCall(message, op, params, shape, then) {
  var np = (message.payload || {}).net || {};
  if (typeof np.id !== 'string' || !N.goodPath(String(params.path || '')) || (params.to !== undefined && !N.goodPath(params.to))) return fail(message, codeErr('bad path', 'BAD_PATH'));
  if (!net.byId(np.id)) return fail(message, codeErr('unknown server', 'NET_UNKNOWN'));
  params.c = np.id;
  net.req(op, params, null, function (err, r) {
    if (err) return fail(message, err);
    if (then) return then(r, function (out) { ok(message, out); });
    ok(message, shape ? shape(r) : {});
  });
}

register('netServers', function (message) { ok(message, { servers: net.list(), dataDir: net._dir() || '' }); });
register('netSave', function (message) {
  var p = message.payload || {};
  net.saveServer(p.server || {}, function (err, r) { if (err) return fail(message, err); ok(message, r); });
});
register('netRemove', function (message) {
  try { net.removeServer(String((message.payload || {}).id)); } catch (e) { return fail(message, e); }
  ok(message, { servers: net.list() });
});
register('netScan', function (message) {
  net.req('scan', {}, null, function (err, r) { if (err) return fail(message, err); ok(message, { hosts: r.hosts || [] }); });
});
// Pouch's own SSH key (made on first use), for a server's authorized_keys.
register('netKey', function (message) {
  var file = net.keyFile();
  if (!file) return fail(message, codeErr('no folder to keep the key in', 'NO_SPACE'));
  net.req('pubkey', { keyFile: file }, null, function (err, r) { if (err) return fail(message, err); ok(message, { pubkey: r.pubkey }); });
});

// A file on a server for the players, with same-name subtitles copied to the TV and converted.
function netPreview(message, np) {
  if (typeof np.id !== 'string' || !N.goodPath(String(np.path || '')) || !net.byId(np.id)) return fail(message, codeErr('bad path', 'BAD_PATH'));
  files.start(function () {
    net.req('stat', { c: np.id, path: np.path }, null, function (err) {
      if (err) return fail(message, err);
      var url = net.urlFor(np.id, np.path);
      if (!/\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|mpe?g|wmv|flv|3gp)$/i.test(np.path)) return ok(message, { url: url, subtitles: [] });
      net.req('list', { c: np.id, path: N.parent(np.path) }, null, function (le, r) {
        var stem = N.base(np.path).replace(/\.[^.]+$/, '').toLowerCase(), subs = [];
        if (!le) (r.entries || []).forEach(function (e) {
          var m = /^(.*)\.(srt|vtt|ass|ssa)$/i.exec(e.name);
          if (!m || e.dir || e.size > 4 * 1024 * 1024) return;
          var s = m[1].toLowerCase();
          if (s === stem || s.indexOf(stem + '.') === 0) subs.push({ name: e.name, label: s === stem ? 'Subtitles' : m[1].slice(stem.length + 1) });
        });
        subs = subs.slice(0, 6);
        var dir = scratchDir(), out = [], i = 0;
        if (!dir) return ok(message, { url: url, subtitles: [] });
        (function next() {
          if (i >= subs.length) return ok(message, { url: url, subtitles: out });
          var sub = subs[i++];
          net.req('read', { c: np.id, path: N.join(N.parent(np.path), sub.name), max: 4 * 1024 * 1024 }, null, function (re, rr) {
            if (re) return next();
            var local = path.join(dir, 'sub-' + Date.now() + '-' + i + '-' + sub.name.replace(/[^A-Za-z0-9._-]/g, '_'));
            fs.writeFile(local, new Buffer(rr.data || '', 'base64'), function (we) {
              if (!we) out.push({ name: sub.name, label: sub.label, url: files.urlFor(local, 'v') });
              next();
            });
          });
        })();
      });
    });
  });
}

// A small folder for temporary files (subtitles from servers, editor saves); old files are cleared.
function scratchDir() {
  var dirs = ['/tmp/pouch-scratch'];
  for (var i = 0; i < dirs.length; i++) {
    try {
      mkdirSync(dirs[i]);
      var now = Date.now();
      fs.readdirSync(dirs[i]).forEach(function (n) {
        var f = path.join(dirs[i], n);
        try { if (now - fs.statSync(f).mtime > 6 * 3600000) fs.unlinkSync(f); } catch (e) {}
      });
      return dirs[i];
    } catch (e) {}
  }
  return null;
}

register('log', function (message) {
  var text = '';
  try { text = fs.readFileSync(LOG_FILE, 'utf8').split('\n').slice(-150).join('\n'); } catch (e) {}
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

// ---------- Luna ----------
function lunaCall(uri, params, cb) { lunaCallWait(uri, params, 3000, cb); }
function lunaCallWait(uri, params, ms, cb) {
  var done = false;
  var t = setTimeout(function () { if (!done) { done = true; cb({ returnValue: false, errorText: 'timeout' }); } }, ms);
  try {
    service.call(uri, params || {}, function (m) { if (done) return; done = true; clearTimeout(t); cb((m && m.payload) || {}); });
  } catch (e) { if (!done) { done = true; clearTimeout(t); cb({ returnValue: false, errorText: e.message }); } }
}
function ipOf(status) {
  var list = [status && status.wired, status && status.wifi];
  for (var i = 0; i < list.length; i++) if (list[i] && list[i].state === 'connected' && list[i].ipAddress) return list[i].ipAddress;
  return '';
}

// Installs an .ipk the way Homebrew Channel and LG's tools do (works in Developer Mode and on rooted TVs).
function installIpk(file, onStatus, cb) {
  var done = false, sub = null;
  var timer = setTimeout(function () { finish(codeErr('the TV did not finish the install in 5 minutes', 'TIMEOUT')); }, 300000);
  function finish(err, res) {
    if (done) return; done = true; clearTimeout(timer);
    if (sub) { try { sub.cancel(); } catch (e) {} }
    cb(err, res);
  }
  function onPayload(pl) {
    pl = pl || {};
    if (pl.returnValue === false) return finish(codeErr(pl.errorText || 'install refused', 'INSTALL_FAILED'));
    var d = pl.details || {}, state = String(d.state || pl.state || '');
    if (state) onStatus(state);
    if (/install failed|fail/i.test(state) || d.errorCode) return finish(codeErr(d.reason || d.errorText || state || 'install failed', 'INSTALL_FAILED'));
    if (/^installed$/i.test(state)) finish(null, { installed: file });
  }
  var params = { id: 'com.ares.defaultName', ipkUrl: file, subscribe: true };
  try {
    if (typeof service.subscribe === 'function') {
      sub = service.subscribe('luna://com.webos.appInstallService/dev/install', params);
      sub.on('response', function (m) { onPayload(m && m.payload); });
      sub.on('cancel', function () { finish(codeErr('install cancelled by the TV', 'INSTALL_FAILED')); });
    } else {
      service.call('luna://com.webos.appInstallService/dev/install', params, function (m) { onPayload(m && m.payload); });
    }
  } catch (e) { finish(e); }
}

// ---------- places: USB drives, internal storage, the whole file system ----------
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
    // POUCH_TEST_PLACE: a folder to show as a USB drive, for the tests and the desktop preview only.
    if (process.env.POUCH_TEST_PLACE) usb.unshift(process.env.POUCH_TEST_PLACE);
    var list = usb.map(function (d, i) { return { kind: 'usb', path: d, label: labels[d] || ('USB ' + (i + 1)), trash: true }; });
    if (isDir('/media/internal')) list.push({ kind: 'internal', path: '/media/internal', label: 'TV storage', trash: true });
    if (isDir('/media/developer')) list.push({ kind: 'developer', path: '/media/developer', label: 'Developer storage', trash: true });
    list.push({ kind: 'root', path: '/', label: 'Whole system', trash: false });
    F.each(list, 3, function (pl, done) {
      if (pl.kind === 'root') return done();
      df(pl.path, function (d) { if (d) { pl.free = d.free; pl.total = d.total; } done(); });
    }, function () { cb(list); });
  });
}

// The recycle bin root for an item: the drive (place) it is on, if that drive has one.
function trashRoot(item) {
  var best = null;
  placesCache.forEach(function (pl) {
    if (!pl.trash) return;
    if (item !== pl.path && item.indexOf(pl.path + '/') === 0 && (!best || pl.path.length > best.length)) best = pl.path;
  });
  return best;
}

// A crash in one request should not take the whole service down without a trace.
process.on('uncaughtException', function (e) { log('uncaught: ' + ((e && e.stack) || e)); });

findPlaces(function (list) { placesCache = list; });
log('service up ' + VERSION);
