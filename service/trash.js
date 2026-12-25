// Recycle bin for the Pouch service: a hidden ".pouch-trash" folder at the root of each drive.
// Deleting moves an item there (a rename on the same drive, so it is instant); it can be restored to where it was.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var F = require('./fsops');

var DIR = '.pouch-trash';

function trashDir(root) { return path.join(root, DIR); }

function ensure(root, cb) {
  var t = trashDir(root);
  F.mkdirp(path.join(t, 'files'), function (e) {
    if (e) return cb(e);
    F.mkdirp(path.join(t, 'info'), cb);
  });
}

// Moves one item into the drive's trash. cb(err, entry). err.code EXDEV when it is on another file system.
function put(root, item, cb) {
  ensure(root, function (e) {
    if (e) return cb(e);
    fs.lstat(item, function (se, st) {
      if (se) return cb(se);
      var id = Date.now() + '-' + Math.floor(Math.random() * 1e9).toString(36);
      var info = { id: id, name: path.basename(item), orig: item, deleted: Date.now(), dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size };
      fs.writeFile(path.join(trashDir(root), 'info', id + '.json'), JSON.stringify(info), function (we) {
        if (we) return cb(we);
        fs.rename(item, path.join(trashDir(root), 'files', id), function (re) {
          if (re) { fs.unlink(path.join(trashDir(root), 'info', id + '.json'), function () { cb(re); }); return; }
          cb(null, info);
        });
      });
    });
  });
}

// Lists what is in a drive's trash, newest first.
function list(root, cb) {
  var infoDir = path.join(trashDir(root), 'info');
  fs.readdir(infoDir, function (err, names) {
    if (err) return cb(null, []);
    var out = [];
    F.each(names.filter(function (n) { return /\.json$/.test(n); }), 8, function (n, done) {
      fs.readFile(path.join(infoDir, n), 'utf8', function (e, txt) {
        if (e) return done();
        var o = null; try { o = JSON.parse(txt); } catch (x) {}
        if (o && o.id && F.exists(path.join(trashDir(root), 'files', o.id))) out.push(o);
        done();
      });
    }, function () {
      out.sort(function (a, b) { return b.deleted - a.deleted; });
      cb(null, out);
    });
  });
}

function readInfo(root, id) {
  try { return JSON.parse(fs.readFileSync(path.join(trashDir(root), 'info', id + '.json'), 'utf8')); } catch (e) { return null; }
}
function validId(id) { return /^[0-9]+-[0-9a-z]+$/.test(String(id || '')); }

// Puts an item back where it was (under a free name if that name is taken again). cb(err, newPath).
function restore(root, id, cb) {
  if (!validId(id)) return cb(codeErr('bad id', 'BAD_ID'));
  var info = readInfo(root, id);
  if (!info) return cb(codeErr('not in trash', 'ENOENT'));
  var dir = path.dirname(info.orig);
  F.mkdirp(dir, function (e) {
    if (e) return cb(e);
    var target = path.join(dir, F.freeName(dir, path.basename(info.orig)));
    fs.rename(path.join(trashDir(root), 'files', id), target, function (re) {
      if (re) return cb(re);
      fs.unlink(path.join(trashDir(root), 'info', id + '.json'), function () { cb(null, target); });
    });
  });
}

// Deletes one trashed item for good.
function purge(root, id, ctx, cb) {
  if (!validId(id)) return cb(codeErr('bad id', 'BAD_ID'));
  F.removeTree(path.join(trashDir(root), 'files', id), ctx, function (e) {
    if (e) return cb(e);
    fs.unlink(path.join(trashDir(root), 'info', id + '.json'), function () { cb(null); });
  });
}

function codeErr(msg, code) { var e = new Error(msg); e.code = code; return e; }

module.exports = { DIR: DIR, put: put, list: list, restore: restore, purge: purge, trashDir: trashDir, validId: validId };
