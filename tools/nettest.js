// Pouch network tests: the real service and the network helper built for this computer (sh tools/build-net.sh)
// against a local SFTP server (tools/bin/sftp-testserver) and, when Samba's smbd is installed, a local SMB server.
// Everything happens in a new folder under the system temp folder. Needs Node.js 8 or later.
'use strict';
var assert = require('assert');
var path = require('path');
var fs = require('fs');
var os = require('os');
var http = require('http');
var url = require('url');
var spawn = require('child_process').spawn;
var execSync = require('child_process').execSync;
var Module = require('module');

var root = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(__dirname, 'stub', 'node_modules');
Module._initPaths();
var helper = path.join(root, 'service', 'bin', 'pouchnet-host');
var sftpBin = path.join(__dirname, 'bin', 'sftp-testserver');
if (!fs.existsSync(helper) || !fs.existsSync(sftpBin)) { console.error('Run sh tools/build-net.sh first'); process.exit(1); }
var tmp = path.join(os.tmpdir(), 'pouch-net-' + process.pid + '-' + Date.now());
function mkdirp(d) { if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }
function write(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); }
mkdirp(tmp);
process.env.POUCH_NET = process.env.POUCH_NET_TEST || helper;
process.env.POUCH_DATA = path.join(tmp, 'data');
process.env.POUCH_7ZZ = process.env.POUCH_7ZZ || path.join(root, 'service', 'bin', '7zz-host');

// Servers.
var SFTP_PORT = 20000 + (process.pid % 5000), SMB_PORT = SFTP_PORT + 1;
var remote = path.join(tmp, 'remote'); mkdirp(remote);
var procs = [];
function startSftp(keyFile, cb) {
  var p = spawn(sftpBin, ['-addr', '127.0.0.1:' + SFTP_PORT, '-user', 'tv', '-pass', 'secret', '-key', keyFile, '-authorized', path.join(tmp, 'authorized')]);
  procs.push(p);
  p.stdout.once('data', function (d) { cb(p, String(d).trim().split(' ')[1]); });
}
var smbd = null;
try { smbd = execSync('command -v smbd || ls /usr/sbin/smbd', { encoding: 'utf8' }).trim().split('\n')[0]; } catch (e) {}
var smbShare = path.join(tmp, 'smbshare');
function startSmb(cb) {
  // smbd needs root here (it serves the share as root); without it the SMB step is skipped.
  if (!smbd || process.env.POUCH_NO_SMB || (process.getuid && process.getuid() !== 0)) return cb(false);
  mkdirp(smbShare); fs.chmodSync(smbShare, 511);
  var d = path.join(tmp, 'samba'); ['pid', 'lock', 'state', 'cache', 'private', 'log', 'ncalrpc', 'bind'].forEach(function (x) { mkdirp(path.join(d, x)); });
  var conf = path.join(d, 'smb.conf');
  fs.writeFileSync(conf, ['[global]', 'smb ports = ' + SMB_PORT, 'bind interfaces only = yes', 'interfaces = lo', 'map to guest = Bad User',
    'guest account = nobody', 'server role = standalone server', 'pid directory = ' + d + '/pid', 'lock directory = ' + d + '/lock',
    'state directory = ' + d + '/state', 'cache directory = ' + d + '/cache', 'private dir = ' + d + '/private', 'ncalrpc dir = ' + d + '/ncalrpc', 'binddns dir = ' + d + '/bind', 'log file = ' + d + '/log/%m',
    'disable netbios = yes', 'load printers = no', 'printing = bsd', 'printcap name = /dev/null', 'disable spoolss = yes',
    '[Media]', 'path = ' + smbShare, 'guest ok = yes', 'read only = no', 'force user = root', ''].join('\n'));
  // In a process group of its own: smbd signals its whole group when it stops.
  var p = spawn(smbd, ['--foreground', '--no-process-group', '-s', conf], { stdio: 'ignore', detached: true });
  p.group = true;
  procs.push(p);
  // Wait for the port.
  var t0 = Date.now();
  (function poll() {
    var s = require('net').connect(SMB_PORT, '127.0.0.1');
    s.on('connect', function () { s.destroy(); cb(true); });
    s.on('error', function () { if (Date.now() - t0 > 15000) return cb(false); setTimeout(poll, 200); });
  })();
}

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
function runTask(p, cb) { callM('task', p, function (r) { if (!r.returnValue) return cb(null, r); waitTask(r.id, cb); }); }
function get(u, headers, cb) {
  var o = url.parse(u); o.headers = headers || {};
  http.get(o, function (res) { var c = []; res.on('data', function (d) { c.push(d); }); res.on('end', function () { cb(res, Buffer.concat(c)); }); });
}

