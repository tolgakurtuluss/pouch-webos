// Background tasks for the Pouch service, one at a time (a TV has little CPU to spare), with progress and cancel:
// copy, move, delete, trash, restore, purge, extract, compress, checksum, largest, duplicates, install.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var F = require('./fsops');
var Trash = require('./trash');

var KEEP_DONE = 30;
var TYPES = ['copy', 'move', 'delete', 'trash', 'restore', 'purge', 'extract', 'compress', 'checksum', 'largest', 'duplicates', 'install'];
var CONFLICT = ['rename', 'overwrite', 'skip'];

function Tasks(opts) {
  this.seven = opts.seven;
  this.archives = opts.archives;
  this.log = opts.log || function () {};
  this.onChange = opts.onChange || function () {};
  this.trashRoot = opts.trashRoot || function () { return null; };
  this.install = opts.install || null;
  this.list = [];
  this.nextId = 1;
  this.running = null;
}

Tasks.prototype.view = function () {
  return this.list.map(function (t) {
    return { id: t.id, type: t.type, state: t.state, pct: t.pct, cur: t.cur, phase: t.phase, done: t.done, total: t.total, names: t.names,
      count: t.count, dest: t.dest, error: t.error, errCode: t.errCode, result: t.result, started: t.started, ended: t.ended };
  });
};

Tasks.prototype.busy = function () { return !!this.running || this.list.some(function (t) { return t.state === 'queued'; }); };

Tasks.prototype._changed = function (now) {
  var self = this;
  if (now) { clearTimeout(this._t); this._t = null; this._last = Date.now(); return this.onChange(); }
  if (this._t) return;
  var wait = Math.max(0, 300 - (Date.now() - (this._last || 0)));
  this._t = setTimeout(function () { self._t = null; self._last = Date.now(); self.onChange(); }, wait);
};

// Checks a request and queues it. Returns { id } or { error }.
Tasks.prototype.add = function (p) {
  p = p || {};
  var type = p.type, items = (p.items || []).map(String);
  var err = check(type, p, items);
  if (err) return { error: err };
  var names;
  if (type === 'extract') names = p.entries && p.entries.length ? p.entries : [p.archive];
  else if (type === 'restore' || type === 'purge') names = p.names || p.ids || [];
  else if (type === 'largest' || type === 'duplicates') names = [p.root];
  else names = items;
  var t = { id: this.nextId++, type: type, p: p, state: 'queued', pct: 0, cur: '', phase: '', done: 0, total: 0,
    names: names.slice(0, 3).map(function (x) { return path.basename(String(x)) || String(x); }),
    count: type === 'extract' ? (p.entries || []).length : type === 'restore' || type === 'purge' ? (p.ids || []).length : items.length,
    dest: p.dest || p.root || '', started: 0, ended: 0, cancelled: false };
  this.list.push(t);
  this._trim();
  this._changed(true);
  this._pump();
  return { id: t.id };
};

function abs(x) { return typeof x === 'string' && x.charAt(0) === '/' && x.indexOf('\u0000') < 0; }

function check(type, p, items) {
  if (TYPES.indexOf(type) < 0) return 'unknown task';
  if (p.onConflict && CONFLICT.indexOf(p.onConflict) < 0) return 'bad conflict choice';
  if (['copy', 'move', 'delete', 'trash', 'compress', 'checksum', 'install'].indexOf(type) >= 0) {
    if (!items.length) return 'nothing selected';
    if (!items.every(abs)) return 'bad path';
  }
  if ((type === 'copy' || type === 'move' || type === 'extract' || type === 'compress') && !abs(p.dest)) return 'bad destination';
  if ((type === 'move' || type === 'delete' || type === 'trash') && items.some(F.isProtected)) return 'protected';
  if (type === 'extract' && !abs(p.archive)) return 'bad archive';
  if ((type === 'restore' || type === 'purge' || type === 'largest' || type === 'duplicates') && !abs(p.root)) return 'bad folder';
  if ((type === 'restore' || type === 'purge') && !(p.ids || []).every(Trash.validId)) return 'bad id';
  return '';
}

Tasks.prototype._trim = function () {
  var finished = this.list.filter(function (t) { return t.state !== 'queued' && t.state !== 'running'; });
  var drop = finished.length - KEEP_DONE;
  if (drop > 0) {
    var gone = finished.slice(0, drop);
    this.list = this.list.filter(function (t) { return gone.indexOf(t) < 0; });
  }
};

