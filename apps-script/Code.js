/**
 * CBC Hitting League — Google Apps Script backend.
 *
 * Paste this file into the sheet's Apps Script editor (Extensions → Apps Script),
 * run setup() once, set the SCORER_PIN script property, and deploy as a web app.
 * See README.md for the step-by-step guide.
 */

var TABS = {
  Teams: ['id', 'name', 'short_name', 'color', 'active'],
  Games: ['id', 'date', 'time', 'away_team_id', 'home_team_id', 'label', 'status', 'away_score', 'home_score', 'started_at', 'finalized_at'],
  Events: ['id', 'game_id', 'inning', 'half', 'batter', 'code', 'points', 'team_id', 'created_at', 'voided'],
  Scoring: ['code', 'label', 'side', 'points', 'ends_turn', 'sort_order', 'active'],
};
var KEYS = { Teams: 'id', Games: 'id', Events: 'id', Scoring: 'code' };
var NUMERIC = ['inning', 'batter', 'points', 'away_score', 'home_score', 'sort_order'];
var BOOLEAN = ['active', 'voided', 'ends_turn'];
// Columns forced to plain text so Sheets doesn't turn them into dates/times/numbers.
var TEXT_COLS = ['id', 'date', 'time', 'game_id', 'team_id', 'away_team_id', 'home_team_id', 'started_at', 'finalized_at', 'created_at', 'code'];

// ---------------------------------------------------------------- stores

function MemoryStore(seed) {
  var data = {};
  Object.keys(TABS).forEach(function (t) {
    data[t] = ((seed && seed[t]) || []).map(function (r) { return Object.assign({}, r); });
  });
  this.readAll = function (tab) {
    return data[tab].map(function (r) { return Object.assign({}, r); });
  };
  this.append = function (tab, obj) {
    data[tab].push(Object.assign({}, obj));
  };
  this.update = function (tab, id, patch) {
    var key = KEYS[tab];
    var row = data[tab].find(function (r) { return r[key] === id; });
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  };
}

function SheetStore(ss) {
  function sheet(tab) {
    var s = ss.getSheetByName(tab);
    if (!s) throw new Error('Missing tab "' + tab + '" — run setup()');
    return s;
  }
  function headers(s) {
    return s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String);
  }
  this.readAll = function (tab) {
    var s = sheet(tab);
    var last = s.getLastRow();
    if (last < 2) return [];
    var hdr = headers(s);
    return s.getRange(2, 1, last - 1, hdr.length).getValues()
      .filter(function (row) { return row[0] !== '' && row[0] !== null; })
      .map(function (row) {
        var o = {};
        hdr.forEach(function (h, i) { o[h] = row[i]; });
        return normalizeRow(tab, o);
      });
  };
  this.append = function (tab, obj) {
    var s = sheet(tab);
    s.appendRow(headers(s).map(function (h) { return toCell(obj[h]); }));
  };
  this.update = function (tab, id, patch) {
    var s = sheet(tab);
    var hdr = headers(s);
    var last = s.getLastRow();
    if (last < 2) return false;
    var ids = s.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(id)) {
        Object.keys(patch).forEach(function (k) {
          var col = hdr.indexOf(k);
          if (col >= 0) s.getRange(i + 2, col + 1).setValue(toCell(patch[k]));
        });
        return true;
      }
    }
    return false;
  };
}

function toCell(v) {
  if (v === undefined || v === null) return '';
  return v;
}

function pad(n) { return (n < 10 ? '0' : '') + n; }

function normalizeRow(tab, obj) {
  var o = Object.assign({}, obj);
  Object.keys(o).forEach(function (k) {
    var v = o[k];
    if (NUMERIC.indexOf(k) >= 0) {
      o[k] = v === '' || v === null || v === undefined ? 0 : Number(v);
    } else if (BOOLEAN.indexOf(k) >= 0) {
      o[k] = v === true || String(v).toUpperCase() === 'TRUE';
    } else if (v instanceof Date) {
      if (k === 'date') {
        o[k] = v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
      } else if (k === 'time') {
        var hr = v.getHours();
        o[k] = ((hr % 12) || 12) + ':' + pad(v.getMinutes()) + ' ' + (hr < 12 ? 'AM' : 'PM');
      } else {
        o[k] = v.toISOString();
      }
    } else if (v === null || v === undefined) {
      o[k] = '';
    } else if (typeof v !== 'string') {
      o[k] = String(v);
    }
  });
  return o;
}

// ---------------------------------------------------------------- handlers

function ok(data) { return { ok: true, data: data === undefined ? null : data }; }
function fail(code, error) { return { ok: false, code: code, error: error }; }

