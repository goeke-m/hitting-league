import type { Game, GameEvent, Half, ScoringAction } from '../types';

export const REGULATION_INNINGS = 6;
export const BATTERS_PER_HALF = 4;

export interface GameState {
  inning: number;
  half: Half;
  batter: number;
  battingTeamId: string;
  fieldingTeamId: string;
  awayScore: number;
  homeScore: number;
  completedInnings: number;
  awaitingDecision: boolean;
}

function liveSorted(events: GameEvent[]): GameEvent[] {
  return events.filter((e) => !e.voided).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function deriveState(game: Game, events: GameEvent[], scoring: ScoringAction[]): GameState {
  const ends = new Map(scoring.map((s) => [s.code, s.ends_turn]));
  let inning = 1;
  let half: Half = 'top';
  let batter = 1;
  let awayScore = 0;
  let homeScore = 0;
  let eventsInCurrentHalf = 0;

  for (const e of liveSorted(events)) {
    if (e.team_id === game.away_team_id) awayScore += e.points;
    else if (e.team_id === game.home_team_id) homeScore += e.points;
    eventsInCurrentHalf++;
    if (ends.get(e.code)) {
      batter++;
      if (batter > BATTERS_PER_HALF) {
        batter = 1;
        eventsInCurrentHalf = 0;
        if (half === 'top') half = 'bottom';
        else { half = 'top'; inning++; }
      }
    }
  }

  const completedInnings = inning - 1;
  const battingTeamId = half === 'top' ? game.away_team_id : game.home_team_id;
  const fieldingTeamId = half === 'top' ? game.home_team_id : game.away_team_id;
  return {
    inning, half, batter, battingTeamId, fieldingTeamId, awayScore, homeScore, completedInnings,
    awaitingDecision: completedInnings >= REGULATION_INNINGS && half === 'top' && eventsInCurrentHalf === 0,
  };
}

export function teamForAction(state: GameState, action: ScoringAction): string {
  return action.side === 'offense' ? state.battingTeamId : state.fieldingTeamId;
}

export function lineScore(game: Game, events: GameEvent[]): { innings: number; away: number[]; home: number[] } {
  const live = liveSorted(events);
  const innings = Math.max(REGULATION_INNINGS, ...live.map((e) => e.inning));
  const away = Array<number>(innings).fill(0);
  const home = Array<number>(innings).fill(0);
  for (const e of live) {
    if (e.team_id === game.away_team_id) away[e.inning - 1] += e.points;
    else if (e.team_id === game.home_team_id) home[e.inning - 1] += e.points;
  }
  return { innings, away, home };
}

export function canFinalize(game: Game, state: GameState): boolean {
  return !(game.label && state.awayScore === state.homeScore);
}