Tasks.prototype.cancel = function (id) {
  var t = this.byId(id);
  if (!t) return false;
  if (t.state === 'queued') { t.state = 'cancelled'; t.ended = Date.now(); this._changed(true); return true; }
  if (t.state === 'running') { t.cancelled = true; if (t.handle) { try { t.handle.cancel(); } catch (e) {} } this._changed(true); return true; }
  return false;
};

Tasks.prototype.clearFinished = function () {
  this.list = this.list.filter(function (t) { return t.state === 'queued' || t.state === 'running'; });
  this._changed(true);
};

Tasks.prototype.byId = function (id) {
  for (var i = 0; i < this.list.length; i++) if (this.list[i].id === +id) return this.list[i];
  return null;
};

Tasks.prototype._pump = function () {
  var self = this;
  if (this.running) return;
  var t = null;
  for (var i = 0; i < this.list.length; i++) if (this.list[i].state === 'queued') { t = this.list[i]; break; }
  if (!t) return;
  this.running = t;
  t.state = 'running'; t.started = Date.now();
  this._changed(true);
  this.log('task ' + t.id + ' ' + t.type + ' start');
  var fn = this['_' + t.type];
  var ended = false;
  try {
    fn.call(this, t, finish);
  } catch (e) { finish(e); }
  function finish(err, result) {
    if (ended) return; ended = true;
    t.handle = null;
    t.ended = Date.now();
    if (err && (t.cancelled || err.code === 'CANCELLED')) { t.state = 'cancelled'; }
    else if (err) { t.state = 'failed'; t.error = String(err.message || err).slice(0, 400); t.errCode = err.code || ''; }
    else { t.state = 'done'; t.pct = 100; t.result = result || null; }
    self.log('task ' + t.id + ' ' + t.state + (t.error ? ': ' + t.error : ''));
    self.running = null;
    if (self.archives) self.archives.forgetUnder('');
    self._trim();
    self._changed(true);
    setTimeout(function () { self._pump(); }, 0);
  }
};

function ctxFor(self, t) {
  var ctx = {
    isCancelled: function () { return t.cancelled; },
    onBytes: function (n) { t.done += n; t.pct = t.total ? Math.min(99, Math.floor(t.done * 100 / t.total)) : 0; self._changed(); },
    onFile: function (p) { t.cur = path.basename(p); self._changed(); },
    onPhase: function (phase, pct) { t.phase = phase; t.pct = Math.min(99, pct); self._changed(); }
  };
  // copyTree and duplicates hand their current stream here, so cancel can stop it.
  Object.defineProperty(ctx, 'handle', { get: function () { return t.handle; }, set: function (h) { t.handle = h; } });
  return ctx;
}

// Where an item goes in dest, by the conflict choice: rename (keep both), overwrite (replace) or skip.
function placeItem(dest, name, policy, cb) {
  var target = path.join(dest, name);
  if (!F.exists(target)) return cb(null, target);
  if (policy === 'skip') return cb(null, null);
  if (policy === 'overwrite') {
    if (F.isProtected(target)) return cb(codeErr('protected', 'PROTECTED'));
    return F.removeTree(target, null, function (e) { cb(e, target); });
  }
  cb(null, path.join(dest, F.freeName(dest, name)));
}

Tasks.prototype._copy = function (t, cb) { this._copyOrMove(t, false, cb); };
Tasks.prototype._move = function (t, cb) { this._copyOrMove(t, true, cb); };

Tasks.prototype._copyOrMove = function (t, move, cb) {
  var items = t.p.items, dest = t.p.dest, policy = t.p.onConflict || 'rename';
  for (var i = 0; i < items.length; i++) {
    if (F.inside(dest, items[i])) return cb(codeErr('a folder cannot be copied into itself', 'INTO_ITSELF'));
  }
  var ctx = ctxFor(this, t), placed = [], skipped = 0;
  fs.stat(dest, function (err, st) {
    if (err || !st.isDirectory()) return cb(codeErr('destination folder not found', 'NO_DEST'));
    F.measure(items, { isCancelled: ctx.isCancelled }, function (e, m) {
      if (e) return cb(e);
      t.total = m.bytes;
      var i = 0;
      (function next(e2) {
        if (e2) return cb(e2);
        if (i >= items.length) return cb(null, { paths: placed, skipped: skipped });
        var src = items[i++];
        // Moving within the same folder changes nothing; copying there makes "name (2)".
        if (path.resolve(path.dirname(src)) === path.resolve(dest)) {
          if (move) { placed.push(src); return next(); }
          var copyTo = path.join(dest, F.freeName(dest, path.basename(src)));
          placed.push(copyTo);
          return F.copyTree(src, copyTo, ctx, next);
        }
        placeItem(dest, path.basename(src), policy, function (pe, target) {
          if (pe) return next(pe);
          if (!target) { skipped++; return next(); }
          placed.push(target);
          if (!move) return F.copyTree(src, target, ctx, next);
          fs.rename(src, target, function (re) {
            if (!re) return next();
            if (re.code !== 'EXDEV') return next(re);
            // Another drive: copy, then delete the original.
            F.copyTree(src, target, ctx, function (ce) {
              if (ce) return F.removeTree(target, null, function () { next(ce); });
              F.removeTree(src, null, next);
            });
          });
        });
      })();
    });
  });
};

