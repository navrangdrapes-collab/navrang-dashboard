/**
 * Navrang Drapes operations backend (Google Apps Script + Google Sheet).
 *
 * Every record lives as rows in this spreadsheet, so the data is always yours.
 * The website calls doPost with JSON; this script checks the login token and the
 * person's role before it reads or writes anything. Financial data is only ever
 * sent to owners.
 *
 * Script properties (Project Settings > Script properties):
 *   SHOPIFY_STORE          your-store.myshopify.com
 *   SHOPIFY_CLIENT_ID      from your Dev Dashboard app's Settings page
 *   SHOPIFY_CLIENT_SECRET  from the same page
 *   (or SHOPIFY_TOKEN, if you already have an older admin-created app token: shpat_...)
 */

var SHEETS = {
  Users: ['id', 'email', 'name', 'role', 'active', 'salt', 'hash', 'created'],
  Orders: ['n', 'id', 't', 'x', 'xr', 'cod', 'tags', 'tot', 'cur', 'disc', 'cust', 'ph', 'city', 'li', 'f'],
  Products: ['v', 'p', 'ti', 'sku', 'price', 'qty', 'status'],
  Calls: ['order', 'status', 'attempts', 'outcome', 'cancelReason', 'callbackAt', 'packed', 'notes', 'log', 'by', 'updatedAt'],
  Inbound: ['id', 't', 'name', 'phone', 'order', 'type', 'status', 'notes', 'by', 'updatedAt'],
  Purchases: ['id', 'date', 'supplier', 'v', 'qty', 'notes', 'applied', 'by', 't'],
  RTO: ['id', 't', 'awb', 'order', 'courier', 'v', 'cond', 'photoId', 'thumb', 'restock', 'restockAt', 'applied', 'notes', 'by'],
  IG: ['id', 'title', 'pillar', 'format', 'date', 'time', 'stage', 'v', 'hook', 'caption', 'hashtags', 'audio', 'thumbId', 'thumb', 'm', 'by', 't', 'updatedAt'],
  Fin_Settings: ['key', 'value'],
  Fin_COGS: ['v', 'cost'],
  Fin_Ads: ['day', 'meta', 'google', 'alloc', 'notes', 'by', 't'],
  Fin_RTO: ['rtoId', 'fwd', 'rev', 'pack', 'clean', 'dmg'],
  Audit: ['t', 'user', 'action', 'detail']
};
var JSON_COLS = { tags: 1, li: 1, f: 1, log: 1, m: 1, alloc: 1, value: 1 };
var BOOL_COLS = { cod: 1, packed: 1, applied: 1, restock: 1, active: 1 };
var NUM_COLS = { tot: 1, cur: 1, disc: 1, price: 1, qty: 1, attempts: 1, meta: 1, google: 1, cost: 1, fwd: 1, rev: 1, pack: 1, clean: 1, dmg: 1 };
var SESSION_HOURS = 6;
/** Orders placed before this moment are hidden once it arrives (1 January 2027, 00:00 IST). They stay in the Orders tab. */
var START_AT = '2027-01-01T00:00:00+05:30';

/* ---------------- setup ---------------- */

