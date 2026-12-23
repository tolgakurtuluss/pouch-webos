// 7-Zip wrapper for the Pouch service: list, test, extract and create archives with the bundled 7zz binary.
// Plain ES5 for Node.js 0.12 (webOS 3) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawn;

// Formats that are a compressed tar: 7-Zip opens them as one layer, so the tar inside is read through a pipe.
var TAR_LAYER = /\.(tar\.gz|tgz|tar\.bz2|tbz2|tbz|tar\.xz|txz|tar\.zst|tzst|tar\.lzma|tlz|tar\.z)$/i;
// Files Pouch opens like folders.
var ARCHIVE = /\.(zip|7z|tar|tar\.gz|tgz|tar\.bz2|tbz2|tbz|tar\.xz|txz|tar\.zst|tzst|tar\.lzma|tlz|gz|bz2|xz|zst|lzma|apk|jar|war|xpi|ipk|deb|rar|iso|cab|rpm|cpio|wim|arj|lzh|z)$/i;

function isArchive(name) { return ARCHIVE.test(name || ''); }
function isTarLayer(name) { return TAR_LAYER.test(name || ''); }

function SevenZip(opts) {
  opts = opts || {};
  this.candidates = opts.candidates || [];
  this.copyDirs = opts.copyDirs || [];
  this.log = opts.log || function () {};
  this.bin = '';
  this.version = '';
  this.threads = opts.threads || 2;
}

// Finds a runnable 7zz. The packed file may lose its exec bit on some installs, so it is made
// executable in place, or copied to a writable folder and made executable there.
SevenZip.prototype.init = function (cb) {
  var self = this, list = this.candidates.slice();
  function tryNext() {
    if (!list.length) return copyOut();
    var p = list.shift();
    if (!exists(p)) return tryNext();
    try { fs.chmodSync(p, 493); } catch (e) {}
    self._probe(p, function (ok) { if (ok) return cb(null, p); tryNext(); });
  }
  function copyOut() {
    var src = null;
    for (var i = 0; i < self.candidates.length; i++) if (exists(self.candidates[i])) { src = self.candidates[i]; break; }
    if (!src) return cb(new Error('7zz not found'));
    var dirs = self.copyDirs.slice();
    (function nextDir() {
      if (!dirs.length) return cb(new Error('7zz cannot run here'));
      var d = dirs.shift(), dest = path.join(d, '7zz');
      try {
        mkdirp(d);
        fs.writeFileSync(dest, fs.readFileSync(src));
        fs.chmodSync(dest, 493);
      } catch (e) { self.log('7zz copy to ' + d + ': ' + e.message); return nextDir(); }
      self._probe(dest, function (ok) { if (ok) return cb(null, dest); nextDir(); });
    })();
  }
  tryNext();
};

SevenZip.prototype._probe = function (p, cb) {
  var self = this, out = '', done = false;
  var child;
  try { child = spawn(p, ['i'], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return cb(false); }
  child.on('error', function () { if (!done) { done = true; cb(false); } });
  child.stdout.on('data', function (d) { if (out.length < 4096) out += d; });
  child.on('close', function (code) {
    if (done) return; done = true;
    var m = /7-Zip[^\n]*?(\d+\.\d+)/.exec(out);
    if (code === 0 && m) { self.bin = p; self.version = m[1]; }
    cb(code === 0 && !!m);
  });
};

function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }
function mkdirp(d) {
  if (exists(d)) return;
  mkdirp(path.dirname(d));
  try { fs.mkdirSync(d); } catch (e) { if (!exists(d)) throw e; }
}