var steps = [], failed = 0, sftpId = null, smbId = null, keyFile = path.join(tmp, 'hostkey'), smbOn = false;
function step(name, fn) { steps.push([name, fn]); }

step('SFTP: a wrong password is refused, the right one saves the server with its key', function (done) {
  callM('netSave', { server: { type: 'sftp', host: '127.0.0.1', port: SFTP_PORT, user: 'tv', pass: 'nope' } }, function (r) {
    assert.strictEqual(r.errorCode, 'NET_AUTH', JSON.stringify(r));
    callM('netSave', { server: { type: 'sftp', host: '127.0.0.1', port: SFTP_PORT, user: 'tv', pass: 'secret', name: 'Test box' } }, function (r2) {
      assert.ok(r2.returnValue, r2.errorText);
      assert.ok(/^SHA256:/.test(r2.server.hostKey));
      assert.strictEqual(r2.server.hasPass, true);
      assert.strictEqual(r2.server.pass, undefined, 'the password never goes to the app');
      sftpId = r2.server.id;
      var saved = fs.readFileSync(path.join(tmp, 'data', 'network.json'), 'utf8');
      assert.ok(saved.indexOf('secret') > 0);
      assert.strictEqual(fs.statSync(path.join(tmp, 'data', 'network.json')).mode & 511, 384, 'network.json is private');
      callM('netServers', {}, function (l) { assert.strictEqual(l.servers.length, 1); assert.strictEqual(l.servers[0].name, 'Test box'); done(); });
    });
  });
});
step('SFTP: list, make a folder, rename', function (done) {
  write(path.join(remote, 'movie.mkv'), 'video bytes 0123456789');
  write(path.join(remote, 'movie.ass'), '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\b1}Selam\\Ndunya\n');
  write(path.join(remote, 'notes.txt'), 'remote notes');
  callM('list', { net: { id: sftpId, path: remote } }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.deepEqual(r.entries.map(function (e) { return e.name; }).sort(), ['movie.ass', 'movie.mkv', 'notes.txt']);
    callM('mkdir', { net: { id: sftpId, path: remote }, name: 'New' }, function (m) {
      assert.ok(m.returnValue, m.errorText);
      callM('rename', { net: { id: sftpId, path: remote + '/New' }, name: 'Renamed' }, function (rn) {
        assert.ok(rn.returnValue, rn.errorText);
        assert.ok(fs.statSync(path.join(remote, 'Renamed')).isDirectory());
        callM('list', { net: { id: sftpId, path: '' } }, function (h) { assert.ok(h.returnValue, h.errorText); assert.ok(h.path); done(); });
      });
    });
  });
});
step('SFTP: copy a folder to the server, with "keep both" for a name in use', function (done) {
  var local = path.join(tmp, 'local'); write(path.join(local, 'Album', 'a.jpg'), 'AAAA'); write(path.join(local, 'Album', 'sub', 'b.txt'), 'BB');
  write(path.join(local, 'notes.txt'), 'local notes');
  callM('conflicts', { net: { id: sftpId, path: remote }, names: ['notes.txt', 'Album'] }, function (c) {
    assert.deepEqual(c.existing, ['notes.txt']);
    runTask({ type: 'netput', items: [path.join(local, 'Album'), path.join(local, 'notes.txt')], net: sftpId, dir: remote, onConflict: 'rename' }, function (t) {
      assert.strictEqual(t.state, 'done', t.error);
      assert.strictEqual(fs.readFileSync(path.join(remote, 'Album', 'sub', 'b.txt'), 'utf8'), 'BB');
      assert.strictEqual(fs.readFileSync(path.join(remote, 'notes (2).txt'), 'utf8'), 'local notes');
      assert.strictEqual(fs.readFileSync(path.join(remote, 'notes.txt'), 'utf8'), 'remote notes');
      done();
    });
  });
});
step('SFTP: copy from the server to the TV, then move (removes it on the server)', function (done) {
  var dest = path.join(tmp, 'tv'); mkdirp(dest);
  runTask({ type: 'netget', net: sftpId, paths: [remote + '/Album', remote + '/notes.txt'], dest: dest }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.strictEqual(fs.readFileSync(path.join(dest, 'Album', 'a.jpg'), 'utf8'), 'AAAA');
    assert.strictEqual(fs.readFileSync(path.join(dest, 'notes.txt'), 'utf8'), 'remote notes');
    runTask({ type: 'netget', net: sftpId, paths: [remote + '/notes (2).txt'], dest: dest, move: true }, function (t2) {
      assert.strictEqual(t2.state, 'done', t2.error);
      assert.ok(fs.existsSync(path.join(dest, 'notes (2).txt')));
      assert.ok(!fs.existsSync(path.join(remote, 'notes (2).txt')));
      done();
    });
  });
});
step('SFTP: play a file with byte ranges, with its .ass subtitles converted', function (done) {
  callM('preview', { net: { id: sftpId, path: remote + '/movie.mkv' } }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    get(r.url, { Range: 'bytes=6-10' }, function (res, body) {
      assert.strictEqual(res.statusCode, 206);
      assert.strictEqual(String(body), 'bytes');
      get(r.url.replace(/t=[0-9a-f]+/, 't=bad'), {}, function (res2) {
        assert.strictEqual(res2.statusCode, 403);
        assert.strictEqual(r.subtitles.length, 1);
        get(r.subtitles[0].url, {}, function (res3, vtt) {
          assert.strictEqual(String(vtt), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nSelam\ndunya\n');
          done();
        });
      });
    });
  });
});
step('SFTP: edit a text file on the server', function (done) {
  callM('readText', { net: { id: sftpId, path: remote + '/notes.txt' } }, function (r) {
    assert.strictEqual(r.text, 'remote notes');
    callM('writeText', { net: { id: sftpId, path: remote + '/notes.txt' }, text: 'edited on the TV' }, function (w) {
      assert.ok(w.returnValue, w.errorText);
      assert.strictEqual(fs.readFileSync(path.join(remote, 'notes.txt'), 'utf8'), 'edited on the TV');
      done();
    });
  });
});
step('SFTP: delete on the server', function (done) {
  runTask({ type: 'netdelete', net: sftpId, paths: [remote + '/Album', remote + '/Renamed'] }, function (t) {
    assert.strictEqual(t.state, 'done', t.error);
    assert.ok(!fs.existsSync(path.join(remote, 'Album')) && !fs.existsSync(path.join(remote, 'Renamed')));
    done();
  });
});
step("SFTP: Pouch's own key logs in once it is in the server's allowed keys", function (done) {
  callM('netKey', {}, function (k) {
    assert.ok(/^ssh-ed25519 \S+ pouch@webos$/.test(k.pubkey), k.pubkey);
    fs.writeFileSync(path.join(tmp, 'authorized'), k.pubkey + '\n');
    callM('netSave', { server: { type: 'sftp', host: '127.0.0.1', port: SFTP_PORT, user: 'tv', name: 'Key login' } }, function (r) {
      assert.ok(r.returnValue, r.errorText);
      assert.strictEqual(r.server.hasPass, false);
      callM('netRemove', { id: r.server.id }, function () { done(); });
    });
  });
});
step('SFTP: a changed server key is refused until it is trusted again', function (done) {
  procs[0].kill();
  fs.unlinkSync(keyFile);
  setTimeout(function () {
    startSftp(keyFile, function (p, fp) {
      callM('list', { net: { id: sftpId, path: remote } }, function (r) {
        assert.strictEqual(r.errorCode, 'NET_HOSTKEY', JSON.stringify(r));
        callM('netSave', { server: { id: sftpId, type: 'sftp', host: '127.0.0.1', port: SFTP_PORT, user: 'tv', trustNewKey: true } }, function (s) {
          assert.ok(s.returnValue, s.errorText);
          assert.strictEqual(s.server.hostKey, fp);
          callM('list', { net: { id: sftpId, path: remote } }, function (r2) { assert.ok(r2.returnValue, r2.errorText); done(); });
        });
      });
    });
  }, 300);
});
step('SMB: guest login lists the shares; copy both ways; play; delete', function (done) {
  if (!smbOn) { console.log('     (skipped: no smbd)'); return done(); }
  write(path.join(smbShare, 'Show', 'ep1.mp4'), 'smb video data');
  callM('netSave', { server: { type: 'smb', host: '127.0.0.1', port: SMB_PORT, name: 'NAS' } }, function (r) {
    assert.ok(r.returnValue, r.errorText);
    assert.deepEqual(r.shares, ['Media']);
    smbId = r.server.id;
    callM('list', { net: { id: smbId, path: '' } }, function (l) {
      assert.deepEqual(l.entries.map(function (e) { return e.name; }), ['Media']);
      callM('list', { net: { id: smbId, path: 'Media/Show' } }, function (l2) {
        assert.ok(l2.returnValue, l2.errorText);
        assert.strictEqual(l2.entries[0].name, 'ep1.mp4');
        assert.strictEqual(l2.entries[0].size, 14);
        var dest = path.join(tmp, 'from-smb'); mkdirp(dest);
        runTask({ type: 'netget', net: smbId, paths: ['Media/Show'], dest: dest }, function (t) {
          assert.strictEqual(t.state, 'done', t.error);
          assert.strictEqual(fs.readFileSync(path.join(dest, 'Show', 'ep1.mp4'), 'utf8'), 'smb video data');
          write(path.join(tmp, 'up', 'Photos', 'p.jpg'), 'PPP');
          runTask({ type: 'netput', items: [path.join(tmp, 'up', 'Photos')], net: smbId, dir: 'Media' }, function (t2) {
            assert.strictEqual(t2.state, 'done', t2.error);
            assert.strictEqual(fs.readFileSync(path.join(smbShare, 'Photos', 'p.jpg'), 'utf8'), 'PPP');
            callM('preview', { net: { id: smbId, path: 'Media/Show/ep1.mp4' } }, function (pv) {
              assert.ok(pv.returnValue, pv.errorText);
              get(pv.url, { Range: 'bytes=4-8' }, function (res, body) {
                assert.strictEqual(res.statusCode, 206);
                assert.strictEqual(String(body), 'video');
                runTask({ type: 'netdelete', net: smbId, paths: ['Media/Photos'] }, function (t3) {
                  assert.strictEqual(t3.state, 'done', t3.error);
                  assert.ok(!fs.existsSync(path.join(smbShare, 'Photos')));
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
step('find servers returns a list (none listen on port 445 here)', function (done) {
  callM('netScan', {}, function (r) { assert.ok(r.returnValue, r.errorText); assert.ok(Array.isArray(r.hosts)); done(); });
});
step('a bad network path is refused', function (done) {
  callM('list', { net: { id: sftpId, path: '/tmp/../etc' } }, function (r) { assert.strictEqual(r.errorCode, 'BAD_PATH'); done(); });
});

function finish() {
  procs.forEach(function (p) { try { if (p.group) process.kill(-p.pid, 'SIGTERM'); else p.kill(); } catch (e) {} });
  console.log((steps.length - failed) + '/' + steps.length + ' network steps passed (files in ' + tmp + ')');
  process.exit(failed ? 1 : 0);
}
startSftp(keyFile, function () {
  startSmb(function (on) {
    smbOn = on;
    var i = 0;
    (function next() {
      if (i >= steps.length) return finish();
      var s = steps[i++], over = false;
      var timer = setTimeout(function () { if (!over) { over = true; failed++; console.log('FAIL ' + s[0] + ' (timeout)'); next(); } }, 40000);
      var d = require('domain').create();
      d.on('error', function (e) { if (over) return; over = true; clearTimeout(timer); failed++; console.log('FAIL ' + s[0] + '\n     ' + (e.stack || e)); next(); });
      d.run(function () { s[1](function () { if (over) return; over = true; clearTimeout(timer); console.log('ok   ' + s[0]); next(); }); });
    })();
  });
});