Tasks.prototype._delete = function (t, cb) {
  var self = this, items = t.p.items, ctx = ctxFor(this, t), removed = 0;
  F.measure(items, { isCancelled: ctx.isCancelled }, function (e, m) {
    if (e) return cb(e);
    t.total = m.files + m.dirs + m.links;
    ctx.onFile = function (p) { removed++; t.done = removed; t.cur = path.basename(p); t.pct = t.total ? Math.min(99, Math.floor(removed * 100 / t.total)) : 0; self._changed(); };
    var i = 0;
    (function next(e2) {
      if (e2) return cb(e2);
      if (i >= items.length) return cb(null, { removed: removed });
      F.removeTree(items[i++], ctx, next);
    })();
  });
};

// Trash: each item goes to the recycle bin of its drive. Items on a drive without one are reported back.
Tasks.prototype._trash = function (t, cb) {
  var self = this, items = t.p.items, moved = [], i = 0;
  (function next() {
    if (t.cancelled) return cb(codeErr('cancelled', 'CANCELLED'));
    if (i >= items.length) return cb(null, { trashed: moved.length });
    var item = items[i++], root = self.trashRoot(item);
    t.cur = path.basename(item); t.pct = Math.floor(i * 100 / items.length); self._changed();
    if (!root) return cb(codeErr('no recycle bin on this drive', 'NO_TRASH'));
    Trash.put(root, item, function (e, info) {
      if (e) return cb(e.code === 'EXDEV' ? codeErr('no recycle bin for this item', 'NO_TRASH') : e);
      moved.push(info.id);
      next();
    });
  })();
};

Tasks.prototype._restore = function (t, cb) {
  var self = this, ids = t.p.ids, out = [], i = 0;
  (function next(e) {
    if (e) return cb(e);
    if (i >= ids.length) return cb(null, { paths: out });
    var id = ids[i++];
    t.pct = Math.floor(i * 100 / ids.length); self._changed();
    Trash.restore(t.p.root, id, function (re, p) { if (!re) out.push(p); next(re); });
  })();
};

Tasks.prototype._purge = function (t, cb) {
  var self = this, ids = t.p.ids, i = 0, ctx = ctxFor(this, t);
  (function next(e) {
    if (e) return cb(e);
    if (i >= ids.length) return cb(null, { removed: ids.length });
    t.pct = Math.floor(i * 100 / ids.length); self._changed();
    Trash.purge(t.p.root, ids[i++], ctx, next);
  })();
};

