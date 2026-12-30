// Pouch service tests without a TV: the real service runs on this computer with a stand-in webos-service
// module and a 7zz built for this computer (POUCH_7ZZ, or service/bin/7zz-host, see tools/build-7zz.sh).
// Everything happens in a new folder under the system temp folder.
// Plain ES5 that runs on Node.js 0.10 (webOS 1-2), 0.12 (webOS 3-4), 8.12 (webOS 5-6) and later.
'use strict';
var assert = require('assert');
var path = require('path');
var fs = require('fs');
var os = require('os');
var http = require('http');
var crypto = require('crypto');
var spawn = require('child_process').spawn;
var Module = require('module');

var root = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(__dirname, 'stub', 'node_modules');
Module._initPaths();
var hostZip = process.env.POUCH_7ZZ || path.join(root, 'service', 'bin', '7zz-host');
if (!fs.existsSync(hostZip)) { console.error('No 7zz for this computer: run sh tools/build-7zz.sh host, or set POUCH_7ZZ'); process.exit(1); }
process.env.POUCH_7ZZ = hostZip;
var tmp = path.join(os.tmpdir(), 'pouch-test-' + process.pid + '-' + Date.now());
var drive = path.join(tmp, 'drive');
process.env.POUCH_TEST_PLACE = drive;

var Core = require(path.join(root, 'app', 'core.js'));
var T = require(path.join(root, 'app', 'strings.js'));
var S = require(path.join(root, 'service', 'sevenzip.js'));
var F = require(path.join(root, 'service', 'fsops.js'));
var media = require(path.join(root, 'service', 'media.js'));

var tests = [], asyncTests = [];
function test(name, fn) { tests.push([name, fn]); }
function atest(name, fn) { asyncTests.push([name, fn]); }

