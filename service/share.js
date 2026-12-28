// Wi-Fi transfer for the Pouch service: a small web page on the home network where a phone or computer can
// browse one folder of the TV, download files and upload new ones. Off until the user turns it on; needs the
// 4-digit PIN shown on the TV (or the key inside the QR code); stays inside the chosen folder.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
'use strict';
var http = require('http');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var crypto = require('crypto');
var F = require('./fsops');
var typeOf = require('./fileserver').typeOf;

var PORTS = [8897, 8898, 8899, 0];

function Share(opts) {
  opts = opts || {};
  this.log = opts.log || function () {};
  this.onChange = opts.onChange || function () {};
  this.server = null; this.port = 0; this.root = ''; this.pin = ''; this.key = '';
  this.fails = 0; this.lockedUntil = 0; this.uploads = 0; this.lastUpload = '';
}

Share.prototype.state = function () {
  return { on: !!this.server, root: this.root, port: this.port, pin: this.pin, key: this.key, ips: ips(), uploads: this.uploads, lastUpload: this.lastUpload };
};

Share.prototype.start = function (root, cb) {
  var self = this;
  if (this.server) this.stop();
  this.root = path.resolve(root);
  this.pin = String(1000 + crypto.randomBytes(2).readUInt16BE(0) % 9000);
  this.key = crypto.randomBytes(12).toString('hex');
  this.fails = 0; this.uploads = 0; this.lastUpload = '';
  var ports = PORTS.slice();
  (function tryPort() {
    if (!ports.length) return cb(new Error('no free port'));
    var port = ports.shift(), srv = http.createServer(function (req, res) { self._handle(req, res); });
    srv.once('error', function () { tryPort(); });
    srv.listen(port, '0.0.0.0', function () {
      self.server = srv; self.port = srv.address().port;
      srv.on('error', function (e) { self.log('share: ' + e.message); });
      self.log('wi-fi transfer on port ' + self.port + ' for ' + self.root);
      self.onChange();
      cb(null, self.state());
    });
  })();
};

Share.prototype.stop = function () {
  if (!this.server) return;
  try { this.server.close(); } catch (e) {}
  this.server = null; this.port = 0; this.key = ''; this.pin = '';
  this.log('wi-fi transfer off');
  this.onChange();
};

function ips() {
  var out = [], ifs = os.networkInterfaces();
  for (var n in ifs) if (ifs.hasOwnProperty(n)) ifs[n].forEach(function (a) { if (a.family === 'IPv4' && !a.internal) out.push(a.address); });
  return out;
}

function cookie(req, name) {
  var m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || '');
  return m ? m[1] : '';
}

// Resolves a path relative to the shared folder; null if it leaves the folder.
Share.prototype._resolve = function (rel) {
  var p = path.resolve(this.root, '.' + path.sep + String(rel || '').replace(/^\/+/, ''));
  if (!F.inside(p, this.root)) return null;
  return p;
};

function send(res, code, type, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}
function json(res, code, o) { send(res, code, 'application/json; charset=utf-8', JSON.stringify(o)); }

// Like _resolve, and the real path (symlinks followed) must stay inside the shared folder too.
Share.prototype._real = function (rel, cb) {
  var p = this._resolve(rel);
  if (!p) return cb(null);
  fs.realpath(this.root, function (e1, realRoot) {
    if (e1) return cb(null);
    fs.realpath(p, function (e2, real) {
      if (e2) return cb(e2.code === 'ENOENT' ? p : null);
      cb(F.inside(real, realRoot) ? p : null);
    });
  });
};