function findGame(store, id) {
  return store.readAll('Games').find(function (g) { return g.id === id; });
}

function handleGet(store, params) {
  var action = params && params.action;
  if (action === 'bootstrap') {
    return ok({
      teams: store.readAll('Teams'),
      scoring: store.readAll('Scoring').sort(function (a, b) { return a.sort_order - b.sort_order; }),
      games: store.readAll('Games'),
    });
  }
  if (action === 'game') {
    var game = findGame(store, params.id);
    if (!game) return fail('NOT_FOUND', 'Game not found');
    var events = store.readAll('Events').filter(function (e) { return e.game_id === game.id && !e.voided; });
    return ok({ game: game, events: events });
  }
  return fail('INVALID', 'Unknown action');
}

function recomputeTotals(store, gameId) {
  var game = findGame(store, gameId);
  if (!game) return;
  var events = store.readAll('Events').filter(function (e) { return e.game_id === gameId; });
  if (events.length === 0) return;
  var away = 0;
  var home = 0;
  events.forEach(function (e) {
    if (e.voided) return;
    if (e.team_id === game.away_team_id) away += Number(e.points);
    else if (e.team_id === game.home_team_id) home += Number(e.points);
  });
  store.update('Games', gameId, { away_score: away, home_score: home });
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team';
}

function pick(obj, cols, except) {
  var out = {};
  cols.forEach(function (c) {
    if (c !== except && obj[c] !== undefined) out[c] = obj[c];
  });
  return out;
}

// A wrong-PIN budget per fixed 10-minute window. The window starts at the first failure and is
// never extended by later failures, so the worst case for the real scorer is a 10-minute wait.
// Apps Script can't see client IPs, so the budget is shared. PINs under 6 characters are refused,
// so 30 guesses per 10 minutes can't realistically find the PIN. doPost holds the script lock, so the
// check-and-increment is atomic.
var MAX_PIN_FAILURES = 30;
var MIN_PIN_LENGTH = 6;
var LOCKOUT_SECONDS = 600;

/** In-memory failure counter (tests). CacheThrottle is the Apps Script equivalent. */
function MemoryThrottle() {
  var failures = 0;
  this.failures = function () { return failures; };
  this.recordFailure = function () { failures++; };
}

/** Fixed-window failure counter backed by CacheService. */
function CacheThrottle(cache, now) {
  var KEY = 'pin_failures_v2';
  now = now || function () { return Date.now(); };
  function read() {
    var w;
    try { w = JSON.parse(cache.get(KEY) || 'null'); } catch (e) { return null; }
    if (!w || typeof w !== 'object' || !isFinite(w.start) || !isFinite(w.count)) return null;
    return w;
  }
  function current() {
    var w = read();
    if (!w || now() - w.start >= LOCKOUT_SECONDS * 1000) return { start: now(), count: 0 };
    return w;
  }
  this.failures = function () { return current().count; };
  this.recordFailure = function () {
    var w = current();
    w.count++;
    var remaining = Math.max(1, Math.ceil((w.start + LOCKOUT_SECONDS * 1000 - now()) / 1000));
    cache.put(KEY, JSON.stringify(w), remaining);
  };
}

