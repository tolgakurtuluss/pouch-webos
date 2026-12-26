// Network places for the Pouch service: SMB (Windows, Samba, NAS) and SFTP servers, through the bundled helper
// bin/pouchnet (Go). The helper is started on first use and talks with one JSON object per line.
// Saved servers live in network.json (mode 600) in Pouch's data folder; passwords are stored there in plain text.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
'use strict';
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawn;

function Net(opts) {
  this.log = opts.log || function () {};
  this.candidates = opts.candidates || [];
  this.dataDirs = opts.dataDirs || ['/tmp/pouch-data'];
  this.dataDir = null;
  this.child = null;
  this.http = '';
  this.pending = {};
  this.seq = 1;
  this.waiting = null;
  this.servers = null;
  this.error = '';
}

// ---------- the helper process ----------

Net.prototype._spawn = function (cb) {
  var self = this;
  if (this.child && this.http) return cb(null);
  if (this.waiting) return this.waiting.push(cb);
  this.waiting = [cb];
  var i = 0;
  (function tryNext(lastErr) {
    if (i >= self.candidates.length) return self._ready(lastErr || codeErr('the network helper is missing', 'NO_NET'));
    var bin = self.candidates[i++], child, buf = '', started = false;
    try { fs.chmodSync(bin, 493); } catch (e) {}
    if (!exists(bin)) return tryNext(lastErr);
    try { child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return tryNext(e); }
    var timer = setTimeout(function () { if (!started) { try { child.kill(); } catch (e) {} } }, 8000);
    child.on('error', function (e) { clearTimeout(timer); if (!started) { started = true; tryNext(e); } });
    child.stderr.on('data', function (d) { self.log('pouchnet: ' + String(d).trim().slice(0, 300)); });
    child.stdout.on('data', function (d) {
      buf += d;
      var nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        var line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        var msg; try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg.ev === 'hello') {
          clearTimeout(timer); started = true;
          self.child = child; self.http = msg.http;
          self.log('network helper ' + msg.version + ' at ' + bin);
          self._sendConns();
          self._ready(null);
          continue;
        }
        self._onMessage(msg);
      }
    });
    child.on('exit', function (code) {
      clearTimeout(timer);
      if (!started) { started = true; return tryNext(codeErr('network helper ' + path.basename(bin) + ' exited (' + code + ')', 'NO_NET')); }
      if (self.child !== child) return;
      self.log('network helper stopped (' + code + ')');
      self.child = null; self.http = '';
      var p = self.pending; self.pending = {};
      for (var id in p) if (p.hasOwnProperty(id)) p[id].cb(codeErr('the network helper stopped', 'NET_ERROR'));
    });
  })();
};

Net.prototype._ready = function (err) {
  var w = this.waiting; this.waiting = null;
  if (err) this.error = err.message;
  w.forEach(function (f) { f(err); });
};

Net.prototype._onMessage = function (msg) {
  var p = this.pending[msg.id];
  if (!p) return;
  if (msg.ev === 'progress') { if (p.onProgress) p.onProgress(msg); return; }
  delete this.pending[msg.id];
  if (msg.ok) p.cb(null, msg);
  else p.cb(codeErr(msg.error || 'network error', msg.code || 'NET_ERROR'));
};

Net.prototype._write = function (obj) {
  try { this.child.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch (e) { return false; }
};

// One request to the helper. Returns a handle whose cancel() stops it.
Net.prototype.req = function (op, params, onProgress, cb) {
  var self = this, id = this.seq++, cancelled = false;
  this._spawn(function (err) {
    if (err) return cb(err);
    if (cancelled) return cb(codeErr('cancelled', 'CANCELLED'));
    var msg = { id: id, op: op };
    for (var k in params) if (params.hasOwnProperty(k)) msg[k] = params[k];
    self.pending[id] = { cb: cb, onProgress: onProgress };
    if (!self._write(msg)) { delete self.pending[id]; cb(codeErr('the network helper is not running', 'NET_ERROR')); }
  });
  return { cancel: function () { cancelled = true; if (self.child && self.pending[id]) self._write({ id: self.seq++, op: 'cancel', target: id }); } };
};

Net.prototype._sendConns = function () {
  if (!this.child) return;
  var key = this.keyFile();
  this._write({ id: this.seq++, op: 'conns', conns: this._load().map(function (s) { return helperConn(s, key); }) });
};

function helperConn(s, keyFile) {
  return { id: s.id, type: s.type, host: s.host, port: s.port || 0, user: s.user || '', pass: s.pass || '', domain: s.domain || '',
    hostKey: s.hostKey || '', keyFile: s.type === 'sftp' ? keyFile : '' };
}

// ---------- saved servers ----------

Net.prototype._dir = function () {
  if (this.dataDir) return this.dataDir;
  for (var i = 0; i < this.dataDirs.length; i++) {
    var d = this.dataDirs[i];
    try {
      mkdirp(d);
      var probe = path.join(d, '.probe-' + process.pid);
      fs.writeFileSync(probe, '');
      fs.unlinkSync(probe);
      try { fs.chmodSync(d, 448); } catch (e) {}
      this.dataDir = d;
      return d;
    } catch (e) {}
  }
  return null;
};
Net.prototype.keyFile = function () { var d = this._dir(); return d ? path.join(d, 'id_ed25519') : ''; };

Net.prototype._load = function () {
  if (this.servers) return this.servers;
  var d = this._dir(), list = [];
  try { list = JSON.parse(fs.readFileSync(path.join(d, 'network.json'), 'utf8')).servers || []; } catch (e) {}
  this.servers = list.filter(function (s) { return s && s.id && (s.type === 'smb' || s.type === 'sftp') && s.host; });
  return this.servers;
};
Net.prototype._save = function () {
  var d = this._dir();
  if (!d) throw codeErr('no folder to keep network servers in', 'NO_SPACE');
  var file = path.join(d, 'network.json'), tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ servers: this.servers }, null, 1), { mode: 384 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 384); } catch (e) {}
  this._sendConns();
};

