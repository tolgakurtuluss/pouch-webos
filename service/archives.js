// Archive browsing for the Pouch service: opens an archive once with 7-Zip, keeps its folder tree in
// memory (a few archives at most, since the TV has little RAM) and answers folder listings from it.
// Plain ES5 for Node.js 0.12 (webOS 3) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var S = require('./sevenzip');

var KEEP = 3;

function Archives(opts) {
  this.seven = opts.seven;
  this.log = opts.log || function () {};
  this.cache = [];
  this.pending = {};
}

function keyOf(file, st, password) { return file + '\u0000' + st.size + '\u0000' + (+st.mtime) + '\u0000' + (password || ''); }

// cb(err, { file, tree, info, count, encrypted, unsafe, size, truncated })
Archives.prototype.open = function (file, password, cb) {
  var self = this;
  fs.stat(file, function (err, st) {
    if (err) return cb(err);
    if (!st.isFile()) return cb(codeErr('not a file', 'NOT_ARCHIVE'));
    var key = keyOf(file, st, password);
    for (var i = 0; i < self.cache.length; i++) {
      if (self.cache[i].key === key) {
        var hit = self.cache.splice(i, 1)[0];
        self.cache.push(hit);
        return cb(null, hit.arc);
      }
    }
    if (self.pending[key]) return self.pending[key].push(cb);
    self.pending[key] = [cb];
    var started = Date.now();
    self.seven.list(file, password, function (e, entries) {
      var waiters = self.pending[key]; delete self.pending[key];
      if (e) { waiters.forEach(function (w) { w(e); }); return; }
      var arc = S.buildTree(entries);
      arc.file = file;
      arc.ms = Date.now() - started;
      self.log('opened ' + path.basename(file) + ': ' + arc.count + ' entries in ' + arc.ms + ' ms');
      self.cache.push({ key: key, file: file, arc: arc });
      while (self.cache.length > KEEP) self.cache.shift();
      waiters.forEach(function (w) { w(null, arc); });
    });
  });
};

// Lists one folder inside an archive. inner '' is the archive's root.
Archives.prototype.list = function (file, inner, password, cb) {
  var dir = String(inner || '').replace(/^\/+|\/+$/g, '');
  this.open(file, password, function (err, arc) {
    if (err) return cb(err);
    var kids = arc.tree[dir];
    if (!kids) return cb(codeErr('folder not found in archive', 'ENOENT'));
    cb(null, {
      entries: kids.map(function (n) { return { name: n.name, dir: n.dir, size: n.size, mtime: n.mtime, enc: n.enc || undefined, link: n.link ? true : undefined }; }),
      archive: { count: arc.count, encrypted: arc.encrypted, unsafe: arc.unsafe, size: arc.size, truncated: arc.truncated }
    });
  });
};

// Details of one entry.
Archives.prototype.stat = function (file, inner, password, cb) {
  var p = String(inner || '').replace(/^\/+|\/+$/g, '');
  this.open(file, password, function (err, arc) {
    if (err) return cb(err);
    var n = arc.info[p];
    if (!n && arc.tree[p]) n = { name: p.slice(p.lastIndexOf('/') + 1), dir: true, size: 0, mtime: 0 };
    if (!n) return cb(codeErr('not found in archive', 'ENOENT'));
    var res = { name: n.name, dir: n.dir, size: n.size, packed: n.packed, mtime: n.mtime, enc: !!n.enc, method: n.method || '', link: n.link || '' };
    if (n.dir) {
      // Total of everything under this folder.
      var files = 0, bytes = 0, prefix = p ? p + '/' : '';
      for (var k in arc.info) if (arc.info.hasOwnProperty(k) && k.indexOf(prefix) === 0 && !arc.info[k].dir) { files++; bytes += arc.info[k].size; }
      res.files = files; res.size = bytes;
    }
    cb(null, res);
  });
};

// Drops cached archives under a folder after it changed ('' drops all).
Archives.prototype.forgetUnder = function (dir) {
  var d = String(dir || '');
  this.cache = this.cache.filter(function (c) { return d && c.file.indexOf(d.replace(/\/+$/, '') + '/') !== 0; });
};

function codeErr(msg, code) { var e = new Error(msg); e.code = code; return e; }

module.exports = { Archives: Archives };
