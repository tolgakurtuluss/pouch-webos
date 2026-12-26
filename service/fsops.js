// File operations for the Pouch service: list, walk, copy, move, delete, search.
// Plain ES5 for Node.js 0.12 (webOS 3) and later: no fs.copyFile, no recursive mkdir or rm.
'use strict';
var fs = require('fs');
var path = require('path');

// Paths that are never deleted, moved or renamed, even as root.
var PROTECTED = ['/', '/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/lib64', '/media', '/media/developer',
  '/media/developer/apps', '/media/developer/apps/usr', '/media/developer/apps/usr/palm', '/media/internal', '/mnt', '/mnt/lg',
  '/opt', '/proc', '/run', '/sbin', '/share', '/sys', '/tmp', '/tmp/usb', '/usr', '/var', '/var/lib', '/var/luna', '/var/palm'];
// Folders a search does not walk into.
var NO_WALK = { '/proc': 1, '/sys': 1, '/dev': 1, '/run': 1 };

function isProtected(p) {
  var n = path.resolve(String(p || '/'));
  if (PROTECTED.indexOf(n) >= 0) return true;
  // USB mount points themselves (/tmp/usb/sda, /tmp/usb/sda/sda1) and installed apps' own folders.
  if (/^\/tmp\/usb\/[^\/]+(\/[^\/]+)?$/.test(n)) return true;
  if (/^\/media\/developer\/apps\/usr\/palm\/(applications|services|packages)(\/[^\/]+)?$/.test(n)) return true;
  if (/^\/media\/(usb[^\/]*|cryptofs)$/.test(n)) return true;
  return false;
}

// Runs fn over items with at most n at a time. fn(item, done(err)).
function each(items, n, fn, cb) {
  var i = 0, running = 0, failed = null, finished = 0;
  if (!items.length) return setTimeout(function () { cb(null); }, 0);
  function next() {
    while (running < n && i < items.length && !failed) {
      running++;
      (function (item) {
        fn(item, function (err) {
          running--; finished++;
          if (err && !failed) { failed = err; return cb(err); }
          if (failed) return;
          if (finished === items.length) return cb(null);
          next();
        });
      })(items[i++]);
    }
  }
  next();
}

// Lists a folder: [{name, dir, size, mtime, link, hidden, mode}]. Symlinks to folders count as folders.
function list(dir, cb) {
  fs.readdir(dir, function (err, names) {
    if (err) return cb(err);
    var out = [];
    each(names, 24, function (name, done) {
      var full = path.join(dir, name);
      fs.lstat(full, function (e, st) {
        if (e) { out.push({ name: name, dir: false, size: 0, mtime: 0, err: e.code || 'ERR' }); return done(); }
        var item = { name: name, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: +st.mtime, mode: st.mode & 4095 };
        if (!st.isSymbolicLink()) { out.push(item); return done(); }
        item.link = true;
        fs.stat(full, function (e2, st2) {
          if (!e2) { item.dir = st2.isDirectory(); item.size = item.dir ? 0 : st2.size; }
          else item.broken = true;
          out.push(item); done();
        });
      });
    }, function () { cb(null, out); });
  });
}

// Walks a set of paths: counts files, folders and bytes. Stops after limit entries. Never follows symlinks.
function measure(paths, opts, cb) {
  opts = opts || {};
  var limit = opts.limit || 500000, res = { files: 0, dirs: 0, bytes: 0, links: 0, truncated: false };
  var stack = paths.slice(), started = Date.now();
  (function step() {
    var batch = 0;
    function next() {
      if (opts.isCancelled && opts.isCancelled()) return cb(cancelErr());
      if (!stack.length) return cb(null, res);
      if (res.files + res.dirs >= limit || (opts.timeMs && Date.now() - started > opts.timeMs)) { res.truncated = true; return cb(null, res); }
      var p = stack.pop();
      fs.lstat(p, function (err, st) {
        if (!err) {
          if (st.isSymbolicLink()) res.links++;
          else if (st.isDirectory()) {
            res.dirs++;
            return fs.readdir(p, function (e, names) {
              if (!e && !NO_WALK[p]) for (var i = 0; i < names.length; i++) stack.push(path.join(p, names[i]));
              again();
            });
          } else { res.files++; res.bytes += st.size; }
        }
        again();
      });
    }
    function again() { if (++batch % 200 === 0) setImmediate(next); else next(); }
    next();
  })();
}

