export type Half = 'top' | 'bottom';
export type Side = 'offense' | 'defense';
export type GameStatus = 'scheduled' | 'live' | 'final';

export interface Team {
  id: string;
  name: string;
  short_name: string;
  color: string;
  active: boolean;
}

export interface ScoringAction {
  code: string;
  label: string;
  side: Side;
  points: number;
  ends_turn: boolean;
  sort_order: number;
  active: boolean;
}

export interface Game {
  id: string;
  date: string;
  time: string;
  away_team_id: string;
  home_team_id: string;
  label: string;
  status: GameStatus;
  away_score: number;
  home_score: number;
  started_at: string;
  finalized_at: string;
}

export interface GameEvent {
  id: string;
  game_id: string;
  inning: number;
  half: Half;
  batter: number;
  code: string;
  points: number;
  team_id: string;
  created_at: string;
  voided: boolean;
}

export interface Bootstrap {
  teams: Team[];
  scoring: ScoringAction[];
  games: Game[];
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: 'BAD_PIN' | 'NOT_FOUND' | 'INVALID' | 'RETRY' };