// ---------- helpers that need no service ----------
test('kinds', function () {
  assert.strictEqual(Core.kindOf('a.ZIP'), 'archive');
  assert.strictEqual(Core.kindOf('a.tar.gz'), 'archive');
  assert.strictEqual(Core.kindOf('app.ipk'), 'app');
  assert.ok(Core.isArchive('app.ipk'));
  assert.strictEqual(Core.kindOf('x.mkv'), 'video');
  assert.strictEqual(Core.kindOf('README'), 'text');
  assert.strictEqual(Core.kindOf('photo.JPG'), 'image');
  assert.strictEqual(Core.kindOf('x', true), 'folder');
  assert.strictEqual(Core.kindOf('a.bin'), 'file');
});
test('sizes, stems, filters', function () {
  assert.strictEqual(Core.size(0), '0 B');
  assert.strictEqual(Core.size(1536), '1.50 KB');
  assert.strictEqual(Core.size(5 * 1024 * 1024 * 1024), '5.00 GB');
  assert.strictEqual(Core.stem('backup.tar.gz'), 'backup');
  assert.strictEqual(Core.stem('a.b.zip'), 'a.b');
  assert.strictEqual(Core.filterBy([{ name: 'Summer Trip' }, { name: 'x' }], 'trip sum').length, 1);
});
test('natural sort, folders first, hidden filter, sort by type', function () {
  var list = Core.arrange([{ name: 'file10' }, { name: 'File2' }, { name: 'z', dir: true }, { name: '.x' }], { sort: 'name' });
  assert.deepEqual(list.map(function (e) { return e.name; }), ['z', 'File2', 'file10']);
  assert.strictEqual(Core.arrange([{ name: 'a', size: 5 }, { name: 'b', size: 1 }], { sort: 'size', desc: true })[0].name, 'a');
  assert.deepEqual(Core.arrange([{ name: 'b.zip' }, { name: 'a.txt' }], { sort: 'type' }).map(function (e) { return e.name; }), ['a.txt', 'b.zip']);
});
test('paths and crumbs', function () {
  assert.strictEqual(Core.parent('/a/b'), '/a');
  assert.strictEqual(Core.parent('/a'), '/');
  var c = Core.crumbs({ path: '/tmp/usb/sda/sda1/x.zip', arc: { file: '/tmp/usb/sda/sda1/x.zip', inner: 'd/e' } }, '/tmp/usb/sda/sda1', 'USB');
  assert.deepEqual(c.map(function (p) { return p.label; }), ['USB', 'x.zip', 'd', 'e']);
});
test('strings: every key used by the app exists', function () {
  var src = fs.readFileSync(path.join(root, 'app', 'app.js'), 'utf8'), re = /\bT\('([A-Za-z0-9_]+)'(?!\s*\+)/g, m, missing = [];
  while ((m = re.exec(src))) if (!T.has(m[1])) missing.push(m[1]);
  assert.deepEqual(missing, []);
  assert.ok(T('tour').length >= 6, 'tour has steps');
});
test('7-Zip list output parsing and tree', function () {
  var txt = 'Path = a/b.txt\nSize = 5\nPacked Size = \nModified = 2026-01-02 03:04:05.1234567\nAttributes = A -rw-r--r--\nEncrypted = +\n\n' +
    'Path = ../evil\nSize = 1\nFolder = -\n\nPath = /abs\nSize = 1\n\nPath = c\nFolder = +\nSize = 0\n';
  var e = S.parseList(txt);
  assert.strictEqual(e.length, 4);
  assert.strictEqual(e[0].enc, true);
  var t = S.buildTree(e);
  assert.strictEqual(t.unsafe, 2);
  assert.deepEqual(t.tree[''].map(function (n) { return n.name; }).sort(), ['a', 'c']);
  assert.strictEqual(t.encrypted, 1);
});
test('safe names and protected paths', function () {
  assert.ok(S.safeName('a/b'));
  assert.ok(!S.safeName('../a'));
  assert.ok(!S.safeName('/etc/x'));
  ['/', '/etc', '/tmp/usb/sda/sda1', '/media/developer/apps/usr/palm/applications/com.x', '/media/internal'].forEach(function (p) { assert.ok(F.isProtected(p), p); });
  ['/tmp/usb/sda/sda1/Movies', '/media/internal/Downloads'].forEach(function (p) { assert.ok(!F.isProtected(p), p); });
});
test('subtitles: Turkish Windows-1254 text and SRT to WebVTT', function () {
  var bytes = new Buffer([0x47, 0xFC, 0x6C, 0x20, 0xFE, 0x69, 0xFD, 0xF0]); // "Gül şiığ" in Windows-1254
  assert.strictEqual(media.decodeText(bytes), 'G\u00fcl \u015fi\u0131\u011f');
  assert.strictEqual(media.decodeText(new Buffer('G\u00fcl', 'utf8')), 'G\u00fcl');
  assert.strictEqual(media.srtToVtt('1\r\n00:00:01,500 --> 00:00:02,000\r\nHi\r\n'), 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHi\n');
});

test('subtitles: ASS/SSA to WebVTT, UTF-16 and Cyrillic Windows-1251 text', function () {
  var ass = '[Script Info]\nTitle: x\n\n[V4+ Styles]\nFormat: Name\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
    'Dialogue: 0,0:00:03.50,0:00:05.00,Default,,0,0,0,,{\\i1}Two,{\\i0} parts\\Nline\n' +
    'Dialogue: 0,0:00:00.20,0:00:01.00,Default,,0,0,0,,first\nComment: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,not shown\n';
  assert.strictEqual(media.assToVtt(ass), 'WEBVTT\n\n00:00:00.200 --> 00:00:01.000\nfirst\n\n00:00:03.500 --> 00:00:05.000\nTwo, parts\nline\n');
  assert.strictEqual(media.toVtt('x.ssa', new Buffer(ass)), media.assToVtt(ass));
  assert.strictEqual(media.decodeText(new Buffer([0xFF, 0xFE, 0x41, 0, 0x1F, 0x01])), 'A\u011f');
  assert.strictEqual(media.decodeText(new Buffer([0xFE, 0xFF, 0, 0x41, 0x01, 0x1F])), 'A\u011f');
  assert.strictEqual(media.decodeText(new Buffer([0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2])), '\u041f\u0440\u0438\u0432\u0435\u0442');
});

// A JPEG start with an Exif block whose IFD1 points at the given thumbnail (little-endian TIFF).
function makeExifJpeg(thumb) {
  var tiff = new Buffer(8 + 2 + 12 + 4 + 2 + 24 + 4 + thumb.length); tiff.fill(0);
  tiff.write('II', 0, 'ascii'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(1, 18);
  var ifd1 = 8 + 2 + 12 + 4;
  tiff.writeUInt32LE(ifd1, 22);
  tiff.writeUInt16LE(2, ifd1);
  var dataOff = ifd1 + 2 + 24 + 4;
  tiff.writeUInt16LE(0x0201, ifd1 + 2); tiff.writeUInt16LE(4, ifd1 + 4); tiff.writeUInt32LE(1, ifd1 + 6); tiff.writeUInt32LE(dataOff, ifd1 + 10);
  tiff.writeUInt16LE(0x0202, ifd1 + 14); tiff.writeUInt16LE(4, ifd1 + 16); tiff.writeUInt32LE(1, ifd1 + 18); tiff.writeUInt32LE(thumb.length, ifd1 + 22);
  thumb.copy(tiff, dataOff);
  var app1 = new Buffer(4 + 6); app1[0] = 0xFF; app1[1] = 0xE1; app1.writeUInt16BE(2 + 6 + tiff.length, 2); app1.write('Exif\u0000\u0000', 4, 'binary');
  return Buffer.concat([new Buffer([0xFF, 0xD8]), app1, tiff, new Buffer([0xFF, 0xDA, 0, 2])]);
}

// ---------- fixtures (made with 7zz; async, since Node.js 0.10 has no spawnSync) ----------
function mkdirp(d) { if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }
function write(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); }
function z(args, cwd, cb) {
  var err = '', c = spawn(hostZip, args, { cwd: cwd || tmp });
  c.stderr.on('data', function (d) { err += d; });
  c.stdout.on('data', function () {});
  c.on('close', function (code) { if (code !== 0) throw new Error('7zz ' + args.join(' ') + ': ' + err); cb(); });
}
var src = path.join(tmp, 'src');
function setup(cb) {
  mkdirp(drive);
  write(path.join(src, 'a.txt'), 'alpha');
  write(path.join(src, 'docs', 'b.txt'), 'bravo');
  write(path.join(src, 'docs', 'deep', 'c.txt'), 'charlie');
  // A ZIP with a "../" entry (zip-slip), written by hand.
  var name = new Buffer('../escaped.txt'), data = new Buffer('bad'), crc = 0xFFFFFFFF;
  var table = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  for (var j = 0; j < data.length; j++) crc = table[(crc ^ data[j]) & 255] ^ (crc >>> 8);
  crc = (crc ^ 0xFFFFFFFF) >>> 0;
  var lh = new Buffer(30); lh.fill(0); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(3, 18); lh.writeUInt32LE(3, 22); lh.writeUInt16LE(name.length, 26);
  var ch = new Buffer(46); ch.fill(0); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(3, 20); ch.writeUInt32LE(3, 24); ch.writeUInt16LE(name.length, 28);
  var end = new Buffer(22); end.fill(0); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + 3, 16);
  fs.writeFileSync(path.join(tmp, 'slip.zip'), Buffer.concat([lh, name, data, ch, name, end]));
  var steps = [
    [['a', '-tzip', path.join(tmp, 'plain.zip'), '.', '-bso0', '-bsp0'], src],
    [['a', '-t7z', '-mhe=on', '-psecret', path.join(tmp, 'hidden.7z'), '.', '-bso0', '-bsp0'], src],
    [['a', '-tzip', '-mem=AES256', '-psecret', path.join(tmp, 'aes.zip'), '.', '-bso0', '-bsp0'], src],
    [['a', '-ttar', path.join(tmp, 'plain.tar'), '.', '-bso0', '-bsp0'], src],
    [['a', '-tgzip', path.join(tmp, 'plain.tgz'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp],
    [['a', '-txz', path.join(tmp, 'plain.tar.xz'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp],
    [['a', '-tbzip2', path.join(tmp, 'plain.tbz2'), path.join(tmp, 'plain.tar'), '-bso0', '-bsp0'], tmp]
  ];
  var i = 0;
  (function next() { if (i >= steps.length) return cb(); var s = steps[i++]; z(s[0], s[1], next); })();
}

// ---------- the service ----------
mkdirp(tmp);
var Service = require('webos-service');
require(path.join(root, 'service', 'index.js'));

function callM(method, payload, cb) { Service.callMethod(method, payload, cb); }
function waitTask(id, cb) {
  var h = null, ended = false;
  h = Service.callMethod('watch', { subscribe: true }, function (r) {
    var t = (r.tasks || []).filter(function (x) { return x.id === id; })[0];
    if (ended || !t || (t.state !== 'done' && t.state !== 'failed' && t.state !== 'cancelled')) return;
    ended = true;
    setTimeout(function () { if (h && h.cancel) h.cancel(); cb(t); }, 0);
  }, true);
}
function runTask(p, cb) { callM('task', p, function (r) { if (!r.returnValue) return cb(null, r); waitTask(r.id, function (t) { cb(t); }); }); }
function names(dir) { return fs.readdirSync(dir).sort(); }
function request(method, port, p, headers, body, cb) {
  var req = http.request({ host: '127.0.0.1', port: port, path: p, method: method, headers: headers || {} }, function (res) {
    var chunks = [];
    res.on('data', function (d) { chunks.push(d); });
    res.on('end', function () { cb(res, Buffer.concat(chunks)); });
  });
  req.end(body);
}
function get(port, p, headers, cb) { request('GET', port, p, headers, undefined, cb); }

atest('status: 7-Zip runs, file server is up, CPU named', function (done) {
  callM('status', {}, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.ok(r.sevenZip.ok, r.sevenZip.error);
    assert.ok(/^\d+\.\d+$/.test(r.sevenZip.version));
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/t\?t=/.test(r.http.thumb), r.http.thumb);
    assert.ok(r.arch);
    done();
  });
});
atest('webos-service built-ins (info, quit) are not replaced by Pouch methods', function (done) {
  callM('info', {}, function (r) {
    assert.ok(r.commands, 'info should be the built-in method list');
    done();
  });
});
atest('places: the test drive has a recycle bin, the whole system does not', function (done) {
  callM('places', {}, function (r) {
    assert.ok(r.returnValue);
    var d = r.places.filter(function (p) { return p.path === drive; })[0];
    assert.ok(d && d.trash, JSON.stringify(r.places));
    assert.ok(r.places.some(function (p) { return p.kind === 'root' && !p.trash; }));
    done();
  });
});
atest('list a folder, counts of folders', function (done) {
  callM('list', { path: src }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    var byName = {}; r.entries.forEach(function (e) { byName[e.name] = e; });
    assert.ok(byName.docs.dir);
    assert.strictEqual(byName['a.txt'].size, 5);
    callM('counts', { paths: [path.join(src, 'docs'), path.join(src, 'nope')] }, function (r2) {
      assert.strictEqual(r2.counts[path.join(src, 'docs')], 2);
      assert.strictEqual(r2.counts[path.join(src, 'nope')], undefined);
      done();
    });
  });
});
atest('folder previews: pictures from the folder or one level down', function (done) {
  write(path.join(tmp, 'pv', 'Trip', 'a.jpg'), 'x'); write(path.join(tmp, 'pv', 'Trip', 'b.png'), 'x'); write(path.join(tmp, 'pv', 'Trip', 'n.txt'), 'x');
  write(path.join(tmp, 'pv', 'Years', '2024', 'c.jpg'), 'x'); write(path.join(tmp, 'pv', 'Empty', 'd.txt'), 'x');
  callM('peek', { paths: [path.join(tmp, 'pv', 'Trip'), path.join(tmp, 'pv', 'Years'), path.join(tmp, 'pv', 'Empty')] }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.deepEqual(r.previews[path.join(tmp, 'pv', 'Trip')].map(function (p) { return path.basename(p); }), ['a.jpg', 'b.png']);
    assert.deepEqual(r.previews[path.join(tmp, 'pv', 'Years')], [path.join(tmp, 'pv', 'Years', '2024', 'c.jpg')]);
    assert.strictEqual(r.previews[path.join(tmp, 'pv', 'Empty')], undefined);
    done();
  });
});
atest('list refuses a relative path', function (done) {
  callM('list', { path: 'some/where' }, function (r) { assert.strictEqual(r.returnValue, false); assert.strictEqual(r.errorCode, 'BAD_PATH'); done(); });
});
['plain.zip', 'plain.tar', 'plain.tgz', 'plain.tar.xz', 'plain.tbz2'].forEach(function (name) {
  atest('browse ' + name + ' like a folder', function (done) {
    callM('list', { path: path.join(tmp, name), archive: true, inner: '' }, function (r) {
      assert.ok(r.returnValue, r.errorText);
      assert.deepEqual(r.entries.map(function (e) { return e.name; }).sort(), ['a.txt', 'docs']);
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
    assert.strictEqual(r.errorCode, 'BAD_PASSWORD');
    callM('list', { path: path.join(tmp, 'hidden.7z'), archive: true, password: 'secret' }, function (r3) {
      assert.ok(r3.returnValue, r3.errorText);
      assert.strictEqual(r3.entries.length, 2);
      done();
    });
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
atest('extract picked entries; conflicts: keep both, skip, replace', function (done) {
  var dest = path.join(tmp, 'out-sel'); mkdirp(dest);
  runTask({ type: 'extract', archive: path.join(tmp, 'plain.tar.xz'), entries: ['docs/b.txt', 'docs/deep'], base: 'docs', dest: dest }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.deepEqual(names(dest), ['b.txt', 'deep']);
    callM('conflicts', { dest: dest, names: ['b.txt', 'x.txt'] }, function (c) {
      assert.deepEqual(c.existing, ['b.txt']);
      fs.writeFileSync(path.join(dest, 'b.txt'), 'old');
      runTask({ type: 'extract', archive: path.join(tmp, 'plain.zip'), entries: ['docs/b.txt'], base: 'docs', dest: dest, onConflict: 'skip' }, function (t2) {
        assert.strictEqual(t2.state, 'done', t2.error);
        assert.strictEqual(t2.result.skipped, 1);
        assert.strictEqual(fs.readFileSync(path.join(dest, 'b.txt'), 'utf8'), 'old');
        runTask({ type: 'extract', archive: path.join(tmp, 'plain.zip'), entries: ['docs/b.txt'], base: 'docs', dest: dest, onConflict: 'overwrite' }, function () {
          assert.strictEqual(fs.readFileSync(path.join(dest, 'b.txt'), 'utf8'), 'bravo');
          runTask({ type: 'extract', archive: path.join(tmp, 'plain.zip'), entries: ['docs/b.txt'], base: 'docs', dest: dest }, function () {
            assert.deepEqual(names(dest), ['b (2).txt', 'b.txt', 'deep']);
            done();
          });
        });
      });
    });
  });
});
atest('extract all into a new folder', function (done) {
  runTask({ type: 'extract', archive: path.join(tmp, 'plain.tgz'), entries: [], dest: tmp, newFolder: 'plain' }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.deepEqual(names(path.join(tmp, 'plain')), ['a.txt', 'docs']);
    done();
  });
});
atest('zip-slip entry never lands outside', function (done) {
  var dest = path.join(tmp, 'slipbox', 'inner'); mkdirp(dest);
  callM('list', { path: path.join(tmp, 'slip.zip'), archive: true }, function (r) {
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
        done();
      });
    });
  });
});
atest('copy, move, delete; copy into the same folder makes a copy', function (done) {
  var a = path.join(tmp, 'ops-a'), b = path.join(tmp, 'ops-b'); mkdirp(a); mkdirp(b);
  runTask({ type: 'copy', items: [path.join(src, 'docs'), path.join(src, 'a.txt')], dest: a }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(fs.readFileSync(path.join(a, 'docs', 'deep', 'c.txt'), 'utf8'), 'charlie');
    runTask({ type: 'copy', items: [path.join(a, 'a.txt')], dest: a, onConflict: 'skip' }, function () {
      assert.deepEqual(names(a), ['a (2).txt', 'a.txt', 'docs']);
      runTask({ type: 'move', items: [path.join(a, 'docs')], dest: b }, function (t3) {
        assert.strictEqual(t3.state, 'done', t3.error);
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
    assert.strictEqual(t.errCode, 'INTO_ITSELF');
    done();
  });
});
atest('recycle bin: move in, list, restore, delete permanently', function (done) {
  write(path.join(drive, 'keep', 'photo.jpg'), 'jpeg');
  write(path.join(drive, 'old.txt'), 'old');
  callM('places', {}, function () {
    runTask({ type: 'trash', items: [path.join(drive, 'keep'), path.join(drive, 'old.txt')] }, function (t) {
      assert.strictEqual(t.state, 'done', t.error);
      assert.deepEqual(names(drive).filter(function (n) { return n !== '.pouch-trash'; }), []);
      callM('trashList', {}, function (r) {
        assert.strictEqual(r.items.length, 2);
        var keep = r.items.filter(function (i) { return i.name === 'keep'; })[0], old = r.items.filter(function (i) { return i.name === 'old.txt'; })[0];
        assert.strictEqual(keep.orig, path.join(drive, 'keep'));
        runTask({ type: 'restore', root: drive, ids: [keep.id] }, function (t2) {
          assert.strictEqual(t2.state, 'done', t2.error);
          assert.strictEqual(fs.readFileSync(path.join(drive, 'keep', 'photo.jpg'), 'utf8'), 'jpeg');
          runTask({ type: 'purge', root: drive, ids: [old.id] }, function (t3) {
            assert.strictEqual(t3.state, 'done', t3.error);
            callM('trashList', {}, function (r2) {
              assert.strictEqual(r2.items.length, 0);
              // Outside any drive with a recycle bin: the task says so and leaves the file.
              runTask({ type: 'trash', items: [path.join(tmp, 'plain.tar')] }, function (t4) {
                assert.strictEqual(t4.errCode, 'NO_TRASH');
                assert.ok(fs.existsSync(path.join(tmp, 'plain.tar')));
                done();
              });
            });
          });
        });
      });
    });
  });
});
atest('new text file, edit and save; Turkish Windows-1254 text is read correctly', function (done) {
  callM('mkdir', { dir: tmp, name: 'notes.txt', file: true }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    callM('writeText', { path: r.path, text: 'Merhaba G\u00fcl\n' }, function (w) {
      assert.ok(w.returnValue, w.errorText);
      callM('readText', { path: r.path }, function (t) {
        assert.strictEqual(t.text, 'Merhaba G\u00fcl\n');
        assert.ok(t.utf8);
        fs.writeFileSync(path.join(tmp, 'cp.srt'), new Buffer([0xFE, 0xFD]));
        callM('readText', { path: path.join(tmp, 'cp.srt') }, function (t2) {
          assert.strictEqual(t2.text, '\u015f\u0131');
          assert.ok(!t2.utf8);
          fs.writeFileSync(path.join(tmp, 'bin.dat'), new Buffer([1, 0, 2]));
          callM('readText', { path: path.join(tmp, 'bin.dat') }, function (t3) {
            assert.strictEqual(t3.errorCode, 'BINARY');
            done();
          });
        });
      });
    });
  });
});
atest('mkdir and rename refuse bad names', function (done) {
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
atest('search by name and by kind', function (done) {
  callM('search', { path: tmp, q: 'c.TXT' }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.ok(r.results.length >= 2);
    assert.ok(r.results.every(function (x) { return /c\.txt/i.test(x.name); }));
    callM('search', { path: tmp, q: '', kind: 'archives' }, function (r2) {
      assert.ok(r2.results.some(function (x) { return x.name === 'plain.zip'; }));
      assert.ok(r2.results.every(function (x) { return !x.dir; }));
      done();
    });
  });
});
atest('checksums of a file', function (done) {
  runTask({ type: 'checksum', items: [path.join(src, 'a.txt')] }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(t.result.md5, crypto.createHash('md5').update('alpha').digest('hex'));
    assert.strictEqual(t.result.sha256, crypto.createHash('sha256').update('alpha').digest('hex'));
    done();
  });
});
atest('largest files and duplicate files', function (done) {
  var d = path.join(tmp, 'scan');
  var big = new Buffer(200000); big.fill(3);
  write(path.join(d, 'big.bin'), big);
  write(path.join(d, 'x', 'big-copy.bin'), big);
  var other = new Buffer(200000); other.fill(3); other[199999] = 9;
  write(path.join(d, 'same-size-other.bin'), other);
  write(path.join(d, 'small.txt'), 'hi');
  write(path.join(d, 'small-copy.txt'), 'hi');
  runTask({ type: 'largest', root: d }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(t.result.results[0].size, 200000);
    assert.strictEqual(t.result.results[t.result.results.length - 1].name.indexOf('small'), 0);
    runTask({ type: 'duplicates', root: d }, function (t2) {
      assert.strictEqual(t2.state, 'done', t2.error);
      var groups = t2.result.groups;
      assert.strictEqual(groups.length, 2, JSON.stringify(groups));
      assert.deepEqual(groups[0].items.map(function (i) { return i.name; }).sort(), ['big-copy.bin', 'big.bin']);
      assert.strictEqual(t2.result.wasted, 200002);
      done();
    });
  });
});
atest('viewer: archive entry with byte ranges; token needed; EXIF thumbnails; subtitles', function (done) {
  write(path.join(tmp, 'media', 'film.mp4'), 'video');
  fs.writeFileSync(path.join(tmp, 'media', 'film.srt'), new Buffer('1\r\n00:00:01,000 --> 00:00:02,000\r\nG\u00fcl\r\n', 'utf8'));
  fs.writeFileSync(path.join(tmp, 'media', 'pic.jpg'), makeExifJpeg(new Buffer([0xFF, 0xD8, 7, 0xFF, 0xD9])));
  callM('preview', { path: path.join(tmp, 'aes.zip'), archive: true, inner: 'docs/deep/c.txt', password: 'secret' }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    var u = require('url').parse(r.url);
    get(u.port, u.path, { Range: 'bytes=2-' }, function (res, body) {
      assert.strictEqual(res.statusCode, 206);
      assert.strictEqual(String(body), 'arlie');
      get(u.port, '/f?p=' + encodeURIComponent(path.join(src, 'a.txt')), {}, function (res2) {
        assert.strictEqual(res2.statusCode, 403);
        callM('preview', { path: path.join(tmp, 'media', 'film.mp4') }, function (v) {
          assert.ok(v.returnValue, v.errorText);
          assert.strictEqual(v.subtitles.length, 1);
          var su = require('url').parse(v.subtitles[0].url);
          get(su.port, su.path, {}, function (res3, vtt) {
            assert.strictEqual(String(vtt), 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nG\u00fcl\n');
            callM('status', {}, function (s) {
              var tu = require('url').parse(s.http.thumb + '&p=' + encodeURIComponent(path.join(tmp, 'media', 'pic.jpg')));
              get(tu.port, tu.path, {}, function (res4, th) {
                assert.strictEqual(res4.statusCode, 200);
                assert.strictEqual(th.toString('hex'), 'ffd807ffd9');
                done();
              });
            });
          });
        });
      });
    });
  });
});
atest('viewer: text in old code pages comes as UTF-8; pictures without EXIF come whole when small', function (done) {
  // "Güzel şçğı" in Windows-1254, and a long UTF-8 text cut in the middle of a character.
  fs.writeFileSync(path.join(tmp, 'media', 'eski.txt'), new Buffer([0x47, 0xfc, 0x7a, 0x65, 0x6c, 0x20, 0xfe, 0xe7, 0xf0]));
  fs.writeFileSync(path.join(tmp, 'media', 'long.txt'), new Buffer('ab\u015f\u015f\u015f', 'utf8'));
  fs.writeFileSync(path.join(tmp, 'media', 'plain.png'), new Buffer([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  callM('status', {}, function (s) {
    var base = require('url').parse(s.http.file);
    get(base.port, base.path + '&n=262144&enc=1&p=' + encodeURIComponent(path.join(tmp, 'media', 'eski.txt')), {}, function (r1, b1) {
      assert.strictEqual(r1.statusCode, 200);
      assert.strictEqual(b1.toString('utf8'), 'G\u00fczel \u015f\u00e7\u011f');
      // 4 bytes of "abşşş" end inside the second "ş": the half character is left out, the rest stays UTF-8.
      get(base.port, base.path + '&n=5&enc=1&p=' + encodeURIComponent(path.join(tmp, 'media', 'long.txt')), {}, function (r2, b2) {
        assert.strictEqual(b2.toString('utf8'), 'ab\u015f');
        var tu = require('url').parse(s.http.thumb + '&p=' + encodeURIComponent(path.join(tmp, 'media', 'plain.png')));
        get(tu.port, tu.path, {}, function (r3, b3) {
          assert.strictEqual(r3.statusCode, 200);
          assert.strictEqual(b3.length, 7);
          var vu = require('url').parse(s.http.thumb + '&p=' + encodeURIComponent(path.join(tmp, 'media', 'film.mp4')));
          // No video thumbnailer here: 404, and the app shows the video icon.
          get(vu.port, vu.path, {}, function (r4) { assert.strictEqual(r4.statusCode, 404); done(); });
        });
      });
    });
  });
});
atest('Wi-Fi transfer: PIN, list, upload, download, stays in the folder, stops', function (done) {
  var shared = path.join(tmp, 'shared'); mkdirp(shared);
  write(path.join(shared, 'hello.txt'), 'hello');
  write(path.join(tmp, 'secret.txt'), 'outside');
  try { fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(shared, 'link.txt')); } catch (e) {}
  callM('shareStart', { path: shared }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    var port = r.share.port, pin = r.share.pin;
    assert.ok(/^\d{4}$/.test(pin));
    get(port, '/api/list?p=', {}, function (res0) {
      assert.strictEqual(res0.statusCode, 401);
      request('POST', port, '/login', { 'Content-Type': 'application/x-www-form-urlencoded' }, 'pin=' + pin, function (res1) {
        assert.strictEqual(res1.statusCode, 200);
        var ck = { Cookie: String(res1.headers['set-cookie']).split(';')[0] };
        get(port, '/api/list?p=', ck, function (res2, body) {
          var list = JSON.parse(String(body));
          assert.ok(list.entries.some(function (e) { return e.name === 'hello.txt'; }));
          request('PUT', port, '/up?p=&name=' + encodeURIComponent('from phone.txt'), ck, 'uploaded!', function (res3) {
            assert.strictEqual(res3.statusCode, 200);
            assert.strictEqual(fs.readFileSync(path.join(shared, 'from phone.txt'), 'utf8'), 'uploaded!');
            get(port, '/dl?p=hello.txt', ck, function (res4, b4) {
              assert.strictEqual(String(b4), 'hello');
              get(port, '/dl?p=' + encodeURIComponent('../secret.txt'), ck, function (res5) {
                assert.strictEqual(res5.statusCode, 403);
                get(port, '/dl?p=link.txt', ck, function (res6) {
                  assert.strictEqual(res6.statusCode, 403, 'a symlink out of the folder is refused');
                  callM('shareStop', {}, function (s) {
                    assert.strictEqual(s.share.on, false);
                    done();
                  });
                });
              });
            });
          });
        });
      });
    });
  });
});
atest('install an .ipk through the TV installer (stand-in)', function (done) {
  var seen = [];
  Service.subFakes['luna://com.webos.appInstallService/dev/install'] = function (params, emit) {
    seen.push(params);
    emit({ returnValue: true, details: { state: 'installing' } });
    setTimeout(function () { emit({ returnValue: true, details: { state: 'installed' } }); }, 20);
  };
  write(path.join(tmp, 'app.ipk'), 'ipk');
  runTask({ type: 'install', items: [path.join(tmp, 'app.ipk')] }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(seen[0].ipkUrl, path.join(tmp, 'app.ipk'));
    Service.subFakes['luna://com.webos.appInstallService/dev/install'] = function (params, emit) { emit({ returnValue: true, details: { state: 'install failed', reason: 'bad package' } }); };
    runTask({ type: 'install', items: [path.join(tmp, 'app.ipk')] }, function (t2) {
      assert.strictEqual(t2.errCode, 'INSTALL_FAILED');
      done();
    });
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
setup(function () {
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
});
