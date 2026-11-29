import type { Game, GameEvent, ScoringAction, Half } from '../src/types';

export const SCORING: ScoringAction[] = [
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
].map(([code, label, side, points, ends_turn], i) => ({
  code, label, side, points, ends_turn, sort_order: i + 1, active: true,
}) as ScoringAction);

export function game(over: Partial<Game> = {}): Game {
  return {
    id: 'g1', date: '2026-12-06', time: '1:00 PM', away_team_id: 'away', home_team_id: 'home',
    label: '', status: 'live', away_score: 0, home_score: 0, started_at: '', finalized_at: '', ...over,
  };
}

let seq = 0;
/** Builds events in sequence, auto-assigning inning/half/batter/team so tests can stay terse. */
export function playEvents(codes: string[], g: Game = game(), start = { inning: 1, half: 'top' as Half, batter: 1 }): GameEvent[] {
  let { inning, half, batter } = start;
  return codes.map((code) => {
    const a = SCORING.find((s) => s.code === code)!;
    const batting = half === 'top' ? g.away_team_id : g.home_team_id;
    const fielding = half === 'top' ? g.home_team_id : g.away_team_id;
    seq++;
    const e: GameEvent = {
      id: 'e' + seq, game_id: g.id, inning, half, batter, code, points: a.points,
      team_id: a.side === 'offense' ? batting : fielding,
      created_at: new Date(Date.UTC(2026, 11, 6, 13, 0, seq)).toISOString(), voided: false,
    };
    if (a.ends_turn) {
      batter++;
      if (batter > 4) { batter = 1; if (half === 'top') half = 'bottom'; else { half = 'top'; inning++; } }
    }
    return e;
  });
}

/** 4 flyouts = one half-inning with zero points. */
export const HALF = ['FLYOUT', 'FLYOUT', 'FLYOUT', 'FLYOUT'];