// Extract: entries (full paths in the archive, empty = all) go into a hidden staging folder next to the
// destination, then each top item is moved into place by the conflict choice. "base" is the archive folder
// the user was in, so extracting "docs/a.txt" while inside "docs" gives "a.txt", not "docs/a.txt".
Tasks.prototype._extract = function (t, cb) {
  var self = this, p = t.p, seven = this.seven, policy = p.onConflict || 'rename';
  var base = String(p.base || '').replace(/^\/+|\/+$/g, '');
  var entries = (p.entries || []).map(function (e) { return String(e).replace(/^\/+|\/+$/g, ''); });
  var finalDir = p.dest, staging = null;
  function progress(pct, cur) { t.pct = Math.min(99, pct); if (cur) t.cur = path.basename(cur); self._changed(); }
  function fail(err) { if (!staging) return cb(err); F.removeTree(staging, null, function () { cb(err); }); }
  self.archives.open(p.archive, p.password, function (err, arc) {
    if (err) return cb(err);
    // Password check first, so a wrong one does not leave empty files behind.
    var enc = null;
    if (arc.encrypted) {
      for (var k in arc.info) if (arc.info.hasOwnProperty(k)) {
        if (entries.length && !entries.some(function (e) { return k === e || k.indexOf(e + '/') === 0; })) continue;
        var node = arc.info[k];
        if (!node.dir && node.enc && (!enc || node.size < enc.size)) enc = { path: k, size: node.size };
      }
    }
    var go = function () {
      if (t.cancelled) return cb(codeErr('cancelled', 'CANCELLED'));
      if (p.newFolder) finalDir = path.join(p.dest, F.freeName(p.dest, safeLeaf(p.newFolder)));
      F.mkdirp(finalDir, function (me) {
        if (me) return cb(me);
        staging = path.join(finalDir, '.pouch-extract-' + t.id + '-' + Date.now());
        fs.mkdir(staging, function (se) {
          if (se) { staging = null; return cb(se); }
          t.handle = seven.extract(p.archive, staging, entries, p.password, progress, function (xe) {
            t.handle = null;
            if (xe) return fail(xe);
            var from = base ? path.join(staging, base) : staging;
            fs.readdir(from, function (re, names) {
              if (re) return fail(re);
              var placed = [], skipped = 0;
              F.each(names, 1, function (n, done) {
                placeItem(finalDir, n, policy, function (pe, target) {
                  if (pe) return done(pe);
                  if (!target) { skipped++; return done(); }
                  placed.push(target);
                  fs.rename(path.join(from, n), target, done);
                });
              }, function (mvErr) {
                if (mvErr) return fail(mvErr);
                F.removeTree(staging, null, function () {
                  staging = null;
                  cb(null, { dir: finalDir, paths: placed, skipped: skipped });
                });
              });
            });
          });
        });
      });
    };
    if (!enc) return go();
    t.cur = enc.path;
    self._changed();
    t.handle = seven.testPassword(p.archive, enc.path, p.password, function (pe) {
      t.handle = null;
      if (pe) return cb(pe.code === 'BAD_PASSWORD' || !p.password ? codeErr(pe.message, 'BAD_PASSWORD') : pe);
      go();
    });
  });
};

Tasks.prototype._compress = function (t, cb) {
  var self = this, p = t.p, items = p.items;
  var cwd = path.dirname(items[0]);
  if (!items.every(function (x) { return path.dirname(x) === cwd; })) return cb(codeErr('items must be in one folder', 'MIXED'));
  var fmt = p.format === '7z' ? '7z' : 'zip';
  var name = safeLeaf(p.name || path.basename(items[0])).replace(/\.(zip|7z)$/i, '') + '.' + fmt;
  var out = path.join(p.dest, F.freeName(p.dest, name));
  var level = Math.max(1, Math.min(9, +p.level || (fmt === '7z' ? 3 : 5)));
  t.handle = this.seven.create(out, cwd, items.map(function (x) { return path.basename(x); }),
    { format: fmt, level: level, password: p.password || '',
      onProgress: function (pct, cur) { t.pct = Math.min(99, pct); if (cur) t.cur = path.basename(cur); self._changed(); } },
    function (err) {
      t.handle = null;
      if (err) return fs.unlink(out, function () { cb(err); });
      cb(null, { path: out, paths: [out] });
    });
};

Tasks.prototype._checksum = function (t, cb) {
  var file = t.p.items[0], ctx = ctxFor(this, t);
  fs.stat(file, function (e, st) {
    if (e) return cb(e);
    if (!st.isFile()) return cb(codeErr('not a file', 'IS_DIR'));
    t.total = st.size;
    t.handle = F.hashFile(file, ['md5', 'sha1', 'sha256'], 0, ctx.onBytes, function (he, sums) {
      t.handle = null;
      if (he) return cb(he);
      sums.path = file; sums.size = st.size;
      cb(null, sums);
    });
  });
};

Tasks.prototype._largest = function (t, cb) {
  var self = this;
  t.phase = 'scan'; self._changed();
  F.largest(t.p.root, { isCancelled: function () { return t.cancelled; } }, function (e, res) {
    if (e) return cb(e);
    cb(null, res);
  });
};

Tasks.prototype._duplicates = function (t, cb) {
  F.duplicates(t.p.root, ctxFor(this, t), cb);
};

Tasks.prototype._install = function (t, cb) {
  var self = this;
  if (!this.install) return cb(codeErr('installing apps is not available', 'NO_INSTALL'));
  this.install(t.p.items[0], function (status) { t.cur = status; self._changed(); }, function (e, res) { cb(e, res); });
};

function safeLeaf(n) {
  var s = String(n || '').replace(/[\/\\\u0000]/g, '_').replace(/^\.+$/, '_').trim();
  return s.slice(0, 200) || 'archive';
}
function codeErr(msg, code) { var e = new Error(msg); e.code = code; return e; }

module.exports = { Tasks: Tasks, safeLeaf: safeLeaf, TYPES: TYPES };
