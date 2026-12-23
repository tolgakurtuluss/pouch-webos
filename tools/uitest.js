// Pouch UI smoke test: loads the TV app in jsdom with a stand-in PalmServiceBridge that talks to the real
// service in this process, then drives it with remote-control keys. Needs Node.js 18+ and jsdom (dev dependency).
'use strict';
var assert = require('assert');
var path = require('path');
var fs = require('fs');
var os = require('os');
var spawnSync = require('child_process').spawnSync;
var Module = require('module');

var root = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(__dirname, 'stub', 'node_modules');
Module._initPaths();
var hostZip = process.env.POUCH_7ZZ || path.join(root, 'service', 'bin', '7zz-host');
process.env.POUCH_7ZZ = hostZip;
var JSDOM = require('jsdom').JSDOM;

// A folder that looks like a USB drive.
var tmp = path.join(os.tmpdir(), 'pouch-ui-' + process.pid + '-' + Date.now());
var usb = path.join(tmp, 'usb');
function write(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); }
function mkdirp(d) { if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }
write(path.join(usb, 'Movies', 'trip.mp4'), 'x');
write(path.join(usb, 'notes.txt'), 'hello from the TV');
for (var i = 1; i <= 30; i++) write(path.join(usb, 'Photos', 'img' + i + '.jpg'), 'jpg');
var r = spawnSync(hostZip, ['a', '-tzip', path.join(usb, 'pack.zip'), '.', '-bso0', '-bsp0'], { cwd: path.join(usb, 'Photos') });
assert.strictEqual(r.status, 0);

var Service = require('webos-service');
Service.fakes['luna://com.webos.service.pdm/getAttachedStorageDeviceList'] = function () { return { returnValue: true }; };
require(path.join(root, 'service', 'index.js'));
// Show the test folder as a USB drive: wrap the places method.
var svc = Service.instance(), placesFn = svc.methods.places.fn;
svc.methods.places.fn = function (msg) {
  var orig = msg.respond;
  msg.respond = function (o) { o.places = [{ kind: 'usb', path: usb, label: 'USB 1', sub: usb }].concat(o.places || []); orig(o); };
  placesFn(msg);
};

var html = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
var dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
var win = dom.window;
win.PalmServiceBridge = function () {};
win.PalmServiceBridge.prototype.call = function (uri, params) {
  var self = this, p = JSON.parse(params), method = uri.replace('luna://com.tk.pouch.service/', '');
  this.h = Service.callMethod(method, p, function (res) { if (!self.dead && self.onservicecallback) self.onservicecallback(JSON.stringify(res)); }, !!p.subscribe);
};
win.PalmServiceBridge.prototype.cancel = function () { this.dead = true; if (this.h) this.h.cancel(); };
win.close = function () { win.__closed = true; };
['i18n.js', 'core.js', 'app.js'].forEach(function (f) { win.eval(fs.readFileSync(path.join(root, 'app', f), 'utf8')); });
win.document.dispatchEvent(new win.Event('DOMContentLoaded'));