// The login cookie is SameSite=Lax, not Strict: a phone usually opens this page from its camera
// app or a typed address, which is a cross-site navigation, and Chrome then leaves Strict cookies
// off the redirect after the QR key and off every reload of that page, so the PIN looked refused.
Share.prototype._handle = function (req, res) {
  var self = this, u = url.parse(req.url, true);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Log in with the key from the QR code, or the PIN typed on the page.
  if (u.query.k && u.query.k === this.key) {
    res.setHeader('Set-Cookie', 'pk=' + this.key + '; Path=/; HttpOnly; SameSite=Lax');
    res.statusCode = 302; res.setHeader('Location', '/'); return res.end();
  }
  if (u.pathname === '/login' && req.method === 'POST') {
    var body = '';
    req.on('data', function (d) { if (body.length < 200) body += d; });
    req.on('end', function () {
      if (Date.now() < self.lockedUntil) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      var pin = (/pin=(\d+)/.exec(body) || [])[1];
      if (pin && pin === self.pin) {
        self.fails = 0;
        res.setHeader('Set-Cookie', 'pk=' + self.key + '; Path=/; HttpOnly; SameSite=Lax');
        return json(res, 200, { ok: true });
      }
      if (++self.fails >= 8) { self.lockedUntil = Date.now() + 60000; self.fails = 0; }
      json(res, 403, { error: 'Wrong PIN.' });
    });
    return;
  }
  var authed = cookie(req, 'pk') === this.key;
  if (u.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', authed ? PAGE : LOGIN);
  if (!authed) return json(res, 401, { error: 'Enter the PIN shown on the TV.' });

  if (u.pathname === '/api/list') {
    return this._real(u.query.p, function (dir) {
      if (!dir) return json(res, 403, { error: 'Outside the shared folder.' });
      F.list(dir, function (err, entries) {
        if (err) return json(res, 404, { error: err.code || err.message });
        entries = entries.filter(function (e) { return e.name.charAt(0) !== '.'; });
        json(res, 200, { path: path.relative(self.root, dir), root: path.basename(self.root) || '/', entries: entries });
      });
    });
  }
  if (u.pathname === '/dl') {
    return this._real(u.query.p, function (file) {
    if (!file) return json(res, 403, { error: 'Outside the shared folder.' });
    fs.stat(file, function (err, st) {
      if (err || !st.isFile()) return json(res, 404, { error: 'Not found.' });
      var size = st.size, start = 0, end = size - 1, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', typeOf(file));
      if (u.query.save) res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(path.basename(file)));
      if (range && size) {
        if (range[1] === '' && range[2] !== '') start = Math.max(0, size - +range[2]);
        else { start = +range[1] || 0; if (range[2] !== '') end = Math.min(size - 1, +range[2]); }
        if (start > end) { res.statusCode = 416; return res.end(); }
        res.statusCode = 206; res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      }
      res.setHeader('Content-Length', size ? end - start + 1 : 0);
      if (!size || req.method === 'HEAD') return res.end();
      var rs = fs.createReadStream(file, { start: start, end: end });
      rs.on('error', function () { try { res.end(); } catch (e) {} });
      rs.pipe(res);
    });
    });
  }
  // Upload: the page sends each file as the raw request body (no multipart parsing needed).
  if (u.pathname === '/up' && req.method === 'PUT') {
    req.pause();
    return this._real(u.query.p, function (into) { self._upload(req, res, into, u.query.name); });
  }
  if (u.pathname === '/mkdir' && req.method === 'POST') {
    var parent = this._resolve(u.query.p), dn = String(u.query.name || '').trim();
    if (!parent || !dn || /[\/\\\u0000]/.test(dn) || dn === '.' || dn === '..') return json(res, 400, { error: 'Bad name.' });
    return fs.mkdir(path.join(parent, dn), function (e) {
      if (e) return json(res, 400, { error: e.code || e.message });
      self.onChange(parent);
      json(res, 200, { ok: true });
    });
  }
  json(res, 404, { error: 'Not found.' });
};

