// A small Chrome DevTools Protocol client for tools/browsertest.js (Node.js 22+, which has WebSocket built in).
'use strict';
var http = require('http');

function getJson(port, p, cb) {
  http.get({ host: '127.0.0.1', port: port, path: p }, function (res) {
    var s = ''; res.on('data', function (d) { s += d; }); res.on('end', function () { try { cb(null, JSON.parse(s)); } catch (e) { cb(e); } });
  }).on('error', cb);
}

function Cdp(port) { this.port = port; this.id = 0; this.wait = {}; this.handlers = {}; }
Cdp.prototype.connect = function (cb) {
  var self = this, t0 = Date.now();
  (function tryIt() {
    getJson(self.port, '/json/list', function (err, list) {
      var page = !err && list && list.filter(function (t) { return t.type === 'page'; })[0];
      if (!page) { if (Date.now() - t0 > 20000) return cb(err || new Error('no page target')); return setTimeout(tryIt, 200); }
      var ws = self.ws = new WebSocket(page.webSocketDebuggerUrl);
      ws.onopen = function () { cb(null); };
      ws.onerror = function (e) { cb(new Error('websocket: ' + (e.message || e.type))); };
      ws.onmessage = function (ev) {
        var m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        if (m.id && self.wait[m.id]) { var w = self.wait[m.id]; delete self.wait[m.id]; return w(m.error ? new Error(m.error.message) : null, m.result); }
        (self.handlers[m.method] || []).forEach(function (h) { h(m.params); });
      };
    });
  })();
};
Cdp.prototype.send = function (method, params) {
  var self = this, id = ++this.id;
  return new Promise(function (resolve, reject) {
    self.wait[id] = function (err, res) { if (err) reject(err); else resolve(res); };
    self.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  });
};
Cdp.prototype.on = function (method, fn) { (this.handlers[method] = this.handlers[method] || []).push(fn); };
Cdp.prototype.close = function () { try { this.ws.close(); } catch (e) {} };
module.exports = Cdp;