// Runs 7zz. opts: cwd, onProgress(percent, current), pipeFrom (args of a first 7zz whose stdout feeds this one).
// Returns a handle with cancel(). cb(err, {code, stdout, stderr}).
SevenZip.prototype.run = function (args, opts, cb) {
  opts = opts || {};
  var self = this, procs = [], out = '', err = '', finished = false, cancelled = false, closed = 0, codes = [];
  if (!this.bin) { setTimeout(function () { cb(new Error('7zz not available')); }, 0); return { cancel: function () {} }; }
  var withThreads = function (a) { return a[0] === 'i' ? a : [a[0], '-mmt' + self.threads].concat(a.slice(1)); };
  var first = null;
  if (opts.pipeFrom) {
    first = spawn(this.bin, withThreads(opts.pipeFrom), { cwd: opts.cwd || '/', stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(first);
  }
  var main = spawn(this.bin, withThreads(args), { cwd: opts.cwd || '/', stdio: [first ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  procs.push(main);
  if (first) {
    first.stdout.pipe(main.stdin);
    main.stdin.on('error', function () {});
    first.stderr.on('data', function (d) { if (err.length < 65536) err += d; });
  }
  var lastPct = -1, buf = '';
  main.stdout.on('data', function (d) {
    var s = String(d);
    if (opts.keepStdout !== false && out.length < (opts.maxStdout || 64 * 1024 * 1024)) out += s;
    if (opts.onProgress) {
      buf = (buf + s).slice(-400);
      // -bsp1 progress: "  42% 12 - folder/file.txt" redrawn with backspaces.
      var parts = buf.split(/[\b\r\n]+/), m = null;
      for (var i = parts.length - 1; i >= 0 && !m; i--) m = /(\d{1,3})%(?:\s+\d+)?(?:\s+[-+U=.]\s+(.*))?/.exec(parts[i]);
      if (m) {
        var pct = Math.min(100, +m[1]);
        if (pct !== lastPct || m[2]) { lastPct = pct; opts.onProgress(pct, (m[2] || '').replace(/\s+$/, '')); }
      }
    }
  });
  main.stderr.on('data', function (d) { if (err.length < 65536) err += d; });
  function onClose() {
    closed++;
    if (closed < procs.length || finished) return;
    finished = true;
    var code = codes[codes.length - 1];
    var res = { code: code, stdout: out, stderr: err, cancelled: cancelled };
    if (cancelled) return cb(cancelErr(), res);
    // In a pipe, a failed first 7zz (e.g. wrong password) shows as a broken tar in the second one.
    if (first && codes[0] !== 0 && codes[0] !== undefined) return cb(sevenError(codes[0], err), res);
    if (code !== 0 && code !== 1) return cb(sevenError(code, err), res);
    cb(null, res);
  }
  procs.forEach(function (p, idx) {
    p.on('error', function (e) { err += String(e.message); });
    p.on('close', function (code) { codes[idx] = code; onClose(); });
  });
  return {
    cancel: function () {
      cancelled = true;
      procs.forEach(function (p) { try { p.kill('SIGTERM'); } catch (e) {} });
      setTimeout(function () { procs.forEach(function (p) { try { p.kill('SIGKILL'); } catch (e) {} }); }, 3000);
    }
  };
};

function cancelErr() { var e = new Error('cancelled'); e.code = 'CANCELLED'; return e; }
function sevenError(code, stderr) {
  var text = String(stderr || '').replace(/\s+/g, ' ').trim();
  var e = new Error(text || ('7-Zip exit code ' + code));
  e.exitCode = code;
  if (/Wrong password|encrypted archive|Data Error in encrypted/i.test(text)) e.code = 'BAD_PASSWORD';
  else if (/Cannot open the file as archive|Cannot open the file as \[|is not archive|Unexpected end/i.test(text)) e.code = 'NOT_ARCHIVE';
  else if (/No space left|Disk full|There is not enough space/i.test(text)) e.code = 'NO_SPACE';
  else if (/Can not allocate|Not enough memory/i.test(text) || code === 8) e.code = 'NO_MEMORY';
  else if (/Permission denied|Access is denied|Read-only file system/i.test(text)) e.code = 'NO_ACCESS';
  return e;
}

// Password switch: always given, so 7zz never stops to ask on the console.
function pw(p) { return '-p' + (p || ''); }

// Parses `7zz l -slt -ba` output into entries.
function parseList(text) {
  var entries = [], cur = null;
  var lines = String(text).split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (!line) { if (cur && cur.Path !== undefined) entries.push(cur); cur = null; continue; }
    var eq = line.indexOf(' = ');
    if (eq < 0) { if (/ =$/.test(line)) { if (!cur) cur = {}; cur[line.slice(0, -2)] = ''; } continue; }
    if (!cur) cur = {};
    cur[line.slice(0, eq)] = line.slice(eq + 3);
  }
  if (cur && cur.Path !== undefined) entries.push(cur);
  return entries.map(function (r) {
    var attr = r.Attributes || '', mode = r.Mode || '';
    var dir = r.Folder === '+' || /^D/.test(attr) || /^d/.test(mode) || /drwx/.test(attr);
    var link = r['Symbolic Link'] || (/^l/.test(mode) || / l[rwx-]{9}/.test(attr) ? 'link' : '');
    var mt = r.Modified ? Date.parse(r.Modified.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')) : 0;
    return {
      path: r.Path,
      dir: !!dir,
      size: +r.Size || 0,
      packed: r['Packed Size'] === '' || r['Packed Size'] === undefined ? -1 : +r['Packed Size'],
      mtime: isNaN(mt) ? 0 : mt,
      enc: r.Encrypted === '+',
      method: r.Method || '',
      link: link || ''
    };
  });
}

// Is an entry name safe to write: no absolute paths, no "..", no drive letters.
function safeName(p) {
  var n = String(p || '').replace(/\\/g, '/');
  if (!n || n.charAt(0) === '/' || /^[a-zA-Z]:/.test(n)) return false;
  var parts = n.split('/');
  for (var i = 0; i < parts.length; i++) if (parts[i] === '..') return false;
  return true;
}

// Turns a flat entry list into a folder tree: { '': [children of root], 'a': [...], 'a/b': [...] }.
function buildTree(entries, limit) {
  limit = limit || 300000;
  var dirs = { '': {} }, info = {}, unsafe = 0, enc = 0, total = 0, size = 0, truncated = false;
  function ensureDir(d) {
    if (dirs[d]) return;
    dirs[d] = {};
    var parent = d.lastIndexOf('/') < 0 ? '' : d.slice(0, d.lastIndexOf('/'));
    ensureDir(parent);
    var name = d.slice(d.lastIndexOf('/') + 1);
    if (!dirs[parent][name]) dirs[parent][name] = { name: name, dir: true, size: 0, mtime: 0, enc: false, implicit: true };
  }
  for (var i = 0; i < entries.length; i++) {
    if (total >= limit) { truncated = true; break; }
    var e = entries[i];
    var p = String(e.path).replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '');
    if (!p || p === '.') continue;
    if (!safeName(p)) { unsafe++; continue; }
    total++;
    if (e.enc) enc++;
    if (!e.dir) size += e.size;
    var slash = p.lastIndexOf('/'), parent = slash < 0 ? '' : p.slice(0, slash), name = p.slice(slash + 1);
    ensureDir(parent);
    if (e.dir) ensureDir(p);
    var node = { name: name, dir: e.dir, size: e.size, packed: e.packed, mtime: e.mtime, enc: e.enc, method: e.method, link: e.link };
    dirs[parent][name] = node;
    info[p] = node;
  }
  var tree = {};
  for (var k in dirs) if (dirs.hasOwnProperty(k)) {
    var arr = [];
    for (var n in dirs[k]) if (dirs[k].hasOwnProperty(n)) arr.push(dirs[k][n]);
    tree[k] = arr;
  }
  return { tree: tree, info: info, count: total, unsafe: unsafe, encrypted: enc, size: size, truncated: truncated };
}

// Args to read an archive, for both plain archives and compressed tars (two 7zz joined by a pipe).
function readerArgs(file, password) {
  if (isTarLayer(file)) return { pipeFrom: ['x', '-so', '-bd', pw(password), '--', file], src: ['-si', '-ttar'] };
  return { pipeFrom: null, src: [file] };
}

SevenZip.prototype.list = function (file, password, cb) {
  var r = readerArgs(file, password);
  var args = ['l', '-slt', '-ba', '-sccUTF-8', pw(password)].concat(r.pipeFrom ? r.src : ['--'].concat(r.src));
  return this.run(args, { pipeFrom: r.pipeFrom, maxStdout: 96 * 1024 * 1024 }, function (err, res) {
    if (err) return cb(err);
    var entries = parseList(res.stdout);
    if (!entries.length && /ERROR|Can not open|Cannot open/i.test(res.stderr)) return cb(sevenError(res.code, res.stderr));
    cb(null, entries);
  });
};

// Checks a password on one encrypted entry (quick for ZIP; 7z with hidden names already fails at listing).
SevenZip.prototype.testPassword = function (file, entry, password, cb) {
  var r = readerArgs(file, password);
  var args = ['t', '-bd', pw(password)].concat(r.pipeFrom ? r.src.concat(['--', entry]) : ['--', file, entry]);
  return this.run(args, { pipeFrom: r.pipeFrom }, function (err) { cb(err); });
};

// Extracts all or some entries into dest. Entries keep their full path inside dest.
SevenZip.prototype.extract = function (file, dest, entries, password, onProgress, cb) {
  var r = readerArgs(file, password);
  var args = ['x', '-y', '-aou', '-bso0', '-bsp1', '-sccUTF-8', pw(password), '-o' + dest];
  args = args.concat(r.pipeFrom ? r.src.concat(['--']) : ['--', file]).concat(entries || []);
  return this.run(args, { pipeFrom: r.pipeFrom, onProgress: onProgress, keepStdout: false }, cb);
};

// Creates an archive from names relative to cwd. opts: format zip|7z, level 1..9, password, onProgress.
SevenZip.prototype.create = function (out, cwd, names, opts, cb) {
  var fmt = opts.format === '7z' ? '7z' : 'zip';
  var args = ['a', '-t' + fmt, '-mx=' + (opts.level || (fmt === '7z' ? 3 : 5)), '-snl', '-bso0', '-bsp1', '-sccUTF-8'];
  if (opts.password) {
    args.push(pw(opts.password));
    args.push(fmt === 'zip' ? '-mem=AES256' : '-mhe=on');
  }
  args = args.concat(['--', out]).concat(names);
  return this.run(args, { cwd: cwd, onProgress: opts.onProgress, keepStdout: false }, cb);
};

module.exports = {
  SevenZip: SevenZip,
  parseList: parseList,
  buildTree: buildTree,
  safeName: safeName,
  isArchive: isArchive,
  isTarLayer: isTarLayer,
  sevenError: sevenError
};