var K = { OK: 13, BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
function key(k) { var e = new win.KeyboardEvent('keydown', { bubbles: true }); Object.defineProperty(e, 'keyCode', { get: function () { return k; } }); win.document.dispatchEvent(e); }
function $(sel) { return win.document.querySelector(sel); }
function text(sel) { var n = $(sel); return n ? n.textContent : ''; }
function rows() { return Array.prototype.map.call(win.document.querySelectorAll('#rows .row .nm'), function (n) { return n.textContent; }); }
function allNames() { return win.__pouch.st.list.map(function (e) { return e.name; }); }
function focused() { var n = $('#rows .row.focus .nm'); return n ? n.textContent : ''; }
function menuLabels() { return Array.prototype.map.call(win.document.querySelectorAll('#modal .mi'), function (n) { return n.firstChild.textContent; }); }
function until(fn, cb, label) {
  var t0 = Date.now();
  (function poll() {
    var ok = false; try { ok = fn(); } catch (e) {}
    if (ok) return cb();
    if (Date.now() - t0 > 15000) throw new Error('timed out waiting: ' + label + ' | rows ' + rows().join(',') + ' | tasks ' + JSON.stringify(win.__pouch.st.tasks.map(function (t) { return t.state; })) + ' | modal ' + !!$('#modal.show'));
    setTimeout(poll, 20);
  })();
}
function pickMenu(label) {
  var labels = menuLabels(), idx = labels.indexOf(label);
  assert.ok(idx >= 0, 'menu has no "' + label + '": ' + labels.join(', '));
  var st = win.__pouch;
  // Move with Down keys to the item, then OK.
  var cur = +$('#modal .mi.focus').getAttribute('data-i');
  while (cur !== idx) { key(K.DOWN); cur = +$('#modal .mi.focus').getAttribute('data-i'); }
  key(K.OK);
  void st;
}

var steps = [
  ['opens on the USB drive with folders first', function (next) {
    until(function () { return rows().length >= 4; }, function () {
      assert.deepEqual(rows().slice(0, 2), ['Movies', 'Photos']);
      assert.ok(/USB/.test(text('#crumb')));
      next();
    }, 'first listing');
  }],
  ['Down + OK opens a folder; long list scrolls', function (next) {
    key(K.DOWN); assert.strictEqual(focused(), 'Photos');
    key(K.OK);
    until(function () { return focused() === 'img1.jpg'; }, function () {
      assert.strictEqual(rows().length, 12);
      for (var i = 0; i < 20; i++) key(K.DOWN);
      assert.strictEqual(focused(), 'img21.jpg');
      assert.ok(rows().indexOf('img21.jpg') >= 0);
      next();
    }, 'photos');
  }],
  ['Back goes up and refocuses the folder', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'Photos'; }, next, 'back up');
  }],
  ['Yellow selects, Blue menu offers Copy, Paste needs a target', function (next) {
    key(K.UP); assert.strictEqual(focused(), 'Movies');
    key(K.YELLOW); // selects Movies, focus moves on
    assert.ok($('#rows .row.sel'));
    key(K.BLUE);
    var labels = menuLabels();
    assert.ok(labels.indexOf('Copy') >= 0 && labels.indexOf('Delete') >= 0 && labels.indexOf('Compress…') >= 0, labels.join(', '));
    pickMenu('Copy');
    assert.ok(/to copy/.test(text('#bar')));
    next();
  }],
  ['Paste in Photos copies the folder there', function (next) {
    assert.strictEqual(focused(), 'Photos', 'focus ' + focused() + ' modal ' + !!$('#modal.show') + ' zone ' + win.__pouch.st.zone);
    key(K.OK); // focus is on Photos after the selection moved down
    // Pouch remembers the last focused entry of each folder.
    until(function () { return focused() === 'img21.jpg'; }, function () {
      key(K.BLUE); pickMenu('Paste here');
      until(function () { return allNames().indexOf('Movies') >= 0; }, function () {
        assert.ok(fs.existsSync(path.join(usb, 'Photos', 'Movies', 'trip.mp4')));
        next();
      }, 'paste');
    }, 'open photos');
  }],
  ['Open a ZIP like a folder and extract one file next to it', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'Photos'; }, function () {
      var idx = allNames().indexOf('pack.zip') - allNames().indexOf(focused());
      for (var i = 0; i < idx; i++) key(K.DOWN);
      assert.strictEqual(focused(), 'pack.zip');
      key(K.OK);
      until(function () { return allNames().indexOf('img3.jpg') >= 0 && /pack\.zip/.test(text('#crumb')); }, function () {
        var j = allNames().indexOf('img3.jpg'), cur = allNames().indexOf(focused());
        while (cur < j) { key(K.DOWN); cur++; }
        assert.strictEqual(focused(), 'img3.jpg');
        key(K.BLUE); pickMenu('Extract here');
        until(function () { return fs.existsSync(path.join(usb, 'img3.jpg')); }, next, 'extract');
      }, 'zip listing');
    }, 'back to usb');
  }],
  ['Compress dialog makes a 7z with a password', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'pack.zip'; }, function () {
      key(K.UP); key(K.UP); key(K.UP);
      until(function () { return focused() === 'Photos'; }, function () {
        key(K.BLUE); pickMenu('Compress…');
        assert.strictEqual(text('#modal .mtitle'), 'Compress Photos');
        // Fields: name, format, level, password, Start.
        win.document.getElementById('mi0').value = 'photos-backup';
        key(K.DOWN); key(K.RIGHT); // format: 7z
        assert.strictEqual(text('#mi1'), '7z');
        key(K.DOWN); key(K.LEFT); // level: Fast
        key(K.DOWN); win.document.getElementById('mi3').value = 'pw';
        key(K.DOWN); key(K.OK);
        until(function () { return allNames().indexOf('photos-backup.7z') >= 0; }, function () {
          var list = spawnSync(hostZip, ['l', '-ppw', path.join(usb, 'photos-backup.7z')], { encoding: 'utf8' });
          assert.strictEqual(list.status, 0);
          assert.ok(/img30\.jpg/.test(list.stdout));
          next();
        }, '7z made');
      }, 'focus photos');
    }, 'back from zip');
  }],
  ['Green opens the task list with finished tasks', function (next) {
    key(K.GREEN);
    var labels = menuLabels();
    assert.ok(labels.some(function (l) { return /^Compress: Photos/.test(l); }), labels.join(' | '));
    key(K.BACK);
    assert.ok(!$('#modal.show'));
    next();
  }],
  ['Delete asks first, then removes', function (next) {
    var idx = allNames().indexOf('photos-backup.7z'), cur = allNames().indexOf(focused());
    while (cur < idx) { key(K.DOWN); cur++; }
    while (cur > idx) { key(K.UP); cur--; }
    key(K.BLUE); pickMenu('Delete');
    assert.ok(/Delete “photos-backup.7z”\?/.test(text('#modal .mtitle')), text('#modal .mtitle'));
    key(K.DOWN); key(K.OK);
    until(function () { return !fs.existsSync(path.join(usb, 'photos-backup.7z')) && allNames().indexOf('photos-backup.7z') < 0; }, next, 'deleted');
  }],
  ['Left goes to the sidebar, which lists the places and tasks', function (next) {
    key(K.LEFT);
    var items = Array.prototype.map.call(win.document.querySelectorAll('#side .sitem b'), function (n) { return n.textContent; });
    assert.ok(items.indexOf('Whole system') >= 0 && items.indexOf('Tasks') >= 0, items.join(', '));
    key(K.RIGHT);
    next();
  }],
  ['Opening a text file shows the viewer', function (next) {
    var idx = allNames().indexOf('notes.txt'), cur = allNames().indexOf(focused());
    while (cur < idx) { key(K.DOWN); cur++; }
    while (cur > idx) { key(K.UP); cur--; }
    key(K.OK);
    until(function () { return $('#viewer.show') && /notes\.txt/.test(text('#viewer .vhead')); }, function () {
      key(K.BACK);
      assert.ok(!$('#viewer.show'));
      next();
    }, 'viewer');
  }]
];

var n = 0;
(function run() {
  if (n >= steps.length) { console.log(steps.length + '/' + steps.length + ' UI steps passed (files in ' + tmp + ')'); process.exit(0); }
  var s = steps[n++];
  try {
    s[1](function () { console.log('ok   ' + s[0]); setTimeout(run, 0); });
  } catch (e) { console.log('FAIL ' + s[0] + '\n     ' + (e.stack || e)); process.exit(1); }
})();
process.on('uncaughtException', function (e) { console.log('FAIL ' + (steps[n - 1] || [''])[0] + '\n     ' + (e.stack || e)); process.exit(1); });