function cancelErr() { var e = new Error('cancelled'); e.code = 'CANCELLED'; return e; }

// "name (2).ext" until the name is free in dir.
function freeName(dir, name) { return freeNameBy(function (n) { return exists(path.join(dir, n)); }, name); }
// The same, with any test for "is this name taken" (also used for network folders).
function freeNameBy(taken, name) {
  if (!taken(name)) return name;
  var dot = name.lastIndexOf('.'), base = name, ext = '';
  if (dot > 0) { base = name.slice(0, dot); ext = name.slice(dot); }
  if (/\.tar$/i.test(base)) { ext = base.slice(-4) + ext; base = base.slice(0, -4); }
  for (var i = 2; i < 10000; i++) {
    var n = base + ' (' + i + ')' + ext;
    if (!taken(n)) return n;
  }
  return base + ' (' + Date.now() + ')' + ext;
}
function exists(p) { try { fs.lstatSync(p); return true; } catch (e) { return false; } }

// Is child inside (or equal to) parent.
function inside(child, parent) {
  var c = path.resolve(child), p = path.resolve(parent);
  return c === p || c.indexOf(p === '/' ? '/' : p + '/') === 0;
}

// Copies one file with a stream. onBytes(n) reports progress. Returns a handle with cancel().
function copyFile(src, dest, mode, onBytes, cb) {
  var done = false, rs = fs.createReadStream(src), ws = fs.createWriteStream(dest, { mode: mode || 420 });
  function finish(err) {
    if (done) return; done = true;
    if (err) { try { rs.destroy(); } catch (e) {} try { ws.end(); } catch (e) {} setTimeout(function () { fs.unlink(dest, function () { cb(err); }); }, 50); return; }
    cb(null);
  }
  rs.on('data', function (d) { if (onBytes) onBytes(d.length); });
  rs.on('error', finish);
  ws.on('error', finish);
  ws.on('finish', function () { finish(null); });
  rs.pipe(ws);
  return { cancel: function () { finish(cancelErr()); } };
}

// Copies src (file, folder or symlink) to dest, which must not exist. ctx: {onBytes, onFile, isCancelled, current}.
function copyTree(src, dest, ctx, cb) {
  if (ctx.isCancelled()) return cb(cancelErr());
  fs.lstat(src, function (err, st) {
    if (err) return cb(err);
    if (st.isSymbolicLink()) {
      return fs.readlink(src, function (e, target) {
        if (e) return cb(e);
        fs.symlink(target, dest, function (e2) { cb(e2 && e2.code !== 'EPERM' && e2.code !== 'ENOSYS' ? e2 : null); });
      });
    }
    if (st.isDirectory()) {
      return fs.mkdir(dest, st.mode & 4095 || 493, function (e) {
        if (e) return cb(e);
        fs.readdir(src, function (e2, names) {
          if (e2) return cb(e2);
          var i = 0;
          (function next(e3) {
            if (e3) return cb(e3);
            if (i >= names.length) return cb(null);
            var n = names[i++];
            copyTree(path.join(src, n), path.join(dest, n), ctx, next);
          })();
        });
      });
    }
    if (!st.isFile()) return cb(null); // sockets, devices, pipes: skipped
    if (ctx.onFile) ctx.onFile(src);
    var h = copyFile(src, dest, st.mode & 4095, ctx.onBytes, function (e) {
      ctx.handle = null;
      if (e) return cb(e);
      // Keep the modified time, like a file manager copy.
      fs.utimes(dest, st.atime, st.mtime, function () { cb(null); });
    });
    ctx.handle = h;
  });
}

// Deletes a file, symlink or folder tree. Never follows symlinks.
function removeTree(p, ctx, cb) {
  if (ctx && ctx.isCancelled && ctx.isCancelled()) return cb(cancelErr());
  fs.lstat(p, function (err, st) {
    if (err) return cb(err.code === 'ENOENT' ? null : err);
    if (!st.isDirectory()) {
      if (ctx && ctx.onFile) ctx.onFile(p);
      return fs.unlink(p, cb);
    }
    fs.readdir(p, function (e, names) {
      if (e) return cb(e);
      var i = 0;
      (function next(e2) {
        if (e2) return cb(e2);
        if (i >= names.length) {
          if (ctx && ctx.onFile) ctx.onFile(p);
          return fs.rmdir(p, cb);
        }
        removeTree(path.join(p, names[i++]), ctx, next);
      })();
    });
  });
}

