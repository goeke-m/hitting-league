import { describe, it, expect } from 'vitest';
import { computeStandings, finalRankings, playoffMatchups } from '../src/domain/standings';
import type { Team } from '../src/types';
import { game } from './fixtures';

const team = (id: string, name = id): Team => ({ id, name, short_name: id.toUpperCase(), color: '#000', active: true });
const TEAMS = ['buckeyes', 'yorde', 'monkeys', 'sluggers', 'red', 'blue'].map((id) => team(id));
const fin = (id: string, away: string, as: number, home: string, hs: number, label = '') =>
  game({ id, away_team_id: away, home_team_id: home, away_score: as, home_score: hs, status: 'final', label });

const DAY1 = [
  fin('a', 'monkeys', 56, 'buckeyes', 24),
  fin('b', 'sluggers', 61, 'red', 22),
  fin('c', 'blue', 29, 'yorde', 39),
];

describe('computeStandings', () => {
  it('day-1 seed results', () => {
    const s = computeStandings(TEAMS, DAY1);
    expect(s.map((r) => r.teamId)).toEqual(['sluggers', 'monkeys', 'yorde', 'blue', 'buckeyes', 'red']);
    expect(s[0]).toEqual({ teamId: 'sluggers', w: 1, l: 0, t: 0, pf: 61, pa: 22, diff: 39, pct: 1 });
    expect(s[5]).toMatchObject({ teamId: 'red', diff: -39, pct: 0 });
  });

  it('tie counts half win', () => {
    const s = computeStandings([team('a'), team('b'), team('c'), team('d')], [
      fin('1', 'a', 10, 'b', 10), fin('2', 'c', 1, 'd', 0),
    ]);
    expect(s.map((r) => r.teamId)).toEqual(['c', 'a', 'b', 'd']);
    expect(s[1]).toMatchObject({ t: 1, pct: 0.5 });
  });

  it('labeled and non-final games excluded', () => {
    const s = computeStandings(TEAMS, [
      fin('x', 'red', 50, 'blue', 0, 'Championship Game'),
      { ...fin('y', 'red', 50, 'blue', 0), status: 'live' },
    ]);
    expect(s.every((r) => r.w + r.l + r.t === 0)).toBe(true);
  });

  it('tiebreak order pct → diff → pf → name', () => {
    const s = computeStandings([team('zed', 'Zed'), team('amy', 'Amy'), team('bob', 'Bob'), team('cat', 'Cat')], [
      fin('1', 'zed', 20, 'amy', 10), // zed +10 pf 20
      fin('2', 'bob', 30, 'cat', 20), // bob +10 pf 30
    ]);
    expect(s.map((r) => r.teamId)).toEqual(['bob', 'zed', 'cat', 'amy']);
    const n = computeStandings([team('zed', 'Zed'), team('amy', 'Amy')], []);
    expect(n.map((r) => r.teamId)).toEqual(['amy', 'zed']);
  });

  it('inactive teams are left out', () => {
    expect(computeStandings([team('a'), { ...team('b'), active: false }], []).map((r) => r.teamId)).toEqual(['a']);
  });
});

describe('finalRankings', () => {
  it('maps placement game results to places 1-6', () => {
    const r = finalRankings([
      fin('c', 'sluggers', 40, 'monkeys', 30, 'Championship Game'),
      fin('t', 'yorde', 10, 'blue', 20, '3rd Place Game'),
      fin('f', 'buckeyes', 5, 'red', 4, '5th Place Game'),
    ]);
    expect(r).toEqual([
      { place: 1, teamId: 'sluggers' }, { place: 2, teamId: 'monkeys' },
      { place: 3, teamId: 'blue' }, { place: 4, teamId: 'yorde' },
      { place: 5, teamId: 'buckeyes' }, { place: 6, teamId: 'red' },
    ]);
  });

  it('only finished games produce rows', () => {
    expect(finalRankings([{ ...fin('c', 'a', 1, 'b', 0, 'Championship Game'), status: 'live' }])).toEqual([]);
    expect(finalRankings([fin('t', 'a', 1, 'b', 0, '3rd Place Game')]).map((r) => r.place)).toEqual([3, 4]);
  });
});

describe('playoffMatchups', () => {
  it('higher seed is home: 2@1, 4@3, 6@5, keeping id/date/time', () => {
    const standings = computeStandings(TEAMS, DAY1); // sluggers, monkeys, yorde, blue, buckeyes, red
    const placeholders = [
      game({ id: 'p5', date: '2026-12-20', time: '1:00 PM', label: '5th Place Game', status: 'scheduled' }),
      game({ id: 'p3', date: '2026-12-20', time: '2:15 PM', label: '3rd Place Game', status: 'scheduled' }),
      game({ id: 'pc', date: '2026-12-20', time: '3:30 PM', label: 'Championship Game', status: 'scheduled' }),
    ];
    const m = playoffMatchups(standings, [...DAY1, ...placeholders]);
    expect(m.map((g) => [g.id, g.time, g.away_team_id, g.home_team_id])).toEqual([
      ['p5', '1:00 PM', 'red', 'buckeyes'],
      ['p3', '2:15 PM', 'blue', 'yorde'],
      ['pc', '3:30 PM', 'monkeys', 'sluggers'],
    ]);
  });
});
