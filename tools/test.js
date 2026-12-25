// Pouch service tests without a TV: the real service runs on this computer with a stand-in webos-service
// module and a 7zz built for this computer (POUCH_7ZZ, or service/bin/7zz-host, see tools/build-7zz.sh).
// Everything happens in a new folder under the system temp folder.
// Plain ES5 so it also runs on Node.js 0.12 (the webOS 3 runtime) and 8.12 (webOS 4 and 5).
'use strict';
var assert = require('assert');
var path = require('path');
var fs = require('fs');
var os = require('os');
var http = require('http');
var spawnSync = require('child_process').spawnSync;
var Module = require('module');

var root = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(__dirname, 'stub', 'node_modules');
Module._initPaths();
var hostZip = process.env.POUCH_7ZZ || path.join(root, 'service', 'bin', '7zz-host');
if (!fs.existsSync(hostZip)) { console.error('No 7zz for this computer: run sh tools/build-7zz.sh host, or set POUCH_7ZZ'); process.exit(1); }
process.env.POUCH_7ZZ = hostZip;

var Core = require(path.join(root, 'app', 'core.js'));
var T = require(path.join(root, 'app', 'i18n.js'));
var S = require(path.join(root, 'service', 'sevenzip.js'));
var F = require(path.join(root, 'service', 'fsops.js'));

var tests = [], asyncTests = [];
function test(name, fn) { tests.push([name, fn]); }
function atest(name, fn) { asyncTests.push([name, fn]); }

// ---------- helpers that need no service ----------
test('kinds', function () {
  assert.strictEqual(Core.kindOf('a.ZIP'), 'archive');
  assert.strictEqual(Core.kindOf('a.tar.gz'), 'archive');
  assert.strictEqual(Core.kindOf('x.mkv'), 'video');
  assert.strictEqual(Core.kindOf('README'), 'text');
  assert.strictEqual(Core.kindOf('photo.JPG'), 'image');
  assert.strictEqual(Core.kindOf('x', true), 'folder');
  assert.strictEqual(Core.kindOf('a.bin'), 'file');
});
test('sizes and stems', function () {
  assert.strictEqual(Core.size(0), '0 B');
  assert.strictEqual(Core.size(1536), '1.50 KB');
  assert.strictEqual(Core.size(5 * 1024 * 1024 * 1024), '5.00 GB');
  assert.strictEqual(Core.stem('backup.tar.gz'), 'backup');
  assert.strictEqual(Core.stem('a.b.zip'), 'a.b');
  assert.strictEqual(Core.stem('noext'), 'noext');
});
test('natural sort, folders first, hidden filter', function () {
  var list = Core.arrange([{ name: 'file10' }, { name: 'File2' }, { name: 'z', dir: true }, { name: '.x' }], { sort: 'name' });
  assert.deepEqual(list.map(function (e) { return e.name; }), ['z', 'File2', 'file10']);
  var bySize = Core.arrange([{ name: 'a', size: 5 }, { name: 'b', size: 1 }], { sort: 'size', desc: true });
  assert.strictEqual(bySize[0].name, 'a');
});
test('paths and crumbs', function () {
  assert.strictEqual(Core.parent('/a/b'), '/a');
  assert.strictEqual(Core.parent('/a'), '/');
  assert.strictEqual(Core.parent('a/b'), 'a');
  assert.strictEqual(Core.parent('a'), '');
  var c = Core.crumbs({ path: '/tmp/usb/sda/sda1/x.zip', arc: { file: '/tmp/usb/sda/sda1/x.zip', inner: 'd/e' } }, '/tmp/usb/sda/sda1', 'USB');
  assert.deepEqual(c.map(function (p) { return p.label; }), ['USB', 'x.zip', 'd', 'e']);
});
test('both languages have every string', function () {
  Object.keys(T.strings.en).forEach(function (k) { assert.ok(T.strings.tr[k], 'tr missing ' + k); });
  Object.keys(T.strings.tr).forEach(function (k) { assert.ok(T.strings.en[k], 'en missing ' + k); });
});
test('7-Zip list output parsing and tree', function () {
  var txt = 'Path = a/b.txt\nSize = 5\nPacked Size = \nModified = 2026-01-02 03:04:05.1234567\nAttributes = A -rw-r--r--\nEncrypted = +\n\n' +
    'Path = ../evil\nSize = 1\nFolder = -\n\nPath = /abs\nSize = 1\n\nPath = c\nFolder = +\nSize = 0\n';
  var e = S.parseList(txt);
  assert.strictEqual(e.length, 4);
  assert.strictEqual(e[0].enc, true);
  assert.strictEqual(e[3].dir, true);
  var t = S.buildTree(e);
  assert.strictEqual(t.unsafe, 2);
  assert.deepEqual(t.tree[''].map(function (n) { return n.name; }).sort(), ['a', 'c']);
  assert.strictEqual(t.tree.a[0].name, 'b.txt');
  assert.strictEqual(t.encrypted, 1);
});
test('safe names', function () {
  assert.ok(S.safeName('a/b'));
  assert.ok(!S.safeName('../a'));
  assert.ok(!S.safeName('a/../../b'));
  assert.ok(!S.safeName('/etc/x'));
  assert.ok(!S.safeName('C:/x'));
});
test('protected paths', function () {
  ['/', '/etc', '/tmp/usb/sda/sda1', '/media/developer/apps/usr/palm/applications/com.x', '/media/internal'].forEach(function (p) { assert.ok(F.isProtected(p), p); });
  ['/tmp/usb/sda/sda1/Movies', '/media/internal/Downloads', '/home/root/x'].forEach(function (p) { assert.ok(!F.isProtected(p), p); });
});