function handlePost(store, body, pin, throttle) {
  body = body || {};
  if (!pin || String(pin).length < MIN_PIN_LENGTH) {
    return fail('BAD_PIN', 'Scoring is disabled: the SCORER_PIN script property must be at least 6 characters');
  }
  if (throttle && throttle.failures() >= MAX_PIN_FAILURES) {
    return fail('BAD_PIN', 'Too many wrong PINs — scoring is locked for up to 10 minutes');
  }
  if (!pin || String(body.pin) !== String(pin)) {
    if (throttle) throttle.recordFailure();
    return fail('BAD_PIN', 'Incorrect scorer PIN');
  }
  var now = new Date().toISOString();
  var game;

  switch (body.action) {
    case 'checkPin':
      return ok(true);

    case 'addEvent': {
      var e = body.event || {};
      if (!e.id || !e.game_id) return fail('INVALID', 'Event needs id and game_id');
      game = findGame(store, e.game_id);
      if (!game) return fail('NOT_FOUND', 'Game not found');
      var exists = store.readAll('Events').some(function (x) { return x.id === e.id; });
      if (exists) return ok({ id: e.id, duplicate: true });
      if (game.status === 'final') return fail('INVALID', 'Game is final — reopen it to keep scoring');
      store.append('Events', Object.assign(pick(e, TABS.Events), { voided: false, created_at: e.created_at || now }));
      if (game.status === 'scheduled') store.update('Games', game.id, { status: 'live', started_at: now });
      recomputeTotals(store, game.id);
      return ok({ id: e.id });
    }

    case 'undo': {
      var ev = store.readAll('Events').find(function (x) { return x.id === body.eventId; });
      if (!ev) return ok({ missing: true });
      store.update('Events', ev.id, { voided: true });
      recomputeTotals(store, ev.game_id);
      return ok({ id: ev.id });
    }

    case 'startGame':
      game = findGame(store, body.gameId);
      if (!game) return fail('NOT_FOUND', 'Game not found');
      if (game.status === 'final') return fail('INVALID', 'Game is already final');
      if (game.status === 'scheduled') store.update('Games', game.id, { status: 'live', started_at: now });
      return ok(findGame(store, game.id));

    case 'finalizeGame':
      game = findGame(store, body.gameId);
      if (!game) return fail('NOT_FOUND', 'Game not found');
      if (game.label && Number(game.away_score) === Number(game.home_score)) {
        return fail('INVALID', "Playoff games can't end tied — play an extra inning");
      }
      store.update('Games', game.id, { status: 'final', finalized_at: now });
      return ok(findGame(store, game.id));

    case 'reopenGame':
      game = findGame(store, body.gameId);
      if (!game) return fail('NOT_FOUND', 'Game not found');
      store.update('Games', game.id, { status: 'live', finalized_at: '' });
      return ok(findGame(store, game.id));

    case 'saveTeam': {
      var t = body.team || {};
      if (t.id && store.update('Teams', t.id, pick(t, TABS.Teams, 'id'))) return ok({ id: t.id });
      if (!t.name) return fail('INVALID', 'Team name is required');
      var id = slugify(t.name);
      var teams = store.readAll('Teams');
      var base = id;
      for (var n = 2; teams.some(function (x) { return x.id === id; }); n++) id = base + '-' + n;
      store.append('Teams', {
        id: id, name: t.name, short_name: t.short_name || String(t.name).toUpperCase().slice(0, 10),
        color: t.color || '#1f5fbf', active: true,
      });
      return ok({ id: id });
    }

    case 'deleteTeam':
      if (!store.update('Teams', body.teamId, { active: false })) return fail('NOT_FOUND', 'Team not found');
      return ok({ id: body.teamId });

    case 'saveGame': {
      var g = body.game || {};
      if (g.id) {
        game = findGame(store, g.id);
        if (!game) return fail('NOT_FOUND', 'Game not found');
        var patch = pick(g, TABS.Games, 'id');
        var hasEvents = store.readAll('Events').some(function (x) { return x.game_id === g.id; });
        if (hasEvents) { delete patch.away_score; delete patch.home_score; }
        if (patch.status === 'final' && !game.finalized_at) patch.finalized_at = now;
        store.update('Games', g.id, patch);
        return ok({ id: g.id });
      }
      if (!g.date || !g.away_team_id || !g.home_team_id) return fail('INVALID', 'Date, away team and home team are required');
      if (g.away_team_id === g.home_team_id) return fail('INVALID', 'A team cannot play itself');
      var games = store.readAll('Games');
      var k = games.filter(function (x) { return x.date === g.date; }).length + 1;
      while (games.some(function (x) { return x.id === g.date + '-' + k; })) k++;
      var newId = g.date + '-' + k;
      store.append('Games', {
        id: newId, date: g.date, time: g.time || '', away_team_id: g.away_team_id, home_team_id: g.home_team_id,
        label: g.label || '', status: 'scheduled', away_score: 0, home_score: 0, started_at: '', finalized_at: '',
      });
      return ok({ id: newId });
    }

    default:
      return fail('INVALID', 'Unknown action');
  }
}

// ---------------------------------------------------------------- seed data