function mkdirp(d, cb) {
  fs.mkdir(d, function (err) {
    if (!err || err.code === 'EEXIST') return cb(null);
    if (err.code !== 'ENOENT') return cb(err);
    mkdirp(path.dirname(d), function (e) { if (e) return cb(e); fs.mkdir(d, function (e2) { cb(e2 && e2.code !== 'EEXIST' ? e2 : null); }); });
  });
}

// Walks below the roots without following symlinks. onEntry(full, stat, name) for every entry.
// opts: maxVisit, timeMs, isCancelled. cb(err, { visited, truncated }).
function walk(roots, opts, onEntry, cb) {
  opts = opts || {};
  var maxVisit = opts.maxVisit || 100000, timeMs = opts.timeMs || 30000, started = Date.now();
  var stack = roots.slice(), visited = 0;
  (function next() {
    if (opts.isCancelled && opts.isCancelled()) return cb(cancelErr());
    if (!stack.length) return cb(null, { visited: visited, truncated: false });
    if (visited >= maxVisit || Date.now() - started > timeMs) return cb(null, { visited: visited, truncated: true });
    var dir = stack.shift();
    fs.readdir(dir, function (err, names) {
      if (err) return setImmediate(next);
      each(names, 16, function (name, done) {
        var full = path.join(dir, name);
        visited++;
        fs.lstat(full, function (e, st) {
          if (e) return done();
          if (onEntry(full, st, name) === false) return done();
          if (st.isDirectory() && !NO_WALK[full] && name !== '.pouch-trash') stack.push(full);
          done();
        });
      }, function () { setImmediate(next); });
    });
  })();
}

// Name search below root. Matches folders and files whose name contains every word of q (case-insensitive).
// opts.kind: only files of one kind (a RegExp on the name), used for the media categories.
function search(root, q, opts, cb) {
  opts = opts || {};
  var words = String(q || '').toLowerCase().split(/\s+/).filter(function (w) { return w; });
  var max = opts.max || 500, found = [], kind = opts.kind || null;
  if (!words.length && !kind) return setTimeout(function () { cb(null, { results: [], truncated: false }); }, 0);
  function match(name) {
    var n = name.toLowerCase();
    for (var i = 0; i < words.length; i++) if (n.indexOf(words[i]) < 0) return false;
    return true;
  }
  var full = false;
  walk([root], { maxVisit: opts.maxVisit || 60000, timeMs: opts.timeMs || 20000, isCancelled: opts.isCancelled }, function (p, st, name) {
    if (found.length >= max) { full = true; return false; }
    var isDir = st.isDirectory();
    if (kind && (isDir || !kind.test(name))) return;
    if (!match(name)) return;
    found.push({ name: name, dir: isDir, size: isDir ? 0 : st.size, mtime: +st.mtime, parent: path.dirname(p), link: st.isSymbolicLink() || undefined });
  }, function (err, res) {
    if (err) return cb(err);
    cb(null, { results: found, truncated: res.truncated || full, visited: res.visited });
  });
}

// The biggest files below root (storage clean-up).
function largest(root, opts, cb) {
  opts = opts || {};
  var keep = opts.max || 100, top = [];
  walk([root], { maxVisit: opts.maxVisit || 150000, timeMs: opts.timeMs || 40000, isCancelled: opts.isCancelled }, function (p, st, name) {
    if (!st.isFile()) return;
    if (top.length >= keep && st.size <= top[top.length - 1].size) return;
    top.push({ name: name, dir: false, size: st.size, mtime: +st.mtime, parent: path.dirname(p) });
    top.sort(function (a, b) { return b.size - a.size; });
    if (top.length > keep) top.pop();
  }, function (err, res) {
    if (err) return cb(err);
    cb(null, { results: top, truncated: res.truncated, visited: res.visited });
  });
}

// Hashes a file. algos: ['md5', 'sha1', 'sha256']. limit: only the first bytes. onBytes(n) for progress.
function hashFile(p, algos, limit, onBytes, cb) {
  var crypto = require('crypto'), hs = algos.map(function (a) { return crypto.createHash(a); });
  var opts = limit ? { start: 0, end: limit - 1 } : {};
  var rs = fs.createReadStream(p, opts), done = false;
  rs.on('data', function (d) { for (var i = 0; i < hs.length; i++) hs[i].update(d); if (onBytes) onBytes(d.length); });
  rs.on('error', function (e) { if (!done) { done = true; cb(e); } });
  rs.on('end', function () {
    if (done) return; done = true;
    var out = {};
    for (var i = 0; i < algos.length; i++) out[algos[i]] = hs[i].digest('hex');
    cb(null, out);
  });
  return { cancel: function () { if (!done) { done = true; try { rs.destroy(); } catch (e) {} cb(cancelErr()); } } };
}