/** Run once from the editor: creates the tabs and the first owner login. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), SHEETS[name].length).setNumberFormat('@'); // keep everything as plain text
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  ['Fin_Settings', 'Fin_COGS', 'Fin_Ads', 'Fin_RTO', 'Users', 'Audit'].forEach(function (n) {
    ss.getSheetByName(n).setTabColor('#9d542a');
  });
  var ui = SpreadsheetApp.getUi();
  if (!rows_('Users').some(function (u) { return u.role === 'owner'; })) {
    var email = ui.prompt('First owner login', 'Your email address (used as your login ID):', ui.ButtonSet.OK).getResponseText().trim().toLowerCase();
    var pw = ui.prompt('First owner login', 'Choose a password (at least 8 characters):', ui.ButtonSet.OK).getResponseText();
    if (!email || pw.length < 8) { ui.alert('Setup stopped: email and an 8+ character password are needed.'); return; }
    createUser_(email, 'Owner', 'owner', pw);
  }
  installTriggers();
  ui.alert('Navrang Drapes backend is ready. Next: Deploy > New deployment > Web app.');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Navrang Drapes')
    .addItem('Set up / repair', 'setup')
    .addItem('Reset owner login', 'resetOwnerLogin')
    .addItem('Sync Shopify now', 'syncShopify')
    .addItem('Send daily report now', 'sendDailyReport')
    .addToUi();
}

function resetOwnerLogin() {
  var ui = SpreadsheetApp.getUi();
  var owners = rows_('Users').filter(function (u) { return u.role === 'owner'; });
  var current = owners.map(function (u) { return u.email; }).join(', ') || 'none';
  var email = ui.prompt('Reset owner login', 'Current owner login ID(s): ' + current + '\n\nType the login ID (email) to use:', ui.ButtonSet.OK_CANCEL);
  if (email.getSelectedButton() !== ui.Button.OK) return;
  var id = email.getResponseText().trim().toLowerCase();
  if (!id) { ui.alert('No login ID typed. Nothing changed.'); return; }
  var pw = ui.prompt('Reset owner login', 'Type a new password for ' + id + ' (at least 8 characters):', ui.ButtonSet.OK_CANCEL);
  if (pw.getSelectedButton() !== ui.Button.OK) return;
  var p = pw.getResponseText();
  if (p.length < 8) { ui.alert('Password too short. Nothing changed.'); return; }
  var u = rows_('Users').filter(function (x) { return x.email === id; })[0];
  if (u) { u.role = 'owner'; u.active = true; u.salt = uid_(); u.hash = hash_(u.salt, p); upsert_('Users', 'id', u); }
  else createUser_(id, 'Owner', 'owner', p);
  CacheService.getScriptCache().remove('fail:' + id);
  audit_(null, 'resetOwnerLogin', id);
  ui.alert('Done. Log in with ' + id + ' and the password you just typed.');
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncShopify').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('sendDailyReport').timeBased().atHour(22).nearMinute(30).everyDays(1).inTimezone('Asia/Kolkata').create();
  ScriptApp.newTrigger('sendPeriodReports').timeBased().atHour(23).nearMinute(0).everyDays(1).inTimezone('Asia/Kolkata').create();
}

/* ---------------- sheet helpers ---------------- */

function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + '. Run Navrang Drapes > Set up.');
  return sh;
}
function decode_(col, v) {
  if (v === '' || v === null) return JSON_COLS[col] ? null : BOOL_COLS[col] ? false : '';
  if (JSON_COLS[col]) { try { return JSON.parse(v); } catch (e) { return null; } }
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true';
  if (NUM_COLS[col]) return Number(v) || 0;
  if (v instanceof Date) return (col === 'date' || col === 'day') ? Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd') : v.toISOString();
  return String(v);
}
function encode_(col, v) {
  if (v === undefined || v === null) return '';
  if (JSON_COLS[col]) return "'" + JSON.stringify(v);
  if (typeof v === 'string' && /^[=+\-@']/.test(v)) return "'" + v; // stored as literal text, never a formula
  return v;
}
function rows_(name) {
  var sh = sheet_(name), cols = SHEETS[name], last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols.length).getValues().map(function (r) {
    var o = {}; cols.forEach(function (c, i) { o[c] = decode_(c, r[i]); }); return o;
  });
}
function visibleOrders_() {
  var start = new Date(START_AT).getTime(), all = rows_('Orders');
  if (Date.now() < start) return all;
  return all.filter(function (o) { return new Date(o.t).getTime() >= start; });
}
function upsert_(name, keyCol, obj) {
  var sh = sheet_(name), cols = SHEETS[name], ki = cols.indexOf(keyCol), last = sh.getLastRow();
  var row = cols.map(function (c) { return encode_(c, obj[c]); });
  if (last >= 2) {
    var keys = sh.getRange(2, ki + 1, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(obj[keyCol])) { sh.getRange(i + 2, 1, 1, cols.length).setValues([row]); return; }
    }
  }
  sh.appendRow(row);
}
function delete_(name, keyCol, key) {
  var sh = sheet_(name), ki = SHEETS[name].indexOf(keyCol), last = sh.getLastRow();
  if (last < 2) return;
  var keys = sh.getRange(2, ki + 1, last - 1, 1).getValues();
  for (var i = keys.length - 1; i >= 0; i--) if (String(keys[i][0]) === String(key)) sh.deleteRow(i + 2);
}
function replaceAll_(name, objs) {
  var sh = sheet_(name), cols = SHEETS[name], last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, cols.length).clearContent();
  if (!objs.length) return;
  sh.getRange(2, 1, objs.length, cols.length).setValues(objs.map(function (o) { return cols.map(function (c) { return encode_(c, o[c]); }); }));
  if (sh.getLastRow() > objs.length + 1) sh.deleteRows(objs.length + 2, sh.getLastRow() - objs.length - 1);
}
function setting_(key, fallback) {
  var r = rows_('Fin_Settings').filter(function (x) { return x.key === key; })[0];
  return r && r.value != null ? r.value : fallback;
}
function setSetting_(key, value) { upsert_('Fin_Settings', 'key', { key: key, value: value }); }
function audit_(user, action, detail) {
  try { sheet_('Audit').appendRow([new Date().toISOString(), user ? user.email : '', action, String(detail || '').slice(0, 300)]); } catch (e) {}
}
function uid_() { return Utilities.getUuid(); }

