import { describe, it, expect, beforeEach } from 'vitest';
import { loadBackend } from './loadBackend';
import { SCORING } from './fixtures';

const B = loadBackend();
const PIN = '482913';

function seededStore() {
  const seed = B.seedData();
  return new B.MemoryStore({ Teams: seed.teams, Scoring: seed.scoring, Games: seed.games, Events: [] });
}

function ev(id: string, over: Record<string, unknown> = {}) {
  return { id, game_id: '2026-12-06-1', inning: 1, half: 'top', batter: 1, code: 'ZONE1', points: 2, team_id: 'yorde', created_at: '2026-12-06T18:00:0' + id.length + 'Z', voided: false, ...over };
}

function post(store: any, action: string, fields: object = {}, pin = PIN) {
  return B.handlePost(store, { action, pin, ...fields }, PIN);
}

function gameRow(store: any, id: string) {
  return store.readAll('Games').find((g: any) => g.id === id);
}

let store: any;
beforeEach(() => { store = seededStore(); });

describe('seed data', () => {
  it('has 6 teams, 12 scoring actions, 15 games and 3 finals with Day-1 totals', () => {
    const seed = B.seedData();
    expect(seed.teams.map((t: any) => t.id)).toEqual(['buckeyes', 'yorde', 'monkeys', 'sluggers', 'red', 'blue']);
    expect(seed.scoring).toHaveLength(12);
    expect(seed.scoring.map((s: any) => [s.code, s.points, s.ends_turn])).toEqual(SCORING.map((s) => [s.code, s.points, s.ends_turn]));
    expect(seed.games).toHaveLength(15);
    const finals = seed.games.filter((g: any) => g.status === 'final');
    expect(finals.map((g: any) => [g.away_team_id, g.away_score, g.home_team_id, g.home_score])).toEqual([
      ['monkeys', 56, 'buckeyes', 24],
      ['sluggers', 61, 'red', 22],
      ['blue', 29, 'yorde', 39],
    ]);
    const labeled = seed.games.filter((g: any) => g.label);
    expect(labeled.map((g: any) => [g.date, g.label, g.away_team_id])).toEqual([
      ['2026-12-20', '5th Place Game', ''],
      ['2026-12-20', '3rd Place Game', ''],
      ['2026-12-20', 'Championship Game', ''],
    ]);
    expect(seed.games.find((g: any) => g.id === '2026-12-06-1')).toMatchObject({ away_team_id: 'yorde', home_team_id: 'monkeys', time: '1:00 PM', status: 'scheduled' });
  });
});

