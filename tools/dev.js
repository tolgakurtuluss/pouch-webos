// Desktop preview: runs the real service on this computer and serves the TV app at http://127.0.0.1:8890/
// with a stand-in for webOS's PalmServiceBridge. Not part of the .ipk.
// Usage: POUCH_7ZZ=/path/to/x86-64/7zz node tools/dev.js [folder to show as a USB drive]
'use strict';
var http = require('http');
var fs = require('fs');
var path = require('path');
var Module = require('module');

var root = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(__dirname, 'stub', 'node_modules');
Module._initPaths();
var usb = process.argv[2];
if (usb) {
  // Show the given folder as /tmp/usb/sda/sda1 (a symlink), as webOS mounts USB drives there.
  try { fs.mkdirSync('/tmp/usb'); } catch (e) {}
  try { fs.mkdirSync('/tmp/usb/sda'); } catch (e) {}
  try { fs.unlinkSync('/tmp/usb/sda/sda1'); } catch (e) {}
  fs.symlinkSync(path.resolve(usb), '/tmp/usb/sda/sda1');
}
var Service = require('webos-service');
Service.fakes['luna://com.webos.service.pdm/getAttachedStorageDeviceList'] = function () {
  return { returnValue: true, storageDeviceList: [{ deviceType: 'usb', subDeviceList: [{ mountName: '/tmp/usb/sda/sda1', volumeLabel: 'SANDISK' }] }] };
};
// POUCH_FAKE_VTHUMB=1: a stand-in for webOS's video thumbnailer made with ffmpeg (browser test).
if (process.env.POUCH_FAKE_VTHUMB) {
  Service.fakes['luna://com.webos.service.videothumbnailer/getThumbnail'] = function (p) {
    var r = require('child_process').spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(p.seekTime || 0), '-i', p.videoPath, '-frames:v', '1', '-s', p.width + 'x' + p.height, p.outputPath]);
    var ok = r.status === 0 && fs.existsSync(p.outputPath) && fs.statSync(p.outputPath).size > 0;
    return ok ? { returnValue: true, originalWidth: 640, originalHeight: 360 } : { returnValue: false, errorText: 'seek failed' };
  };
}
require(path.join(root, 'service', 'index.js'));

var calls = {}, nextId = 1;
var shim = [
  '(function(){',
  'function Bridge(){this.id=0;}',
  'Bridge.prototype.call=function(uri,params){var self=this;var x=new XMLHttpRequest();x.open("POST","/__call",true);',
  'x.onload=function(){var r=JSON.parse(x.responseText);self.id=r.id;self.poll();};x.send(JSON.stringify({uri:uri,params:JSON.parse(params)}));};',
  'Bridge.prototype.poll=function(){var self=this;if(self.dead)return;var x=new XMLHttpRequest();x.open("GET","/__poll?id="+self.id,true);',
  'x.onload=function(){var r=JSON.parse(x.responseText);r.items.forEach(function(it){if(!self.dead&&self.onservicecallback)self.onservicecallback(JSON.stringify(it));});if(!r.closed)self.poll();};x.send();};',
  'Bridge.prototype.cancel=function(){this.dead=true;var x=new XMLHttpRequest();x.open("GET","/__cancel?id="+this.id,true);x.send();};',
  'window.PalmServiceBridge=Bridge;})();'
].join('\n');

http.createServer(function (req, res) {
  var u = require('url').parse(req.url, true);
  if (u.pathname === '/__call') {
    var body = '';
    req.on('data', function (d) { body += d; });
    req.on('end', function () {
      var o = JSON.parse(body), id = nextId++;
      var method = o.uri.replace(/^luna:\/\/com\.tk\.pouch\.service\//, '');
      var c = calls[id] = { items: [], waiter: null, sub: !!o.params.subscribe, done: false };
      c.handle = Service.callMethod(method, o.params, function (r) {
        c.items.push(r);
        if (!c.sub) c.done = true;
        flush(c);
      }, c.sub);
      res.end(JSON.stringify({ id: id }));
    });
    return;
  }
  if (u.pathname === '/__poll') {
    var c = calls[u.query.id];
    if (!c) return res.end(JSON.stringify({ items: [], closed: true }));
    c.waiter = res;
    if (c.items.length || c.done) flush(c);
    return;
  }
  if (u.pathname === '/__cancel') {
    var cc = calls[u.query.id];
    if (cc && cc.handle) cc.handle.cancel();
    delete calls[u.query.id];
    return res.end('{}');
  }
  var file = path.join(root, 'app', u.pathname === '/' ? 'index.html' : u.pathname);
  if (file.indexOf(path.join(root, 'app')) !== 0) { res.statusCode = 403; return res.end(); }
  fs.readFile(file, function (err, data) {
    if (err) { res.statusCode = 404; return res.end(); }
    if (/index\.html$/.test(file)) data = String(data).replace('<script src="strings.js">', '<script>' + shim + '</script><script src="strings.js">');
    res.setHeader('Content-Type', /\.html$/.test(file) ? 'text/html' : /\.js$/.test(file) ? 'application/javascript' : /\.png$/.test(file) ? 'image/png' : 'text/plain');
    res.end(data);
  });
}).listen(+process.env.POUCH_DEV_PORT || 8890, '127.0.0.1', function () { console.log('Pouch preview: http://127.0.0.1:' + (+process.env.POUCH_DEV_PORT || 8890) + '/'); });

function flush(c) {
  if (!c.waiter) return;
  var w = c.waiter; c.waiter = null;
  var items = c.items; c.items = [];
  w.end(JSON.stringify({ items: items, closed: c.done }));
}