Share.prototype._upload = function (req, res, into, rawName) {
  var self = this, name = String(rawName || '').replace(/[\/\\\u0000]/g, '_').slice(0, 255);
  if (!into || !name || name === '.' || name === '..') { req.resume(); return json(res, 400, { error: 'Bad name.' }); }
    var target = path.join(into, F.freeName(into, name)), partial = target + '.pouch-part';
    var ws = fs.createWriteStream(partial), failed = false;
    var fail = function (e) {
      if (failed) return; failed = true;
      try { ws.end(); } catch (x) {}
      setTimeout(function () { fs.unlink(partial, function () {}); }, 100);
      json(res, 500, { error: (e && (e.code || e.message)) || 'Upload failed.' });
    };
    ws.on('error', fail);
    req.on('aborted', function () { fail(new Error('aborted')); });
    ws.on('finish', function () {
      if (failed) return;
      fs.rename(partial, target, function (re) {
        if (re) return fail(re);
        self.uploads++; self.lastUpload = path.basename(target);
        self.log('wi-fi upload: ' + target);
        self.onChange(into);
        json(res, 200, { ok: true, name: path.basename(target) });
      });
    });
    req.pipe(ws);
    req.resume();
};

var STYLE = '<meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
  'body{margin:0;font:16px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;background:#0f1419;color:#e8ecf1}' +
  'header{padding:14px 16px;background:#151b23;border-bottom:1px solid #222b36;position:sticky;top:0}' +
  'h1{margin:0;font-size:20px}h1 i{color:#a77bf3;font-style:normal}#crumb{color:#9aa6b5;font-size:14px;margin-top:4px;word-break:break-all}' +
  'main{padding:8px 12px 90px}a{color:#8fb4ff;text-decoration:none}.row{display:flex;align-items:center;padding:12px 8px;border-bottom:1px solid #1d2530}' +
  '.row .n{flex:1;word-break:break-all}.row .s{color:#7b8796;font-size:13px;margin-left:10px;white-space:nowrap}.row .d{margin-left:10px}' +
  '.bar{position:fixed;left:0;right:0;bottom:0;padding:12px;background:#151b23;border-top:1px solid #222b36;display:flex;gap:8px}' +
  'button,label.btn{flex:1;padding:12px;border:0;border-radius:10px;background:#2d6cdf;color:#fff;font:inherit;text-align:center}' +
  'button.alt{background:#263142}input[type=file]{display:none}#msg{padding:8px 12px;color:#f5c518}' +
  'input[type=tel]{font:inherit;font-size:28px;letter-spacing:8px;width:160px;padding:10px;border-radius:10px;border:1px solid #3a4655;background:#0f1419;color:#fff;text-align:center}' +
  '.card{max-width:360px;margin:60px auto;padding:24px;background:#1a212b;border-radius:16px;text-align:center}</style>';

var LOGIN = '<!doctype html><html><head><meta charset="utf-8"><title>Pouch Wi-Fi transfer</title>' + STYLE + '</head><body>' +
  '<div class="card"><h1>Pouch<i>.</i> Wi-Fi transfer</h1><p>Enter the 4-digit PIN shown on the TV.</p>' +
  '<form id="f"><input type="tel" id="pin" maxlength="4" autocomplete="off" autofocus><p><button>Open</button></p></form><div id="msg"></div></div>' +
  '<script>document.getElementById("f").onsubmit=function(e){e.preventDefault();var x=new XMLHttpRequest();x.open("POST","/login",true);' +
  'x.setRequestHeader("Content-Type","application/x-www-form-urlencoded");x.onload=function(){if(x.status===200)location.replace("/");' +
  'else{try{document.getElementById("msg").textContent=JSON.parse(x.responseText).error}catch(err){}}};x.send("pin="+encodeURIComponent(document.getElementById("pin").value));};</script></body></html>';

var PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Pouch Wi-Fi transfer</title>' + STYLE + '</head><body>' +
  '<header><h1>Pouch<i>.</i> Wi-Fi transfer</h1><div id="crumb"></div></header><div id="msg"></div><main id="list"></main>' +
  '<div class="bar"><label class="btn">Upload files<input type="file" id="files" multiple></label><button class="alt" id="mk">New folder</button></div>' +
  '<script>(function(){var cur="";function $(i){return document.getElementById(i)}' +
  'function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c]})}' +
  'function size(b){if(b<1024)return b+" B";var u=["KB","MB","GB","TB"],i=-1;do{b/=1024;i++}while(b>=1024&&i<3);return b.toFixed(b<10?1:0)+" "+u[i]}' +
  'function join(a,b){return a?a+"/"+b:b}' +
  'function load(p){var x=new XMLHttpRequest();x.open("GET","/api/list?p="+encodeURIComponent(p),true);x.onload=function(){' +
  'if(x.status===401){location.replace("/");return}var r;try{r=JSON.parse(x.responseText)}catch(e){return}if(r.error){$("msg").textContent=r.error;return}' +
  'cur=r.path||"";$("msg").textContent="";var parts=cur?cur.split("/"):[];var h="<a href=\\"#\\" data-p=\\"\\">"+esc(r.root)+"</a>",acc="";' +
  'parts.forEach(function(s){acc=join(acc,s);h+=" / <a href=\\"#\\" data-p=\\""+esc(acc)+"\\">"+esc(s)+"</a>"});$("crumb").innerHTML=h;' +
  'r.entries.sort(function(a,b){return a.dir!==b.dir?(a.dir?-1:1):a.name.toLowerCase()<b.name.toLowerCase()?-1:1});' +
  'var out=cur?"<div class=\\"row\\"><a class=\\"n\\" href=\\"#\\" data-p=\\""+esc(parts.slice(0,-1).join("/"))+"\\">..</a></div>":"";' +
  'r.entries.forEach(function(e){var p=join(cur,e.name);if(e.dir)out+="<div class=\\"row\\"><a class=\\"n\\" href=\\"#\\" data-p=\\""+esc(p)+"\\">&#128193; "+esc(e.name)+"</a></div>";' +
  'else out+="<div class=\\"row\\"><a class=\\"n\\" target=\\"_blank\\" href=\\"/dl?p="+encodeURIComponent(p)+"\\">"+esc(e.name)+"</a><span class=\\"s\\">"+size(e.size)+"</span><a class=\\"d\\" href=\\"/dl?save=1&p="+encodeURIComponent(p)+"\\">&#11015;</a></div>"});' +
  '$("list").innerHTML=out||"<p>This folder is empty.</p>"};x.send()}' +
  'document.onclick=function(e){var t=e.target;while(t&&t!==document.body){if(t.getAttribute&&t.getAttribute("data-p")!==null){e.preventDefault();load(t.getAttribute("data-p"));return}t=t.parentNode}};' +
  '$("files").onchange=function(){var fl=Array.prototype.slice.call(this.files),i=0;this.value="";(function next(){if(i>=fl.length){$("msg").textContent=fl.length+" uploaded.";load(cur);return}' +
  'var f=fl[i++],x=new XMLHttpRequest();x.open("PUT","/up?p="+encodeURIComponent(cur)+"&name="+encodeURIComponent(f.name),true);' +
  'x.upload.onprogress=function(ev){if(ev.lengthComputable)$("msg").textContent="Uploading "+f.name+": "+Math.round(ev.loaded*100/ev.total)+"%"};' +
  'x.onload=function(){if(x.status!==200){try{$("msg").textContent=f.name+": "+JSON.parse(x.responseText).error}catch(err){}}next()};x.onerror=function(){$("msg").textContent=f.name+": upload failed";next()};x.send(f)})()};' +
  '$("mk").onclick=function(){var n=prompt("Folder name");if(!n)return;var x=new XMLHttpRequest();x.open("POST","/mkdir?p="+encodeURIComponent(cur)+"&name="+encodeURIComponent(n),true);x.onload=function(){load(cur)};x.send()};' +
  'load("")})();</script></body></html>';

module.exports = { Share: Share, ips: ips, _pages: [PAGE, LOGIN] };