// Duplicate files below root: same size, then same hash of the first 64 KB, then same SHA-1 of the whole file.
// ctx: isCancelled, onPhase(text, pct), handle setter. Limits keep it gentle on a TV.
function duplicates(root, ctx, cb) {
  var bySize = {}, files = 0;
  ctx.onPhase('scan', 0);
  walk([root], { maxVisit: 150000, timeMs: 60000, isCancelled: ctx.isCancelled }, function (p, st, name) {
    if (!st.isFile() || st.size < 1) return;
    files++;
    (bySize[st.size] = bySize[st.size] || []).push({ name: name, parent: path.dirname(p), size: st.size, mtime: +st.mtime, full: p });
  }, function (err, scan) {
    if (err) return cb(err);
    var groups = [];
    for (var k in bySize) if (bySize.hasOwnProperty(k) && bySize[k].length > 1) groups.push(bySize[k]);
    groups.sort(function (a, b) { return b[0].size - a[0].size; });
    var candidates = [];
    groups.forEach(function (g) { g.forEach(function (f) { candidates.push(f); }); });
    var budget = 4 * 1024 * 1024 * 1024, used = 0, idx = 0;
    // Pass 1: hash of the first 64 KB.
    (function quick(e) {
      if (e) return cb(e);
      if (ctx.isCancelled()) return cb(cancelErr());
      if (idx >= candidates.length) return full();
      var f = candidates[idx++];
      ctx.onPhase('quick', Math.floor(idx * 50 / Math.max(1, candidates.length)));
      ctx.handle = hashFile(f.full, ['md5'], 65536, null, function (he, h) { ctx.handle = null; f.quick = he ? null : h.md5; setImmediate(quick); });
    })();
    function full() {
      var sets = {};
      candidates.forEach(function (f) { if (f.quick) (sets[f.size + ':' + f.quick] = sets[f.size + ':' + f.quick] || []).push(f); });
      var list = [];
      for (var k2 in sets) if (sets.hasOwnProperty(k2) && sets[k2].length > 1) list.push(sets[k2]);
      var flat = [], j = 0;
      list.forEach(function (g) { g.forEach(function (f) { if (f.size > 65536) flat.push(f); else f.sum = f.quick; }); });
      (function deep() {
        if (ctx.isCancelled()) return cb(cancelErr());
        if (j >= flat.length || used > budget) return finish(list);
        var f = flat[j++];
        used += f.size;
        ctx.onPhase('full', 50 + Math.floor(j * 49 / Math.max(1, flat.length)));
        ctx.handle = hashFile(f.full, ['sha1'], 0, null, function (he, h) { ctx.handle = null; f.sum = he ? null : h.sha1; setImmediate(deep); });
      })();
    }
    function finish(list) {
      var out = [], wasted = 0;
      list.forEach(function (g) {
        var bySum = {};
        g.forEach(function (f) { if (f.sum) (bySum[f.sum] = bySum[f.sum] || []).push(f); });
        for (var s in bySum) if (bySum.hasOwnProperty(s) && bySum[s].length > 1) {
          var items = bySum[s].map(function (f) { return { name: f.name, parent: f.parent, size: f.size, mtime: f.mtime }; });
          out.push({ size: items[0].size, items: items });
          wasted += items[0].size * (items.length - 1);
        }
      });
      out.sort(function (a, b) { return b.size * b.items.length - a.size * a.items.length; });
      cb(null, { groups: out.slice(0, 200), wasted: wasted, files: files, truncated: scan.truncated || used > budget || out.length > 200 });
    }
  });
}

module.exports = {
  list: list,
  measure: measure,
  freeName: freeName,
  freeNameBy: freeNameBy,
  inside: inside,
  copyTree: copyTree,
  removeTree: removeTree,
  mkdirp: mkdirp,
  search: search,
  walk: walk,
  largest: largest,
  hashFile: hashFile,
  duplicates: duplicates,
  isProtected: isProtected,
  exists: exists,
  each: each
};