// What the app sees of a server: never the password.
function publicView(s) {
  return { id: s.id, type: s.type, name: s.name || s.host, host: s.host, port: s.port || 0, user: s.user || '', domain: s.domain || '',
    hasPass: !!s.pass, hostKey: s.hostKey || '', home: s.home || '' };
}
Net.prototype.list = function () { return this._load().map(publicView); };
Net.prototype.byId = function (id) {
  var list = this._load();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
};

// Checks a server (login, shares or home folder), then saves it. To edit, pass its id; an empty password keeps the old one.
// trustNewKey forgets the remembered SFTP server key first.
Net.prototype.saveServer = function (input, cb) {
  var self = this, old = input.id ? this.byId(String(input.id)) : null;
  if (input.id && !old) return cb(codeErr('unknown server', 'NET_UNKNOWN'));
  var type = input.type === 'sftp' ? 'sftp' : 'smb';
  var host = String(input.host || '').trim().replace(/^(smb|sftp|ssh):\/\//i, '').replace(/\/.*$/, '');
  if (!/^[A-Za-z0-9.\-:\[\]_]{1,253}$/.test(host)) return cb(codeErr('enter the server name or address', 'BAD_HOST'));
  var port = parseInt(input.port, 10) || 0;
  if (port < 0 || port > 65535) return cb(codeErr('bad port', 'BAD_HOST'));
  var s = {
    id: old ? old.id : 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36),
    type: type, host: host, port: port, name: String(input.name || '').trim().slice(0, 60) || host,
    user: String(input.user || '').trim(), domain: String(input.domain || '').trim(),
    pass: input.pass ? String(input.pass) : (old && String(input.user || '').trim() === old.user ? old.pass || '' : ''),
    hostKey: old && !input.trustNewKey && old.host === host && (old.port || 0) === port ? old.hostKey || '' : ''
  };
  if (type === 'sftp' && !s.user) return cb(codeErr('SFTP needs a user name', 'NET_AUTH'));
  this.req('test', { conn: helperConn(s, this.keyFile()) }, null, function (err, r) {
    if (err) return cb(err);
    if (type === 'sftp') { s.hostKey = r.hostKey || s.hostKey; s.home = r.home || ''; }
    var list = self._load().filter(function (x) { return x.id !== s.id; });
    list.push(s);
    self.servers = list;
    try { self._save(); } catch (e) { return cb(e); }
    cb(null, { server: publicView(s), shares: r.shares || null });
  });
};

Net.prototype.removeServer = function (id) {
  this.servers = this._load().filter(function (s) { return s.id !== id; });
  this._save();
};

Net.prototype.urlFor = function (id, p) { return this.http + '&c=' + encodeURIComponent(id) + '&p=' + encodeURIComponent(p); };
Net.prototype.stop = function () { if (this.child) { try { this.child.stdin.end(); } catch (e) {} } };

// ---------- paths ----------
// Network paths use "/" for both kinds of server. SMB: "Share/folder/file" ("" lists the shares).
// SFTP: the server's own absolute path ("" is the home folder).
function join(dir, name) {
  if (!dir) return name;
  return dir.replace(/\/+$/, '') + '/' + name;
}
function base(p) { var s = String(p).replace(/\/+$/, ''); return s.slice(s.lastIndexOf('/') + 1); }
function parent(p) {
  var s = String(p).replace(/\/+$/, ''), i = s.lastIndexOf('/');
  if (i < 0) return '';
  return i === 0 ? '/' : s.slice(0, i);
}
function goodPath(p) { return typeof p === 'string' && p.length < 4096 && p.indexOf('\u0000') < 0 && !/(^|\/)\.\.(\/|$)/.test(p); }

function exists(p) { try { fs.lstatSync(p); return true; } catch (e) { return false; } }
function mkdirp(d) { if (exists(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }
function codeErr(msg, code) { var e = new Error(msg); e.code = code; return e; }

module.exports = { Net: Net, join: join, base: base, parent: parent, goodPath: goodPath };
