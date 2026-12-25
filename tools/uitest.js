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

process.env.POUCH_TEST_PLACE = usb;
var Service = require('webos-service');
Service.fakes['luna://com.webos.service.pdm/getAttachedStorageDeviceList'] = function () { return { returnValue: true }; };
require(path.join(root, 'service', 'index.js'));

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
['strings.js', 'core.js', 'lib/qrcode.js', 'app.js'].forEach(function (f) { win.eval(fs.readFileSync(path.join(root, 'app', f), 'utf8')); });
win.document.dispatchEvent(new win.Event('DOMContentLoaded'));

var K = { ZERO: 48, OK: 13, BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
function key(k) { var e = new win.KeyboardEvent('keydown', { bubbles: true }); Object.defineProperty(e, 'keyCode', { get: function () { return k; } }); win.document.dispatchEvent(e); }
function $(sel) { return win.document.querySelector(sel); }
function text(sel) { var n = $(sel); return n ? n.textContent : ''; }
function rows() { return Array.prototype.map.call(win.document.querySelectorAll('#rows .row .nm'), function (n) { return n.textContent; }); }
function allNames() { return win.__pouch.st.list.map(function (e) { return e.name; }); }
function focused() { var n = $('#rows .row.focus .nm'); return n ? n.textContent : ''; }
function sideFocused() { var n = $('#sidein .sitem.focus b'); return n ? n.textContent : ''; }
function sideTo(label) {
  for (var i = 0; i < 60 && sideFocused() !== label; i++) key(K.DOWN);
  assert.strictEqual(sideFocused(), label);
}
function focusName(name) {
  var idx = allNames().indexOf(name), cur = allNames().indexOf(win.__pouch.st.list[win.__pouch.st.fi].name);
  assert.ok(idx >= 0, name + ' not listed: ' + allNames().join(','));
  while (cur < idx) { key(K.DOWN); cur++; }
  while (cur > idx) { key(K.UP); cur--; }
  assert.strictEqual(focused(), name);
}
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
  ['first launch shows the tour; OK moves on, Back ends it and it stays closed', function (next) {
    until(function () { return $('#tour.show'); }, function () {
      assert.strictEqual(text('#tourbox h2'), 'Welcome to Pouch');
      assert.ok(/Step 1 of 9/.test(text('#tourbox .step')), text('#tourbox .step'));
      key(K.OK);
      assert.strictEqual(text('#tourbox h2'), 'Places and tools');
      key(K.OK); key(K.OK);
      assert.strictEqual(text('#tourbox h2'), 'The menu');
      key(K.BACK);
      assert.ok(!$('#tour.show'));
      assert.ok(win.localStorage.getItem('pouch.tourDone'));
      next();
    }, 'tour');
  }],
  ['opens on the USB drive with folders first; English labels', function (next) {
    until(function () { return rows().length >= 4; }, function () {
      assert.deepEqual(rows().slice(0, 2), ['Movies', 'Photos']);
      assert.ok(/USB drive 1/.test(text('#crumb')), text('#crumb'));
      assert.ok(/Menu/.test(text('#bar')) && /Select/.test(text('#bar')), text('#bar'));
      next();
    }, 'first listing');
  }],
  ['Down + OK opens a folder; long list scrolls', function (next) {
    key(K.DOWN); assert.strictEqual(focused(), 'Photos', 'zone ' + win.__pouch.st.zone + ' fi ' + win.__pouch.st.fi + ' tour ' + !!win.__pouch.tour() + ' modal ' + !!$('#modal.show') + ' viewer ' + !!$('#viewer.show'));
    key(K.OK);
    until(function () { return focused() === 'img1.jpg'; }, function () {
      assert.strictEqual(rows().length, 12);
      for (var i = 0; i < 20; i++) key(K.DOWN);
      assert.strictEqual(focused(), 'img21.jpg');
      next();
    }, 'photos');
  }],
  ['0 switches to the grid and back', function (next) {
    key(K.ZERO);
    assert.strictEqual(win.document.querySelectorAll('#rows .tile').length, 15);
    assert.ok($('#rows .tile.focus'));
    key(K.ZERO);
    assert.strictEqual(win.document.querySelectorAll('#rows .tile').length, 0);
    next();
  }],
  ['Back goes up and refocuses the folder; folder item counts show', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'Photos' && /30 items/.test(text('#rows')); }, next, 'back up with counts');
  }],
  ['Yellow selects, Blue menu offers the full set, Copy fills the clipboard', function (next) {
    key(K.UP); assert.strictEqual(focused(), 'Movies');
    key(K.YELLOW);
    assert.ok($('#rows .row.sel'));
    key(K.BLUE);
    var labels = menuLabels();
    ['Copy', 'Cut', 'Move to recycle bin', 'Delete permanently', 'Compress…', 'Select all', 'Invert selection', 'New folder', 'New text file', 'Sort and view…'].forEach(function (l) {
      assert.ok(labels.indexOf(l) >= 0, l + ' missing: ' + labels.join(', '));
    });
    pickMenu('Copy');
    assert.ok(/to copy/.test(text('#bar')), text('#bar'));
    next();
  }],
  ['Paste in Photos copies the folder there', function (next) {
    assert.strictEqual(focused(), 'Photos');
    key(K.OK);
    until(function () { return focused() === 'img21.jpg'; }, function () {
      key(K.BLUE); pickMenu('Paste here');
      until(function () { return allNames().indexOf('Movies') >= 0; }, function () {
        assert.ok(fs.existsSync(path.join(usb, 'Photos', 'Movies', 'trip.mp4')));
        next();
      }, 'paste');
    }, 'open photos');
  }],
  ['Pasting where the name exists asks: keep both', function (next) {
    key(K.BLUE); pickMenu('Paste here');
    until(function () { return $('#modal.show') && menuLabels().indexOf('Keep both (rename the new ones)') >= 0; }, function () {
      assert.ok(/already exists/.test(text('#modal .mtitle')), text('#modal .mtitle'));
      pickMenu('Keep both (rename the new ones)');
      until(function () { return fs.existsSync(path.join(usb, 'Photos', 'Movies (2)', 'trip.mp4')); }, next, 'keep both');
    }, 'conflict dialog ' + text('#modal .mtitle') + ' | ' + menuLabels().join(','));
  }],
  ['Open a ZIP like a folder and extract one file next to it', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'Photos'; }, function () {
      focusName('pack.zip');
      key(K.OK);
      until(function () { return allNames().indexOf('img3.jpg') >= 0 && /pack\.zip/.test(text('#crumb')); }, function () {
        focusName('img3.jpg');
        key(K.BLUE); pickMenu('Extract here');
        until(function () { return fs.existsSync(path.join(usb, 'img3.jpg')); }, next, 'extract');
      }, 'zip listing');
    }, 'back to usb');
  }],
  ['Compress dialog makes a 7z with a password', function (next) {
    key(K.BACK);
    until(function () { return focused() === 'pack.zip'; }, function () {
      focusName('Photos');
      key(K.BLUE); pickMenu('Compress…');
      assert.strictEqual(text('#modal .mtitle'), 'Compress Photos');
      win.document.getElementById('mi0').value = 'photos-backup';
      key(K.DOWN); key(K.RIGHT);
      assert.strictEqual(text('#mi1'), '7z');
      key(K.DOWN); key(K.LEFT);
      key(K.DOWN); win.document.getElementById('mi3').value = 'pw';
      key(K.DOWN); key(K.OK);
      until(function () { return allNames().indexOf('photos-backup.7z') >= 0; }, function () {
        var list = spawnSync(hostZip, ['l', '-ppw', path.join(usb, 'photos-backup.7z')], { encoding: 'utf8' });
        assert.strictEqual(list.status, 0);
        assert.ok(/img30\.jpg/.test(list.stdout));
        next();
      }, '7z made');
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
  ['Move to recycle bin asks first, then the file leaves the folder', function (next) {
    focusName('photos-backup.7z');
    key(K.BLUE); pickMenu('Move to recycle bin');
    assert.ok(/recycle bin\?/.test(text('#modal .mtitle')), text('#modal .mtitle'));
    key(K.DOWN); key(K.OK);
    until(function () { return !fs.existsSync(path.join(usb, 'photos-backup.7z')) && allNames().indexOf('photos-backup.7z') < 0; }, function () {
      assert.ok(allNames().indexOf('.pouch-trash') < 0, 'the bin folder stays hidden');
      next();
    }, 'trashed');
  }],
  ['Side panel: places, library, tools; Recycle bin restores the file', function (next) {
    key(K.LEFT);
    var items = Array.prototype.map.call(win.document.querySelectorAll('#side .sitem b'), function (n) { return n.textContent; });
    ['USB drive 1', 'Whole system', 'Recent', 'Pictures', 'Search', 'Recycle bin', 'Wi-Fi transfer', 'Tasks', 'Settings', 'Help'].forEach(function (l) {
      assert.ok(items.indexOf(l) >= 0, l + ' missing: ' + items.join(', '));
    });
    sideTo('Recycle bin'); key(K.OK);
    until(function () { return win.__pouch.st.mode === 'trash' && win.__pouch.st.results.items.length === 1; }, function () {
      key(K.OK); pickMenu('Restore');
      until(function () { return fs.existsSync(path.join(usb, 'photos-backup.7z')); }, function () {
        key(K.BACK);
        until(function () { return win.__pouch.st.mode === 'dir' && allNames().indexOf('photos-backup.7z') >= 0; }, next, 'back to the folder');
      }, 'restored');
    }, 'bin listed');
  }],
  ['Pictures in the library lists the photos on the drive', function (next) {
    key(K.LEFT); sideTo('Pictures'); key(K.OK);
    until(function () { var r = win.__pouch.st.results; return r && r.kind === 'images' && !r.busy; }, function () {
      assert.ok(win.__pouch.st.results.items.length >= 30);
      key(K.BACK);
      until(function () { return win.__pouch.st.mode === 'dir' && !win.__pouch.st.loading; }, next, 'back');
    }, 'pictures');
  }],
  ['Edit a text file and save it with Green', function (next) {
    focusName('notes.txt');
    key(K.BLUE); pickMenu('Edit as text');
    until(function () { return $('#edit'); }, function () {
      assert.strictEqual($('#edit').value, 'hello from the TV');
      $('#edit').value = 'changed on the TV';
      key(K.GREEN);
      until(function () { return fs.readFileSync(path.join(usb, 'notes.txt'), 'utf8') === 'changed on the TV'; }, function () {
        key(K.BACK);
        assert.ok(!$('#viewer.show'));
        next();
      }, 'saved');
    }, 'editor');
  }],
  ['Opening a text file shows the viewer', function (next) {
    key(K.OK);
    until(function () { return $('#viewer.show') && /notes\.txt/.test(text('#viewer .vhead')); }, function () {
      key(K.BACK);
      assert.ok(!$('#viewer.show'));
      next();
    }, 'viewer');
  }],
  ['Wi-Fi transfer shows an address, a PIN and a QR code, and stops', function (next) {
    key(K.LEFT); sideTo('Wi-Fi transfer'); key(K.OK);
    assert.ok(menuLabels().indexOf('Share this folder') >= 0, menuLabels().join(','));
    pickMenu('Share this folder');
    until(function () { return /PIN: \d{4}/.test(text('#modal')) && $('#modal .qr svg'); }, function () {
      pickMenu('Stop sharing');
      until(function () { return menuLabels().indexOf('Share this folder') >= 0; }, function () {
        key(K.BACK); key(K.RIGHT);
        next();
      }, 'stopped');
    }, 'sharing on: ' + text('#toast') + ' / ' + JSON.stringify(win.__pouch.st.share));
  }],
  ['Help lists the keys and can start the tour again', function (next) {
    key(K.LEFT); sideTo('Help'); key(K.OK);
    assert.ok(/Yellow/.test(text('#modal')) && /Blue/.test(text('#modal')), text('#modal'));
    pickMenu('Take the tour again');
    assert.ok($('#tour.show'));
    key(K.BACK);
    key(K.RIGHT);
    next();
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