function seedData() {
  var teams = [
    ['buckeyes', 'Clintonville Buckeyes', 'BUCKEYES', '#bb0000'],
    ['yorde', 'Team Yorde', 'YORDE', '#6b3fa0'],
    ['monkeys', 'Funky Monkeys', 'MONKEYS', '#f2a900'],
    ['sluggers', 'Columbus Sluggers', 'SLUGGERS', '#0b3d91'],
    ['red', 'Team Red', 'RED', '#d62828'],
    ['blue', 'Team Blue', 'BLUE', '#2a7de1'],
  ].map(function (t) { return { id: t[0], name: t[1], short_name: t[2], color: t[3], active: true }; });

  var scoring = [
    ['ZONE1', 'First Zone', 'offense', 2, true],
    ['ZONE2', 'Second Zone', 'offense', 4, true],
    ['ZONE3', 'Third Zone', 'offense', 6, true],
    ['TOPNET', 'Top Net', 'offense', 5, true],
    ['BACKNET', 'Back Net', 'offense', 10, true],
    ['FLYOUT', 'Flyout', 'offense', 0, true],
    ['FPS', 'First Pitch Strike', 'defense', 1, false],
    ['KSW', 'Strikeout Swinging', 'defense', 2, true],
    ['KLK', 'Strikeout Looking', 'defense', 4, true],
    ['BB', 'Walk', 'defense', -2, true],
    ['HBP', 'Hit By Pitch', 'defense', 2, false],
    ['CATCH', 'Catcher Target', 'defense', 10, false],
  ].map(function (s, i) {
    return { code: s[0], label: s[1], side: s[2], points: s[3], ends_turn: s[4], sort_order: i + 1, active: true };
  });

  var times = ['1:00 PM', '2:15 PM', '3:30 PM'];
  var schedule = [
    ['2026-11-22', [['monkeys', 'buckeyes'], ['sluggers', 'red'], ['blue', 'yorde']]],
    ['2026-11-29', [['buckeyes', 'red'], ['yorde', 'sluggers'], ['monkeys', 'blue']]],
    ['2026-12-06', [['yorde', 'monkeys'], ['red', 'blue'], ['buckeyes', 'sluggers']]],
    ['2026-12-13', [['red', 'yorde'], ['blue', 'buckeyes'], ['sluggers', 'monkeys']]],
  ];
  var day1 = [[56, 24], [61, 22], [29, 39]];
  var games = [];
  schedule.forEach(function (day) {
    day[1].forEach(function (m, i) {
      var isDay1 = day[0] === '2026-11-22';
      games.push({
        id: day[0] + '-' + (i + 1), date: day[0], time: times[i], away_team_id: m[0], home_team_id: m[1], label: '',
        status: isDay1 ? 'final' : 'scheduled',
        away_score: isDay1 ? day1[i][0] : 0, home_score: isDay1 ? day1[i][1] : 0,
        started_at: '', finalized_at: '',
      });
    });
  });
  ['5th Place Game', '3rd Place Game', 'Championship Game'].forEach(function (label, i) {
    games.push({
      id: '2026-12-20-' + (i + 1), date: '2026-12-20', time: times[i], away_team_id: '', home_team_id: '', label: label,
      status: 'scheduled', away_score: 0, home_score: 0, started_at: '', finalized_at: '',
    });
  });
  return { teams: teams, scoring: scoring, games: games };
}

// ---------------------------------------------------------------- Apps Script entry points

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    return jsonOut(handleGet(new SheetStore(SpreadsheetApp.getActiveSpreadsheet()), e.parameter || {}));
  } catch (err) {
    return jsonOut(fail('RETRY', String(err && err.message || err)));
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse((e.postData && e.postData.contents) || '{}');
    var pin = PropertiesService.getScriptProperties().getProperty('SCORER_PIN');
    var throttle = new CacheThrottle(CacheService.getScriptCache());
    return jsonOut(handlePost(new SheetStore(SpreadsheetApp.getActiveSpreadsheet()), body, pin, throttle));
  } catch (err) {
    return jsonOut(fail('RETRY', String(err && err.message || err)));
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}

/** Run once from the Apps Script editor. Creates tabs and seeds data into empty tabs only. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var seed = seedData();
  var seedRows = { Teams: seed.teams, Scoring: seed.scoring, Games: seed.games, Events: [] };
  Object.keys(TABS).forEach(function (tab) {
    var s = ss.getSheetByName(tab) || ss.insertSheet(tab);
    var cols = TABS[tab];
    s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    s.setFrozenRows(1);
    cols.forEach(function (c, i) {
      if (TEXT_COLS.indexOf(c) >= 0) s.getRange(1, i + 1, s.getMaxRows(), 1).setNumberFormat('@');
    });
    if (s.getLastRow() < 2 && seedRows[tab].length) {
      var rows = seedRows[tab].map(function (r) { return cols.map(function (c) { return toCell(r[c]); }); });
      s.getRange(2, 1, rows.length, cols.length).setValues(rows);
    }
  });
  var def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
}

if (typeof module !== 'undefined') {
  module.exports = {
    MemoryStore: MemoryStore, SheetStore: SheetStore, normalizeRow: normalizeRow, handleGet: handleGet,
    handlePost: handlePost, MemoryThrottle: MemoryThrottle, CacheThrottle: CacheThrottle, recomputeTotals: recomputeTotals, seedData: seedData, doGet: doGet, doPost: doPost,
  };
}