/* ---------------- auth ---------------- */

function hash_(salt, pw) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pw, Utilities.Charset.UTF_8);
  for (var i = 0; i < 300; i++) b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b.concat(Utilities.newBlob(salt).getBytes()));
  return Utilities.base64Encode(b);
}
function createUser_(email, name, role, pw) {
  var salt = uid_();
  var u = { id: uid_(), email: email.toLowerCase().trim(), name: name, role: role, active: true, salt: salt, hash: hash_(salt, pw), created: new Date().toISOString() };
  upsert_('Users', 'id', u);
  return u;
}
function login_(email, pw) {
  var cache = CacheService.getScriptCache(), k = 'fail:' + String(email).toLowerCase();
  var fails = Number(cache.get(k) || 0);
  if (fails >= 5) throw new Error('Too many wrong tries. Wait 15 minutes.');
  var u = rows_('Users').filter(function (x) { return x.email === String(email).toLowerCase().trim(); })[0];
  if (!u || !u.active || hash_(u.salt, pw) !== u.hash) {
    cache.put(k, String(fails + 1), 900);
    throw new Error('Wrong ID or password.');
  }
  cache.remove(k);
  var token = uid_() + uid_();
  cache.put('s:' + token, u.id, SESSION_HOURS * 3600);
  audit_(u, 'login', '');
  return { token: token, user: publicUser_(u) };
}
function publicUser_(u) { return { id: u.id, email: u.email, name: u.name, role: u.role, active: u.active }; }
function auth_(token) {
  if (!token) throw new Error('AUTH');
  var id = CacheService.getScriptCache().get('s:' + token);
  if (!id) throw new Error('AUTH');
  var u = rows_('Users').filter(function (x) { return x.id === id; })[0];
  if (!u || !u.active) throw new Error('AUTH');
  return u;
}
function need_(u, roles) { if (roles.indexOf(u.role) < 0) throw new Error('Your role cannot do this.'); }

/* ---------------- web entry ---------------- */

function doGet() {
  return ContentService.createTextOutput('Navrang Drapes backend is running.');
}
function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents || '{}');
    out = { ok: true, data: route_(req) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  var a = req.action;
  if (a === 'login') return login_(req.email, req.password);
  var u = auth_(req.token);
  var lock = LockService.getScriptLock();
  var writes = a !== 'data' && a !== 'photo' && a !== 'me';
  if (writes) lock.waitLock(20000);
  try {
    switch (a) {
      case 'me': return publicUser_(u);
      case 'logout': CacheService.getScriptCache().remove('s:' + req.token); return true;
      case 'data': return data_(u);
      case 'photo': return photo_(req.id);
      case 'changePassword':
        if (hash_(u.salt, req.old || '') !== u.hash) throw new Error('Current password is wrong.');
        if (String(req.password || '').length < 8) throw new Error('Use at least 8 characters.');
        u.salt = uid_(); u.hash = hash_(u.salt, req.password); upsert_('Users', 'id', u); audit_(u, 'changePassword', ''); return true;
      case 'saveCall': need_(u, ['owner', 'intern']); return saveCall_(u, req.call);
      case 'cancelOrder': need_(u, ['owner', 'staff']); return cancelOrder_(u, req.order, req.reason, req.notes);
      case 'keepOrder': need_(u, ['owner', 'staff']); return keepOrder_(u, req.order);
      case 'checkOrder': need_(u, ['owner', 'staff']); return checkOrder_(u, req.order);
      case 'saveInbound': need_(u, ['owner', 'intern']); return saveInbound_(u, req.rec);
      case 'savePurchase': need_(u, ['owner', 'staff']); return savePurchase_(u, req.rec);
      case 'saveRto': return saveRto_(u, req.rec, req.photo);
      case 'restockRto': return restockRto_(u, req.id);
      case 'setApplied': need_(u, ['owner']); return setApplied_(u, req.kind, req.id, req.value);
      case 'saveIg': need_(u, ['owner', 'intern']); return saveIg_(u, req.rec, req.thumb);
      case 'deleteIg': need_(u, ['owner', 'intern']); delete_('IG', 'id', req.id); audit_(u, 'deleteIg', req.id); return true;
      case 'saveAds': need_(u, ['owner']); upsert_('Fin_Ads', 'day', { day: req.day, meta: +req.meta || 0, google: +req.google || 0, alloc: req.alloc || {}, notes: req.notes || '', by: u.id, t: new Date().toISOString() }); return true;
      case 'saveTargets': need_(u, ['owner']); setSetting_('targets', req.targets || {}); return true;
      case 'saveCosts': need_(u, ['owner']); return saveCosts_(u, req.costs);
      case 'saveRtoOverride': need_(u, ['owner']); upsert_('Fin_RTO', 'rtoId', { rtoId: req.id, fwd: req.v.fwd, rev: req.v.rev, pack: req.v.pack, clean: req.v.clean, dmg: req.v.dmg }); return true;
      case 'saveReports': need_(u, ['owner']); var r = setting_('reports', {}); r.to = (req.to || []).filter(function (x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); }); setSetting_('reports', r); return true;
      case 'sendReport': need_(u, ['owner']); return sendReport_(req.kind);
      case 'syncNow': need_(u, ['owner']); return syncShopify();
      case 'addUser': need_(u, ['owner']); return addUser_(u, req);
      case 'updateUser': need_(u, ['owner']); return updateUser_(u, req);
      default: throw new Error('Unknown action ' + a);
    }
  } finally { if (writes) lock.releaseLock(); }
}