describe('handleGet', () => {
  it('bootstrap returns teams, scoring, games', () => {
    const r = B.handleGet(store, { action: 'bootstrap' });
    expect(r.ok).toBe(true);
    expect(r.data.teams).toHaveLength(6);
    expect(r.data.scoring).toHaveLength(12);
    expect(r.data.games).toHaveLength(15);
  });

  it('game returns game and its non-voided events', () => {
    post(store, 'addEvent', { event: ev('a') });
    post(store, 'addEvent', { event: ev('bb') });
    post(store, 'undo', { eventId: 'a' });
    const r = B.handleGet(store, { action: 'game', id: '2026-12-06-1' });
    expect(r.data.game.id).toBe('2026-12-06-1');
    expect(r.data.events.map((e: any) => e.id)).toEqual(['bb']);
  });

  it('unknown game is NOT_FOUND', () => {
    expect(B.handleGet(store, { action: 'game', id: 'nope' })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('handlePost', () => {
  it('addEvent without correct pin returns BAD_PIN and writes nothing', () => {
    const r = post(store, 'addEvent', { event: ev('a') }, 'wrong');
    expect(r).toMatchObject({ ok: false, code: 'BAD_PIN' });
    expect(store.readAll('Events')).toHaveLength(0);
  });

  it('checkPin succeeds with correct pin', () => {
    expect(post(store, 'checkPin').ok).toBe(true);
  });

  it('addEvent is idempotent on event id', () => {
    post(store, 'addEvent', { event: ev('a') });
    const r = post(store, 'addEvent', { event: ev('a') });
    expect(r.ok).toBe(true);
    expect(store.readAll('Events')).toHaveLength(1);
    expect(gameRow(store, '2026-12-06-1').away_score).toBe(2);
  });

  it('addEvent recomputes totals from non-voided events', () => {
    post(store, 'addEvent', { event: ev('a') });
    post(store, 'addEvent', { event: ev('bb', { code: 'KLK', points: 4, team_id: 'monkeys' }) });
    expect(gameRow(store, '2026-12-06-1')).toMatchObject({ away_score: 2, home_score: 4 });
  });

  it('undo voids and recomputes', () => {
    post(store, 'addEvent', { event: ev('a') });
    post(store, 'undo', { eventId: 'a' });
    expect(store.readAll('Events')[0].voided).toBe(true);
    expect(gameRow(store, '2026-12-06-1').away_score).toBe(0);
  });

  it('game with zero events keeps hand-entered totals after saveGame and bootstrap', () => {
    post(store, 'saveGame', { game: { id: '2026-11-29-1', away_score: 30, home_score: 25, status: 'final' } });
    B.handleGet(store, { action: 'bootstrap' });
    expect(gameRow(store, '2026-11-29-1')).toMatchObject({ away_score: 30, home_score: 25, status: 'final' });
  });

  it('saveGame cannot overwrite totals of a game that has events', () => {
    post(store, 'addEvent', { event: ev('a') });
    post(store, 'saveGame', { game: { id: '2026-12-06-1', away_score: 99 } });
    expect(gameRow(store, '2026-12-06-1').away_score).toBe(2);
  });

  it('saveGame creates an ad-hoc game with a date-based id', () => {
    const r = post(store, 'saveGame', { game: { date: '2026-12-06', time: '4:45 PM', away_team_id: 'red', home_team_id: 'blue' } });
    expect(r.data.id).toBe('2026-12-06-4');
    expect(gameRow(store, '2026-12-06-4')).toMatchObject({ status: 'scheduled', away_score: 0, label: '' });
  });

  it('startGame sets live; finalizeGame sets final; reopenGame sets live', () => {
    post(store, 'startGame', { gameId: '2026-12-06-1' });
    expect(gameRow(store, '2026-12-06-1').status).toBe('live');
    expect(gameRow(store, '2026-12-06-1').started_at).not.toBe('');
    post(store, 'addEvent', { event: ev('a') });
    post(store, 'finalizeGame', { gameId: '2026-12-06-1' });
    expect(gameRow(store, '2026-12-06-1').status).toBe('final');
    post(store, 'reopenGame', { gameId: '2026-12-06-1' });
    expect(gameRow(store, '2026-12-06-1').status).toBe('live');
  });

  it('addEvent to a final game is INVALID', () => {
    post(store, 'finalizeGame', { gameId: '2026-12-06-1' });
    expect(post(store, 'addEvent', { event: ev('a') })).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('finalizeGame rejects tied Championship Game with INVALID', () => {
    const champ = store.readAll('Games').find((g: any) => g.label === 'Championship Game');
    post(store, 'saveGame', { game: { id: champ.id, away_team_id: 'red', home_team_id: 'blue' } });
    expect(post(store, 'finalizeGame', { gameId: champ.id })).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('finalizeGame accepts tied unlabeled game', () => {
    expect(post(store, 'finalizeGame', { gameId: '2026-12-06-1' }).ok).toBe(true);
  });

  it('saveTeam creates with slug id and updates existing; deleteTeam deactivates', () => {
    const r = post(store, 'saveTeam', { team: { name: 'Team Green', short_name: 'GREEN', color: '#0a0' } });
    expect(r.data.id).toBe('team-green');
    post(store, 'saveTeam', { team: { id: 'team-green', name: 'Team Lime' } });
    post(store, 'deleteTeam', { teamId: 'team-green' });
    expect(store.readAll('Teams').find((t: any) => t.id === 'team-green')).toMatchObject({ name: 'Team Lime', short_name: 'GREEN', active: false });
  });

  it('unknown action is INVALID', () => {
    expect(post(store, 'nope')).toMatchObject({ ok: false, code: 'INVALID' });
  });
});

describe('normalizeRow', () => {
  it('converts Date to YYYY-MM-DD and TRUE to true', () => {
    const r = B.normalizeRow('Games', { date: new Date(2026, 10, 22), away_score: '56', home_score: '', status: 'final' });
    expect(r.date).toBe('2026-11-22');
    expect(r.away_score).toBe(56);
    expect(r.home_score).toBe(0);
    const t = B.normalizeRow('Teams', { active: 'TRUE' });
    expect(t.active).toBe(true);
    expect(B.normalizeRow('Events', { voided: 'FALSE' }).voided).toBe(false);
  });

  it('converts a Date in the time column to h:mm AM/PM', () => {
    const r = B.normalizeRow('Games', { time: new Date(1899, 11, 30, 13, 0) });
    expect(r.time).toBe('1:00 PM');
  });
});

describe('pin throttling', () => {
  it('locks out all writes after 30 bad pins, even with the right pin', () => {
    const throttle = new B.MemoryThrottle();
    for (let i = 0; i < 30; i++) B.handlePost(store, { action: 'checkPin', pin: 'x' + i }, PIN, throttle);
    const r = B.handlePost(store, { action: 'checkPin', pin: PIN }, PIN, throttle);
    expect(r).toMatchObject({ ok: false, code: 'BAD_PIN' });
    expect(r.error).toMatch(/too many/i);
  });

  it('a few bad pins do not block the correct pin', () => {
    const throttle = new B.MemoryThrottle();
    for (let i = 0; i < 3; i++) B.handlePost(store, { action: 'checkPin', pin: 'x' }, PIN, throttle);
    expect(B.handlePost(store, { action: 'checkPin', pin: PIN }, PIN, throttle).ok).toBe(true);
  });
});

describe('CacheThrottle', () => {
  function fakeCache(clock: { now: number }) {
    const m = new Map<string, { v: string; exp: number }>();
    return {
      get: (k: string) => { const e = m.get(k); return e && e.exp > clock.now ? e.v : null; },
      put: (k: string, v: string, ttl: number) => void m.set(k, { v, exp: clock.now + ttl * 1000 }),
    };
  }

  it('uses a fixed window that later failures do not extend', () => {
    const clock = { now: 0 };
    const t = new B.CacheThrottle(fakeCache(clock), () => clock.now);
    t.recordFailure();
    clock.now = 599_000;
    t.recordFailure();
    expect(t.failures()).toBe(2);
    clock.now = 601_000;
    expect(t.failures()).toBe(0);
  });

  it('locks after 30 failures in the window', () => {
    const clock = { now: 0 };
    const t = new B.CacheThrottle(fakeCache(clock), () => clock.now);
    for (let i = 0; i < 29; i++) B.handlePost(store, { action: 'checkPin', pin: 'x' }, PIN, t);
    expect(B.handlePost(store, { action: 'checkPin', pin: PIN }, PIN, t).ok).toBe(true);
    B.handlePost(store, { action: 'checkPin', pin: 'x' }, PIN, t);
    expect(B.handlePost(store, { action: 'checkPin', pin: PIN }, PIN, t).ok).toBe(false);
  });
});

describe('pin strength', () => {
  it('refuses all writes when the configured PIN is shorter than 6 characters', () => {
    const r = B.handlePost(store, { action: 'checkPin', pin: '1234' }, '1234');
    expect(r).toMatchObject({ ok: false, code: 'BAD_PIN' });
    expect(r.error).toMatch(/at least 6/);
  });

  it('treats a malformed cached throttle value as a fresh window', () => {
    const cache = { get: () => '7', put: () => {} };
    expect(new B.CacheThrottle(cache, () => 0).failures()).toBe(0);
  });
});

describe('doPost errors', () => {
  it('returns RETRY (not INVALID) when the lock or sheet throws, so clients retry', () => {
    let out = '';
    const G = loadBackend({
      LockService: { getScriptLock: () => ({ waitLock: () => { throw new Error('Lock timeout'); }, releaseLock: () => {} }) },
      ContentService: { createTextOutput: (s: string) => { out = s; return { setMimeType: () => ({}) }; }, MimeType: { JSON: 'json' } },
    });
    G.doPost({ postData: { contents: '{}' } });
    expect(JSON.parse(out)).toMatchObject({ ok: false, code: 'RETRY' });
  });
});
