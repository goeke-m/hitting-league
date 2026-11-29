import type { Bootstrap, Game, GameEvent, Team } from '../types';
import { getBootstrap, getGame } from '../api/client';
import { lineScore } from '../domain/gameState';
import { computeStandings, finalRankings } from '../domain/standings';
import { h } from './dom';
import { formatDate, signed, teamIndex, timeSort, todayIso } from './format';

const POLL_MS = 15000;

export function pickDefaultDate(dates: string[], today = todayIso()): string | undefined {
  const past = dates.filter((d) => d <= today);
  return past.length ? past[past.length - 1] : dates[0];
}

export function scoreboard(game: Game, team: (id: string) => Team, events: GameEvent[] | null): HTMLElement {
  const away = team(game.away_team_id);
  const home = team(game.home_team_id);
  const ls = events && events.length ? lineScore(game, events) : null;
  const decided = game.status === 'final' && game.away_score !== game.home_score;
  const badge =
    game.status === 'live' ? h('span', { class: 'badge live' }, 'Live')
    : game.status === 'final' ? h('span', { class: 'badge' }, 'Final')
    : h('span', { class: 'badge' }, game.time || 'Scheduled');

  const row = (t: Team, runs: number[] | null, total: number, won: boolean) =>
    h('tr', { class: won ? 'winner' : decided ? 'loser' : '' },
      h('td', { class: 'team' }, h('span', { class: 'swatch', style: { background: t.color } }), t.short_name),
      runs ? runs.map((r, i) => h('td', { class: 'inn' + (isPlayed(i) ? '' : ' empty') }, isPlayed(i) ? r : '–')) : null,
      h('td', { class: 'total' }, game.status === 'scheduled' ? '–' : total),
    );
  const lastInning = events && events.length ? Math.max(...events.filter((e) => !e.voided).map((e) => e.inning), 0) : 0;
  const isPlayed = (i: number) => i < lastInning || game.status === 'final';

  return h('article', { class: 'board' },
    h('div', { class: 'board-head' },
      h('span', {}, game.label ? h('span', { class: 'label' }, game.label) : game.status === 'scheduled' ? '' : (game.time || '')),
      badge,
    ),
    h('table', { class: 'linescore' },
      ls ? h('thead', {}, h('tr', {}, h('th', {}), Array.from({ length: ls.innings }, (_, i) => h('th', {}, i + 1)), h('th', {}, 'T'))) : null,
      h('tbody', {},
        row(away, ls?.away ?? null, game.away_score, decided && game.away_score > game.home_score),
        row(home, ls?.home ?? null, game.home_score, decided && game.home_score > game.away_score),
      ),
    ),
  );
}

export function standingsTable(teams: Team[], games: Game[]): HTMLElement {
  const team = teamIndex(teams);
  const rows = computeStandings(teams, games);
  return h('div', { class: 'scroll-x' },
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['#', 'Team', 'W', 'L', 'T', 'PF', 'PA', 'Diff'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map((r, i) =>
        h('tr', {},
          h('td', { class: 'rank' }, i + 1),
          h('td', {}, team(r.teamId).name),
          h('td', {}, r.w), h('td', {}, r.l), h('td', {}, r.t),
          h('td', {}, r.pf), h('td', {}, r.pa),
          h('td', { class: r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : '' }, signed(r.diff)),
        ))),
    ),
  );
}

function rankingsList(teams: Team[], games: Game[]): HTMLElement | null {
  const ranks = finalRankings(games);
  if (!ranks.length) return null;
  const team = teamIndex(teams);
  return h('section', {},
    h('h2', {}, 'Final rankings'),
    h('ol', { class: 'rankings' }, ranks.map((r) =>
      h('li', {}, h('span', { class: 'place' }, r.place), team(r.teamId).name))),
  );
}

export function renderScores(el: HTMLElement, params: { date?: string }): () => void {
  let timer: number | undefined;
  let disposed = false;
  let rendered = false;
  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(load, POLL_MS); };
  el.append(h('p', { class: 'loading' }, 'Loading scores…'));

  async function load() {
    let data: Bootstrap;
    try {
      data = await getBootstrap();
    } catch (err) {
      if (disposed) return;
      if (rendered) {
        // Keep the last scores on screen and try again on the next poll.
        if (!el.querySelector('.reconnecting')) el.prepend(h('p', { class: 'reconnecting muted' }, 'Reconnecting…'));
      } else {
        el.replaceChildren(h('p', { class: 'empty error' }, `Couldn't load scores: ${(err as Error).message}`));
      }
      schedule();
      return;
    }
    const dates = [...new Set(data.games.map((g) => g.date))].sort();
    const date = params.date && dates.includes(params.date) ? params.date : pickDefaultDate(dates);
    const team = teamIndex(data.teams);
    const dayGames = data.games.filter((g) => g.date === date).sort((a, b) => timeSort(a.time, b.time));
    const withEvents = await Promise.all(dayGames.map(async (g) => {
      if (g.status === 'scheduled') return null;
      try { return (await getGame(g.id)).events; } catch { return null; }
    }));
    if (disposed) return;

    el.replaceChildren(...[
      h('nav', { class: 'dates', 'aria-label': 'Game dates' }, dates.map((d) =>
        h('a', { href: `#/scores/${d}`, 'aria-current': d === date ? 'page' : false }, formatDate(d)))),
      date ? h('h1', {}, formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })) : h('h1', {}, 'Scores'),
      dayGames.length
        ? h('div', {}, dayGames.map((g, i) => scoreboard(g, team, withEvents[i])))
        : h('p', { class: 'empty' }, 'No games scheduled yet.'),
      rankingsList(data.teams, data.games),
      h('section', {}, h('h2', {}, 'Standings'), standingsTable(data.teams, data.games),
        h('p', { class: 'muted' }, 'Weeks 1–4 seed the playoffs. Ties count as half a win.')),
    ].filter((n): n is HTMLElement => n !== null));

    rendered = true;
    clearTimeout(timer);
    if (dayGames.some((g) => g.status === 'live')) schedule();
  }

  void load();
  return () => { disposed = true; clearTimeout(timer); };
}