/* ---------------- data bundle (filtered by role) ---------------- */

function data_(u) {
  var role = u.role, owner = role === 'owner';
  var users = rows_('Users');
  var calls = {}; rows_('Calls').forEach(function (c) { calls[String(c.order).replace('#', '')] = c; });
  // staff see where each order stands, not the call notes or history
  var brief = {}; Object.keys(calls).forEach(function (k) { var c = calls[k]; brief[k] = { order: c.order, status: c.status, attempts: c.attempts, outcome: c.outcome, cancelReason: c.cancelReason, callbackAt: c.callbackAt, packed: c.packed }; });
  var purchases = rows_('Purchases');
  if (role === 'intern') purchases = purchases.map(function (p) { return { id: p.id, date: p.date, v: p.v, qty: p.qty, applied: p.applied }; });
  var d = {
    me: publicUser_(u),
    orders: visibleOrders_(),
    products: rows_('Products'),
    calls: role === 'staff' ? brief : calls,
    inbound: role === 'staff' ? [] : rows_('Inbound'),
    purchases: purchases,
    rto: rows_('RTO'),
    ig: role === 'staff' ? [] : rows_('IG'),
    names: users.reduce(function (m, x) { m[x.id] = x.name || x.email; return m; }, {}),
    shopSynced: PropertiesService.getScriptProperties().getProperty('LAST_SYNC') || '',
    syncErr: PropertiesService.getScriptProperties().getProperty('LAST_SYNC_ERROR') || '',
    lowStock: (setting_('costs', {}) || {}).lowStock || 3
  };
  d.bank = { hashtags: uniq_(d.ig.map(function (g) { return g.hashtags; })), audio: uniq_(d.ig.map(function (g) { return g.audio; })) };
  if (owner) {
    d.costs = finCosts_();
    d.ads = finAds_();
    d.reports = setting_('reports', { to: [], lastSent: {} });
    d.users = users.map(publicUser_);
  }
  return d;
}
function uniq_(a) { var s = {}; a.forEach(function (x) { if (x) s[x] = 1; }); return Object.keys(s).slice(-60); }
function finCosts_() {
  var c = setting_('costs', { pack: 80, ship: 85, codFee: 40, rtoFreight: 85, dryClean: 120, lowStock: 3, overheads: { staff: 0, tools: 0, studio: 0, other: 0 } });
  c.cogs = {}; rows_('Fin_COGS').forEach(function (r) { c.cogs[r.v] = r.cost; });
  c.rtoOverride = {}; rows_('Fin_RTO').forEach(function (r) { c.rtoOverride[r.rtoId] = { fwd: r.fwd, rev: r.rev, pack: r.pack, clean: r.clean, dmg: r.dmg }; });
  return c;
}
function finAds_() {
  var days = {}; rows_('Fin_Ads').forEach(function (r) { var k = String(r.day).slice(0, 10); days[k] = { meta: r.meta, google: r.google, alloc: r.alloc || {}, notes: r.notes }; });
  return { days: days, targets: setting_('targets', {}) };
}

/* ---------------- writes ---------------- */

