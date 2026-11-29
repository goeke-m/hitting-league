import type { Game, Team } from '../types';

export interface StandingRow { teamId: string; w: number; l: number; t: number; pf: number; pa: number; diff: number; pct: number }

export const PLAYOFF_LABELS = { fifth: '5th Place Game', third: '3rd Place Game', championship: 'Championship Game' } as const;

/** [label, seed of away team, seed of home team, place for winner] — higher seed is home. */
const PLAYOFFS: [string, number, number, number][] = [
  [PLAYOFF_LABELS.fifth, 6, 5, 5],
  [PLAYOFF_LABELS.third, 4, 3, 3],
  [PLAYOFF_LABELS.championship, 2, 1, 1],
];

export function computeStandings(teams: Team[], games: Game[]): StandingRow[] {
  const active = teams.filter((t) => t.active);
  const rows = new Map(active.map((t) => [t.id, { teamId: t.id, w: 0, l: 0, t: 0, pf: 0, pa: 0, diff: 0, pct: 0 }]));
  for (const g of games) {
    if (g.status !== 'final' || g.label) continue;
    const away = rows.get(g.away_team_id);
    const home = rows.get(g.home_team_id);
    const record = (r: StandingRow | undefined, pf: number, pa: number) => {
      if (!r) return;
      r.pf += pf; r.pa += pa;
      if (pf > pa) r.w++; else if (pf < pa) r.l++; else r.t++;
    };
    record(away, g.away_score, g.home_score);
    record(home, g.home_score, g.away_score);
  }
  const names = new Map(active.map((t) => [t.id, t.name]));
  return [...rows.values()]
    .map((r) => {
      const gp = r.w + r.l + r.t;
      return { ...r, diff: r.pf - r.pa, pct: gp ? (r.w + r.t / 2) / gp : 0 };
    })
    .sort((a, b) => b.pct - a.pct || b.diff - a.diff || b.pf - a.pf || names.get(a.teamId)!.localeCompare(names.get(b.teamId)!));
}

export function finalRankings(games: Game[]): { place: number; teamId: string }[] {
  const out: { place: number; teamId: string }[] = [];
  for (const [label, , , place] of [...PLAYOFFS].reverse()) {
    const g = games.find((x) => x.label === label && x.status === 'final');
    if (!g || g.away_score === g.home_score) continue;
    const awayWon = g.away_score > g.home_score;
    out.push({ place, teamId: awayWon ? g.away_team_id : g.home_team_id });
    out.push({ place: place + 1, teamId: awayWon ? g.home_team_id : g.away_team_id });
  }
  return out;
}

export function playoffMatchups(standings: StandingRow[], games: Game[]): Game[] {
  const out: Game[] = [];
  for (const [label, awaySeed, homeSeed] of PLAYOFFS) {
    const g = games.find((x) => x.label === label);
    const away = standings[awaySeed - 1];
    const home = standings[homeSeed - 1];
    if (!g || !away || !home) continue;
    out.push({ ...g, away_team_id: away.teamId, home_team_id: home.teamId });
  }
  return out;
}