// ---------- the service ----------
var tmp = path.join(os.tmpdir(), 'pouch-test-' + process.pid + '-' + Date.now());
fs.mkdirSync(tmp);
var Service = require('webos-service');
require(path.join(root, 'service', 'index.js'));

function callM(method, payload, cb) { Service.callMethod(method, payload, cb); }
function write(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); }
function mkdirp(d) { if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }
function z(args, cwd) {
  var r = spawnSync(hostZip, args, { cwd: cwd || tmp, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('7zz ' + args.join(' ') + ': ' + r.stderr);
}
function waitTask(id, cb) {
  var h = null, ended = false;
  h = Service.callMethod('tasks', { subscribe: true }, function (r) {
    var t = (r.tasks || []).filter(function (x) { return x.id === id; })[0];
    if (ended || !t || (t.state !== 'done' && t.state !== 'failed' && t.state !== 'cancelled')) return;
    ended = true;
    setTimeout(function () { h.cancel(); cb(t); }, 0);
  }, true);
}
function runTask(p, cb) { callM('task', p, function (r) { if (!r.returnValue) return cb(null, r); waitTask(r.id, function (t) { cb(t); }); }); }
function names(dir) { return fs.readdirSync(dir).sort(); }

var src = path.join(tmp, 'src');
write(path.join(src, 'a.txt'), 'alpha');
write(path.join(src, 'docs', 'b.txt'), 'bravo');
write(path.join(src, 'docs', 'deep', 'c.txt'), 'charlie');
z(['a', '-tzip', path.join(tmp, 'plain.zip'), '.', '-bso0', '-bsp0'], src);
z(['a', '-t7z', '-mhe=on', '-psecret', path.join(tmp, 'hidden.7z'), '.', '-bso0', '-bsp0'], src);
z(['a', '-tzip', '-mem=AES256', '-psecret', path.join(tmp, 'aes.zip'), '.', '-bso0', '-bsp0'], src);
z(['a', '-ttar', path.join(tmp, 'plain.tar'), '.', '-bso0', '-bsp0'], src);
z(['a', '-tgzip', path.join(tmp, 'plain.tgz'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp);
z(['a', '-txz', path.join(tmp, 'plain.tar.xz'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp);
z(['a', '-tbzip2', path.join(tmp, 'plain.tbz2'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp);
// A ZIP with a "../" entry (zip-slip), written by hand.
(function () {
  var name = new Buffer('../escaped.txt'), data = new Buffer('bad'), crc = 0xFFFFFFFF;
  var table = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  for (var i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8);
  crc = (crc ^ 0xFFFFFFFF) >>> 0;
  var lh = new Buffer(30); lh.fill(0); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(3, 18); lh.writeUInt32LE(3, 22); lh.writeUInt16LE(name.length, 26);
  var ch = new Buffer(46); ch.fill(0); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(3, 20); ch.writeUInt32LE(3, 24); ch.writeUInt16LE(name.length, 28);
  var cdOff = 30 + name.length + 3, cdLen = 46 + name.length;
  var end = new Buffer(22); end.fill(0); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(cdLen, 12); end.writeUInt32LE(cdOff, 16);
  fs.writeFileSync(path.join(tmp, 'slip.zip'), Buffer.concat([lh, name, data, ch, name, end]));
})();

atest('status: 7-Zip runs, file server is up', function (done) {
  callM('status', {}, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.ok(r.sevenZip.ok, r.sevenZip.error);
    assert.ok(/^\d+\.\d+$/.test(r.sevenZip.version));
    assert.ok(r.http.port > 0);
    done();
  });
});
atest('webos-service built-ins (info, quit) are not replaced by Pouch methods', function (done) {
  callM('info', {}, function (r) {
    assert.ok(r.commands, 'info should be the built-in method list');
    assert.ok(r.commands['/status'] && r.commands['/list'], JSON.stringify(r));
    done();
  });
});
atest('list a folder', function (done) {
  callM('list', { path: src }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    var byName = {}; r.entries.forEach(function (e) { byName[e.name] = e; });
    assert.ok(byName.docs.dir);
    assert.strictEqual(byName['a.txt'].size, 5);
    done();
  });
});
atest('list refuses a relative path', function (done) {
  callM('list', { path: 'etc' }, function (r) { assert.strictEqual(r.returnValue, false); assert.strictEqual(r.errorCode, 'BAD_PATH'); done(); });
});
['plain.zip', 'plain.tar', 'plain.tgz', 'plain.tar.xz', 'plain.tbz2'].forEach(function (name) {
  atest('browse ' + name + ' like a folder', function (done) {
    callM('list', { path: path.join(tmp, name), archive: true, inner: '' }, function (r) {
      assert.ok(r.returnValue, r.errorText);
      var top = r.entries.map(function (e) { return e.name; }).sort();
      assert.deepEqual(top, ['a.txt', 'docs']);
      callM('list', { path: path.join(tmp, name), archive: true, inner: 'docs/deep' }, function (r2) {
        assert.ok(r2.returnValue, r2.errorText);
        assert.deepEqual(r2.entries.map(function (e) { return e.name; }), ['c.txt']);
        done();
      });
    });
  });
});
atest('7z with hidden names asks for the password', function (done) {
  callM('list', { path: path.join(tmp, 'hidden.7z'), archive: true }, function (r) {
    assert.strictEqual(r.returnValue, false);
    assert.strictEqual(r.errorCode, 'BAD_PASSWORD');
    callM('list', { path: path.join(tmp, 'hidden.7z'), archive: true, password: 'wrong' }, function (r2) {
      assert.strictEqual(r2.errorCode, 'BAD_PASSWORD');
      callM('list', { path: path.join(tmp, 'hidden.7z'), archive: true, password: 'secret' }, function (r3) {
        assert.ok(r3.returnValue, r3.errorText);
        assert.strictEqual(r3.entries.length, 2);
        done();
      });
    });
  });
});
atest('AES ZIP lists without a password but marks entries encrypted', function (done) {
  callM('list', { path: path.join(tmp, 'aes.zip'), archive: true }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.ok(r.archive.encrypted >= 3);
    done();
  });
});
atest('extract AES ZIP: wrong password leaves nothing behind, right one works', function (done) {
  var dest = path.join(tmp, 'out-aes'); mkdirp(dest);
  runTask({ type: 'extract', archive: path.join(tmp, 'aes.zip'), entries: [], dest: dest, password: 'nope' }, function (t) {
    assert.strictEqual(t.state, 'failed');
    assert.strictEqual(t.errCode, 'BAD_PASSWORD');
    assert.deepEqual(names(dest), []);
    runTask({ type: 'extract', archive: path.join(tmp, 'aes.zip'), entries: [], dest: dest, password: 'secret' }, function (t2) {
      assert.strictEqual(t2.state, 'done', t2.error);
      assert.strictEqual(fs.readFileSync(path.join(dest, 'docs', 'deep', 'c.txt'), 'utf8'), 'charlie');
      done();
    });
  });
});
atest('extract selected entries from inside an archive folder drops the folder prefix', function (done) {
  var dest = path.join(tmp, 'out-sel'); mkdirp(dest);
  runTask({ type: 'extract', archive: path.join(tmp, 'plain.tar.xz'), entries: ['docs/b.txt', 'docs/deep'], base: 'docs', dest: dest }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.deepEqual(names(dest), ['b.txt', 'deep']);
    assert.strictEqual(fs.readFileSync(path.join(dest, 'deep', 'c.txt'), 'utf8'), 'charlie');
    // Again: the names are taken, so new ones are made.
    runTask({ type: 'extract', archive: path.join(tmp, 'plain.zip'), entries: ['docs/b.txt'], base: 'docs', dest: dest }, function (t2) {
      assert.strictEqual(t2.state, 'done', t2.error);
      assert.deepEqual(names(dest), ['b (2).txt', 'b.txt', 'deep']);
      done();
    });
  });
});
atest('extract all into a new folder', function (done) {
  runTask({ type: 'extract', archive: path.join(tmp, 'plain.tgz'), entries: [], dest: tmp, newFolder: 'plain' }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(t.result.dir, path.join(tmp, 'plain'));
    assert.deepEqual(names(path.join(tmp, 'plain')), ['a.txt', 'docs']);
    done();
  });
});
atest('zip-slip entry never lands outside', function (done) {
  var dest = path.join(tmp, 'slipbox', 'inner'); mkdirp(dest);
  callM('list', { path: path.join(tmp, 'slip.zip'), archive: true }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.strictEqual(r.archive.unsafe, 1);
    runTask({ type: 'extract', archive: path.join(tmp, 'slip.zip'), entries: [], dest: dest }, function () {
      assert.ok(!fs.existsSync(path.join(tmp, 'slipbox', 'escaped.txt')));
      assert.ok(!fs.existsSync(path.join(tmp, 'escaped.txt')));
      done();
    });
  });
});
atest('compress to ZIP and 7z with a password, then read back', function (done) {
  var out = path.join(tmp, 'made'); mkdirp(out);
  runTask({ type: 'compress', items: [path.join(src, 'a.txt'), path.join(src, 'docs')], dest: out, name: 'bundle', format: 'zip', password: 'pw1' }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    runTask({ type: 'compress', items: [path.join(src, 'docs')], dest: out, name: 'bundle', format: '7z', password: 'pw2', level: 1 }, function (t2) {
      assert.strictEqual(t2.state, 'done', t2.error);
      assert.deepEqual(names(out), ['bundle.7z', 'bundle.zip']);
      callM('list', { path: path.join(out, 'bundle.7z'), archive: true }, function (r) {
        assert.strictEqual(r.errorCode, 'BAD_PASSWORD');
        callM('list', { path: path.join(out, 'bundle.zip'), archive: true, inner: 'docs' }, function (r2) {
          assert.ok(r2.returnValue, r2.errorText);
          assert.deepEqual(r2.entries.map(function (e) { return e.name; }).sort(), ['b.txt', 'deep']);
          assert.ok(r2.entries.every(function (e) { return e.dir || e.enc; }));
          done();
        });
      });
    });
  });
});
atest('copy, move and delete inside the test folder', function (done) {
  var a = path.join(tmp, 'ops-a'), b = path.join(tmp, 'ops-b'); mkdirp(a); mkdirp(b);
  runTask({ type: 'copy', items: [path.join(src, 'docs'), path.join(src, 'a.txt')], dest: a }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.deepEqual(names(a), ['a.txt', 'docs']);
    assert.strictEqual(fs.readFileSync(path.join(a, 'docs', 'deep', 'c.txt'), 'utf8'), 'charlie');
    runTask({ type: 'copy', items: [path.join(a, 'a.txt')], dest: a }, function () {
      assert.deepEqual(names(a), ['a (2).txt', 'a.txt', 'docs']);
      runTask({ type: 'move', items: [path.join(a, 'docs')], dest: b }, function (t3) {
        assert.strictEqual(t3.state, 'done', t3.error);
        assert.deepEqual(names(a), ['a (2).txt', 'a.txt']);
        assert.deepEqual(names(b), ['docs']);
        runTask({ type: 'delete', items: [path.join(b, 'docs'), path.join(a, 'a (2).txt')] }, function (t4) {
          assert.strictEqual(t4.state, 'done', t4.error);
          assert.deepEqual(names(b), []);
          assert.deepEqual(names(a), ['a.txt']);
          done();
        });
      });
    });
  });
});
atest('a folder cannot be copied into itself', function (done) {
  runTask({ type: 'copy', items: [src], dest: path.join(src, 'docs') }, function (t) {
    assert.strictEqual(t.state, 'failed');
    assert.strictEqual(t.errCode, 'INTO_ITSELF');
    done();
  });
});
atest('mkdir and rename', function (done) {
  callM('mkdir', { dir: tmp, name: 'newdir' }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    callM('mkdir', { dir: tmp, name: '../x' }, function (r2) {
      assert.strictEqual(r2.returnValue, false);
      callM('rename', { path: path.join(tmp, 'newdir'), name: 'renamed' }, function (r3) {
        assert.ok(r3.returnValue, r3.errorText);
        assert.ok(fs.existsSync(path.join(tmp, 'renamed')));
        done();
      });
    });
  });
});
atest('search finds files and folders by name', function (done) {
  callM('search', { path: tmp, q: 'c.TXT' }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.ok(r.results.length >= 2);
    assert.ok(r.results.every(function (x) { return /c\.txt/i.test(x.name); }));
    done();
  });
});
atest('preview a file inside an archive through the local file server, with byte ranges', function (done) {
  callM('preview', { path: path.join(tmp, 'aes.zip'), archive: true, inner: 'docs/deep/c.txt', password: 'secret' }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    var u = require('url').parse(r.url);
    assert.strictEqual(u.hostname, '127.0.0.1');
    http.get({ host: '127.0.0.1', port: u.port, path: u.path, headers: { Range: 'bytes=2-' } }, function (res) {
      var body = '';
      res.on('data', function (d) { body += d; });
      res.on('end', function () {
        assert.strictEqual(res.statusCode, 206);
        assert.strictEqual(body, 'arlie');
        assert.strictEqual(res.headers['access-control-allow-origin'], '*');
        // n=<bytes>: just the start of the file (used by the text viewer).
        http.get({ host: '127.0.0.1', port: u.port, path: u.path + '&n=3' }, function (res3) {
          var b3 = '';
          res3.on('data', function (d) { b3 += d; });
          res3.on('end', function () { assert.strictEqual(b3, 'cha'); });
        });
        // Without the token: refused.
        http.get({ host: '127.0.0.1', port: u.port, path: '/f?p=' + encodeURIComponent(path.join(src, 'a.txt')) }, function (res2) {
          assert.strictEqual(res2.statusCode, 403);
          res2.resume();
          done();
        });
      });
    });
  });
});
atest('places list includes the whole system', function (done) {
  callM('places', {}, function (r) {
    assert.ok(r.returnValue);
    assert.ok(r.places.some(function (p) { return p.kind === 'root'; }));
    done();
  });
});
atest('cancel a running copy', function (done) {
  var big = path.join(tmp, 'big'); mkdirp(big);
  var chunk = new Buffer(1024 * 1024); chunk.fill(7);
  for (var i = 0; i < 40; i++) fs.writeFileSync(path.join(big, 'f' + i), chunk);
  var dest = path.join(tmp, 'big-copy'); mkdirp(dest);
  callM('task', { type: 'copy', items: [big], dest: dest }, function (r) {
    assert.ok(r.returnValue);
    setTimeout(function () { callM('cancel', { id: r.id }, function () {}); }, 5);
    waitTask(r.id, function (t) {
      assert.ok(t.state === 'cancelled' || t.state === 'done', t.state);
      done();
    });
  });
});

// ---------- runner ----------
var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + '\n     ' + (e.stack || e)); }
});
var i = 0;
(function next() {
  if (i >= asyncTests.length) {
    console.log((tests.length + asyncTests.length - failed) + '/' + (tests.length + asyncTests.length) + ' passed on Node.js ' + process.version + ' (test files in ' + tmp + ')');
    process.exit(failed ? 1 : 0);
  }
  var t = asyncTests[i++], finished = false;
  var timer = setTimeout(function () { if (!finished) { finished = true; failed++; console.log('FAIL ' + t[0] + ' (timeout)'); next(); } }, 30000);
  var d = require('domain').create();
  d.on('error', function (e) { if (finished) return; finished = true; clearTimeout(timer); failed++; console.log('FAIL ' + t[0] + '\n     ' + (e.stack || e)); next(); });
  d.run(function () {
    t[1](function () { if (finished) return; finished = true; clearTimeout(timer); console.log('ok   ' + t[0]); next(); });
  });
})();