function saveCall_(u, c) {
  if (c.outcome === 'Cancelled' && !c.cancelReason) throw new Error('A cancellation needs a reason.');
  var prev = rows_('Calls').filter(function (x) { return x.order === c.order; })[0] || {};
  var now = new Date().toISOString();
  var log = (prev.log || []).concat([{ t: now, by: u.id, status: c.status, outcome: c.outcome, notes: c.notes }]).slice(-20);
  upsert_('Calls', 'order', { order: c.order, status: c.status, attempts: Math.min(3, +c.attempts || 0), outcome: c.outcome, cancelReason: c.cancelReason || '', callbackAt: c.callbackAt || '', packed: !!c.packed, notes: c.notes || '', log: log, by: u.id, updatedAt: now });
  audit_(u, 'saveCall', c.order + ' ' + c.outcome);
  return true;
}
function order_(n) {
  var o = rows_('Orders').filter(function (x) { return x.n === n; })[0];
  if (!o) throw new Error('Order not found.');
  return o;
}
/** Records why an order is cancelled. The cancellation itself is done in Shopify and arrives with the sync. */
function cancelOrder_(u, n, reason, notes) {
  if (CANCEL_R.indexOf(reason) < 0) throw new Error('A cancellation needs a reason.');
  var o = order_(n);
  if (!o.x && o.f && o.f.length) throw new Error('This order is already dispatched, so it cannot be cancelled. Log it as an RTO if it comes back.');
  var c = rows_('Calls').filter(function (x) { return x.order === n; })[0] || { order: n, status: 'pending', attempts: 0 };
  var now = new Date().toISOString();
  c.outcome = 'Cancelled'; c.cancelReason = reason; c.packed = false;
  if (notes) c.notes = String(notes).slice(0, 500);
  c.log = (c.log || []).concat([{ t: now, by: u.id, status: c.status, outcome: 'Cancelled', notes: [reason, notes].filter(String).join(': ') }]).slice(-20);
  c.by = u.id; c.updatedAt = now;
  upsert_('Calls', 'order', c); audit_(u, 'cancelOrder', n + ' ' + reason); return true;
}
/** Undoes cancelOrder_ while the order is still open in Shopify, going back to the last customer response. */
function keepOrder_(u, n) {
  if (order_(n).x) throw new Error('This order is already cancelled in Shopify.');
  var c = rows_('Calls').filter(function (x) { return x.order === n; })[0];
  if (!c || c.outcome !== 'Cancelled') return true;
  var now = new Date().toISOString();
  var before = (c.log || []).filter(function (l) { return l.outcome && l.outcome !== 'Cancelled'; }).pop();
  c.outcome = before ? before.outcome : ''; c.cancelReason = '';
  c.log = (c.log || []).concat([{ t: now, by: u.id, status: c.status, outcome: c.outcome, notes: 'Cancellation withdrawn' }]).slice(-20);
  c.by = u.id; c.updatedAt = now;
  upsert_('Calls', 'order', c); audit_(u, 'keepOrder', n); return true;
}
/** Reads one order from Shopify now, instead of waiting for the 15-minute sync. */
function checkOrder_(u, n) {
  var old = order_(n);
  var node = gql_('query($id:ID!){order(id:$id){' + OF + '}}', { id: 'gid://shopify/Order/' + old.id }).order;
  if (!node) throw new Error('Shopify no longer has this order.');
  var o = orderRow_(node);
  upsert_('Orders', 'n', o);
  if (o.f.length && !(old.f && old.f.length)) audit_(u, 'dispatched', n + ' ' + o.f[0].co + ' ' + o.f[0].awb);
  if (o.x && !old.x) audit_(u, 'cancelled in Shopify', n);
  return o;
}
function saveInbound_(u, r) {
  if (!r.name || !r.phone || !r.type) throw new Error('Name, phone and inquiry type are required.');
  var rec = { id: r.id || uid_(), t: r.t || new Date().toISOString(), name: r.name, phone: r.phone, order: r.order || '', type: r.type, status: r.status || 'Pending', notes: r.notes || '', by: r.by || u.id, updatedAt: new Date().toISOString() };
  upsert_('Inbound', 'id', rec); audit_(u, 'saveInbound', rec.phone); return rec.id;
}
function savePurchase_(u, r) {
  if (!r.supplier || !r.v || !(+r.qty > 0)) throw new Error('Supplier, saree and quantity are required.');
  var rec = { id: uid_(), date: r.date, supplier: r.supplier, v: r.v, qty: +r.qty, notes: r.notes || '', applied: false, by: u.id, t: new Date().toISOString() };
  upsert_('Purchases', 'id', rec); audit_(u, 'savePurchase', r.v + ' +' + r.qty); return rec.id;
}
function folder_(name) {
  var props = PropertiesService.getScriptProperties(), key = 'FOLDER_' + name, id = props.getProperty(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var parent = DriveApp.getFileById(SpreadsheetApp.getActive().getId()).getParents();
  var f = (parent.hasNext() ? parent.next() : DriveApp.getRootFolder()).createFolder('Navrang Drapes - ' + name);
  props.setProperty(key, f.getId()); return f;
}
function savePhoto_(b64, mime, name, folder) {
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), mime || 'image/jpeg', name);
  return folder_(folder).createFile(blob).getId();
}
function saveRto_(u, r, photo) {
  if (!r.awb || !r.order || !r.v || !r.cond) throw new Error('RTO number, order, saree and condition are required.');
  if (!photo || !photo.full) throw new Error('A photo of the returned saree is required.');
  if (r.restock && r.cond === 'Damaged') throw new Error('A damaged saree cannot be restocked.');
  var id = uid_(), now = new Date().toISOString();
  var photoId = savePhoto_(photo.full, 'image/jpeg', 'RTO ' + r.awb + '.jpg', 'RTO photos');
  upsert_('RTO', 'id', { id: id, t: now, awb: r.awb, order: r.order, courier: r.courier, v: r.v, cond: r.cond, photoId: photoId, thumb: photo.thumb || '', restock: !!r.restock, restockAt: r.restock ? now : '', applied: false, notes: r.notes || '', by: u.id });
  audit_(u, 'saveRto', r.awb); return id;
}
function restockRto_(u, id) {
  var r = rows_('RTO').filter(function (x) { return x.id === id; })[0];
  if (!r) throw new Error('RTO not found.');
  if (r.cond === 'Damaged') throw new Error('A damaged saree cannot be restocked.');
  r.restock = true; r.restockAt = new Date().toISOString(); upsert_('RTO', 'id', r); audit_(u, 'restock', r.awb); return true;
}
function setApplied_(u, kind, id, value) {
  var tab = kind === 'rto' ? 'RTO' : 'Purchases';
  var r = rows_(tab).filter(function (x) { return x.id === id; })[0]; if (!r) throw new Error('Not found.');
  r.applied = !!value; upsert_(tab, 'id', r); audit_(u, 'applied ' + kind, id); return true;
}
function saveIg_(u, r, thumb) {
  if (!r.title || !r.date) throw new Error('Title and date are required.');
  var prev = r.id ? rows_('IG').filter(function (x) { return x.id === r.id; })[0] : null;
  var rec = { id: r.id || uid_(), title: r.title, pillar: r.pillar, format: r.format, date: r.date, time: r.time || '', stage: r.stage, v: r.v || '', hook: r.hook || '', caption: r.caption || '', hashtags: r.hashtags || '', audio: r.audio || '', thumbId: prev ? prev.thumbId : '', thumb: prev ? prev.thumb : '', m: r.m || {}, by: prev ? prev.by : u.id, t: prev ? prev.t : new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (thumb && thumb.full) { rec.thumbId = savePhoto_(thumb.full, 'image/jpeg', 'IG ' + r.title + '.jpg', 'Instagram'); rec.thumb = thumb.thumb || ''; }
  upsert_('IG', 'id', rec); return rec.id;
}
function saveCosts_(u, c) {
  var cogs = c.cogs || {};
  var base = { pack: +c.pack || 0, ship: +c.ship || 0, codFee: +c.codFee || 0, rtoFreight: +c.rtoFreight || 0, dryClean: +c.dryClean || 0, lowStock: +c.lowStock || 0, overheads: c.overheads || {} };
  setSetting_('costs', base);
  replaceAll_('Fin_COGS', Object.keys(cogs).map(function (v) { return { v: v, cost: +cogs[v] }; }));
  audit_(u, 'saveCosts', ''); return true;
}
function addUser_(u, r) {
  var email = String(r.email || '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email as the login ID.');
  if (['owner', 'staff', 'intern'].indexOf(r.role) < 0) throw new Error('Pick a role.');
  if (String(r.password || '').length < 8) throw new Error('Temporary password needs 8+ characters.');
  if (rows_('Users').some(function (x) { return x.email === email; })) throw new Error('That login already exists.');
  var nu = createUser_(email, r.name || email, r.role, r.password); audit_(u, 'addUser', email + ' ' + r.role); return publicUser_(nu);
}
function updateUser_(u, r) {
  var t = rows_('Users').filter(function (x) { return x.id === r.id; })[0]; if (!t) throw new Error('User not found.');
  if (r.role) t.role = r.role;
  if (r.active !== undefined) t.active = !!r.active;
  if (r.name) t.name = r.name;
  if (r.password) { if (String(r.password).length < 8) throw new Error('Use at least 8 characters.'); t.salt = uid_(); t.hash = hash_(t.salt, r.password); }
  var owners = rows_('Users').filter(function (x) { return x.role === 'owner' && x.active && x.id !== t.id; }).length;
  if (!owners && (t.role !== 'owner' || !t.active)) throw new Error('Keep at least one active owner.');
  upsert_('Users', 'id', t); audit_(u, 'updateUser', t.email); return publicUser_(t);
}
function photo_(id) {
  var ok = rows_('RTO').some(function (r) { return r.photoId === id; }) || rows_('IG').some(function (r) { return r.thumbId === id; });
  if (!ok) throw new Error('Photo not found.');
  var b = DriveApp.getFileById(id).getBlob();
  return { mime: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) };
}

/* ---------------- Shopify sync ---------------- */

var OF = 'id name createdAt cancelledAt cancelReason paymentGatewayNames tags totalPriceSet{shopMoney{amount}} currentTotalPriceSet{shopMoney{amount}} totalDiscountsSet{shopMoney{amount}} shippingAddress{name phone city} phone lineItems(first:10){nodes{title quantity variant{id} discountedTotalSet{shopMoney{amount}}}} fulfillments(first:3){createdAt displayStatus trackingInfo{company number}}';
var OQ = 'query($first:Int,$after:String,$q:String){orders(first:$first,after:$after,sortKey:CREATED_AT,reverse:true,query:$q){pageInfo{hasNextPage endCursor} nodes{' + OF + '}}}';
var PQ = 'query($first:Int,$after:String){productVariants(first:$first,after:$after){pageInfo{hasNextPage endCursor} nodes{id sku price inventoryQuantity inventoryItem{unitCost{amount}} product{id title status}}}}';

function gql_(query, variables) {
  var p = PropertiesService.getScriptProperties();
  var store = String(p.getProperty('SHOPIFY_STORE') || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!store) throw new Error('Add SHOPIFY_STORE in Project Settings > Script properties.');
  var token = shopifyToken_(store);
  var res = UrlFetchApp.fetch('https://' + store + '/admin/api/2026-10/graphql.json', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'X-Shopify-Access-Token': token }, payload: JSON.stringify({ query: query, variables: variables })
  });
  var j = JSON.parse(res.getContentText());
  if (res.getResponseCode() >= 300 || j.errors) throw new Error('Shopify: ' + (j.errors ? JSON.stringify(j.errors).slice(0, 200) : res.getResponseCode()));
  return j.data;
}
/** Uses a fixed token if given, else Shopify's client credentials grant (token lasts ~24h, cached 23h). */
function shopifyToken_(store) {
  var p = PropertiesService.getScriptProperties();
  var fixed = p.getProperty('SHOPIFY_TOKEN'); if (fixed) return fixed;
  var id = p.getProperty('SHOPIFY_CLIENT_ID'), secret = p.getProperty('SHOPIFY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('Add SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in Script properties.');
  var cache = CacheService.getScriptCache(), cached = cache.get('shopify_token');
  if (cached) return cached;
  var res = UrlFetchApp.fetch('https://' + store + '/admin/oauth/access_token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'client_credentials', client_id: id, client_secret: secret }
  });
  var j = {}; try { j = JSON.parse(res.getContentText()); } catch (e) {}
  if (!j.access_token) throw new Error('Shopify login failed (' + res.getResponseCode() + '): ' + (j.error_description || j.error || res.getContentText()).toString().slice(0, 150));
  cache.put('shopify_token', j.access_token, 6 * 3600); // cache limit is 6h; refreshed as needed
  return j.access_token;
}
function num_(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
function gid_(g) { return String(g || '').split('/').pop(); }

function orderRow_(o) {
  return {
    n: o.name, id: gid_(o.id), t: o.createdAt, x: o.cancelledAt || '', xr: o.cancelReason || '',
    cod: (o.paymentGatewayNames || []).some(function (g) { return /cod|cash/i.test(g); }), tags: o.tags || [],
    tot: num_(o.totalPriceSet.shopMoney.amount), cur: num_(o.currentTotalPriceSet.shopMoney.amount), disc: num_(o.totalDiscountsSet.shopMoney.amount),
    cust: o.shippingAddress ? (o.shippingAddress.name || '') : '', ph: (o.shippingAddress && o.shippingAddress.phone) || o.phone || '', city: o.shippingAddress ? o.shippingAddress.city : '',
    li: o.lineItems.nodes.map(function (l) { return { v: gid_(l.variant && l.variant.id), ti: l.title, q: l.quantity, amt: num_(l.discountedTotalSet.shopMoney.amount) }; }),
    f: (o.fulfillments || []).map(function (f) { var ti = (f.trackingInfo || [])[0] || {}; return { t: f.createdAt, s: f.displayStatus, co: ti.company || '', awb: ti.number || '' }; }).sort(function (a, b) { return a.t < b.t ? -1 : 1; })
  };
}

function syncShopify() {
  var props = PropertiesService.getScriptProperties();
  try {
    var since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
    var orders = [], after = null, i, d;
    for (i = 0; i < 6; i++) {
      d = gql_(OQ, { first: 100, after: after, q: "created_at:>='" + since + "T00:00:00+05:30'" }).orders;
      orders = orders.concat(d.nodes); if (!d.pageInfo.hasNextPage) break; after = d.pageInfo.endCursor;
    }
    var list = orders.map(orderRow_);
    var vars = []; after = null;
    for (i = 0; i < 6; i++) {
      d = gql_(PQ, { first: 100, after: after }).productVariants;
      vars = vars.concat(d.nodes); if (!d.pageInfo.hasNextPage) break; after = d.pageInfo.endCursor;
    }
    var used = {}; list.forEach(function (o) { o.li.forEach(function (l) { used[l.v] = 1; }); });
    var prods = vars.filter(function (v) { return v.product.status === 'ACTIVE' || used[gid_(v.id)] || v.inventoryQuantity > 0; })
      .map(function (v) { return { v: gid_(v.id), p: gid_(v.product.id), ti: v.product.title, sku: v.sku || '', price: num_(v.price), qty: v.inventoryQuantity || 0, status: v.product.status }; });
    replaceAll_('Orders', list);
    replaceAll_('Products', prods);
    // fill in cost prices from Shopify where owners have none
    var have = {}; rows_('Fin_COGS').forEach(function (r) { have[r.v] = 1; });
    vars.forEach(function (v) { var uc = v.inventoryItem && v.inventoryItem.unitCost; if (uc && !have[gid_(v.id)]) upsert_('Fin_COGS', 'v', { v: gid_(v.id), cost: num_(uc.amount) }); });
    props.setProperty('LAST_SYNC', new Date().toISOString());
    props.deleteProperty('LAST_SYNC_ERROR');
    return { orders: list.length, products: prods.length };
  } catch (e) {
    props.setProperty('LAST_SYNC_ERROR', String(e.message || e).slice(0, 300));
    throw e;
  }
}

/* ---------------- reports (uses Calc.gs, the same maths as the website) ---------------- */

function loadCalcState_() {
  var calls = {}; rows_('Calls').forEach(function (c) { calls[String(c.order).replace('#', '')] = c; });
  S = { orders: visibleOrders_(), products: rows_('Products'), calls: calls, inbound: rows_('Inbound'), purchases: rows_('Purchases'),
    rto: rows_('RTO'), ig: rows_('IG'), costs: finCosts_(), ads: finAds_(), reports: setting_('reports', {}), per: '7d', q: '',
    shopSynced: PropertiesService.getScriptProperties().getProperty('LAST_SYNC') || '' };
  S.lowStock = S.costs.lowStock || 3;
}
function sendReport_(kind) {
  loadCalcState_();
  var to = (S.reports && S.reports.to) || [];
  if (!to.length) throw new Error('Add report recipients first.');
  var p = reportPeriod(kind);
  var csv = reportCsv(kind);
  MailApp.sendEmail(to.join(','), 'Navrang Drapes · ' + p[2], 'Open this email in an HTML-capable mail app to see the report.', {
    htmlBody: reportHtml(kind), name: 'Navrang Drapes Dashboard',
    attachments: [Utilities.newBlob(csv, 'text/csv', 'navrang-' + kind + '-' + p[1] + '.csv')]
  });
  var r = setting_('reports', {}); r.lastSent = r.lastSent || {}; r.lastSent[kind] = new Date().toISOString(); setSetting_('reports', r);
  return { sent: to.length };
}
function sendDailyReport() { try { syncShopify(); } catch (e) {} sendReport_('daily'); }
function sendPeriodReports() {
  var now = new Date();
  var dow = Utilities.formatDate(now, 'Asia/Kolkata', 'u'); // 7 = Sunday
  var day = Number(Utilities.formatDate(now, 'Asia/Kolkata', 'd'));
  var y = Number(Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy')), m = Number(Utilities.formatDate(now, 'Asia/Kolkata', 'M'));
  var lastDay = new Date(y, m, 0).getDate();
  if (dow === '7') sendReport_('weekly');
  if (day === 15) sendReport_('h1');
  if (day === Math.min(30, lastDay)) sendReport_('m');
}
