import type { Bootstrap, Game, Team } from '../types';
import { getBootstrap, postSafe as post } from '../api/client';
import { clearPin, ensurePin } from '../api/pin';
import { computeStandings, playoffMatchups } from '../domain/standings';
import { navigate } from '../router';
import { confirmDialog, h, toast } from './dom';
import { formatDate, teamIndex, timeSort, todayIso } from './format';

/** The date the scorer most likely wants: today, else the next date with unfinished games, else the latest. */
export function scorerDate(games: Game[], today = todayIso()): string | undefined {
  const dates = [...new Set(games.map((g) => g.date))].sort();
  if (dates.includes(today)) return today;
  const upcoming = dates.find((d) => d > today && games.some((g) => g.date === d && g.status !== 'final'));
  return upcoming ?? dates[dates.length - 1];
}

function gameRow(g: Game, team: (id: string) => Team, onEnterScore: (g: Game) => void): HTMLElement {
  const tbd = !g.away_team_id || !g.home_team_id;
  const action =
    tbd ? h('span', { class: 'muted' }, 'Teams TBD')
    : g.status === 'live' ? h('a', { class: 'btn primary', href: `#/game/${g.id}` }, 'Resume')
    : g.status === 'final' ? h('a', { class: 'btn', href: `#/game/${g.id}` }, 'View')
    : h('a', { class: 'btn primary', href: `#/game/${g.id}` }, 'Start');
  return h('li', { class: 'game-row' },
    h('div', { class: 'game-row-main' },
      h('div', { class: 'game-row-meta' }, [g.label, g.time].filter(Boolean).join(', ') || formatDate(g.date)),
      h('div', { class: 'game-row-teams' },
        `${team(g.away_team_id).name} at ${team(g.home_team_id).name}`,
        g.status !== 'scheduled' ? h('span', { class: 'game-row-score' }, ` ${g.away_score}–${g.home_score}`) : null,
        g.status === 'live' ? h('span', { class: 'badge live' }, 'LIVE') : null,
      ),
    ),
    h('div', { class: 'row' },
      !tbd && g.status === 'scheduled' ? h('button', { class: 'btn ghost', onclick: () => onEnterScore(g) }, 'Enter final score') : null,
      action,
    ),
  );
}

function enterScoreDialog(g: Game, team: (id: string) => Team): Promise<{ away: number; home: number } | null> {
  return new Promise((resolve) => {
    const awayIn = h('input', { type: 'text', inputmode: 'numeric', required: true }) as HTMLInputElement;
    const homeIn = h('input', { type: 'text', inputmode: 'numeric', required: true }) as HTMLInputElement;
    const close = (v: { away: number; home: number } | null) => { overlay.remove(); resolve(v); };
    const overlay = h('div', { class: 'overlay' },
      h('form', {
        class: 'dialog',
        onsubmit: (e: Event) => {
          e.preventDefault();
          const away = Number(awayIn.value);
          const home = Number(homeIn.value);
          if (!Number.isFinite(away) || !Number.isFinite(home) || awayIn.value === '' || homeIn.value === '') {
            toast('Enter a number for both teams.');
            return;
          }
          close({ away, home });
        },
      },
        h('h2', {}, 'Enter final score'),
        h('p', { class: 'muted' }, 'For a game scored on paper. It will be marked final.'),
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, team(g.away_team_id).name, awayIn),
          h('label', { class: 'field' }, team(g.home_team_id).name, homeIn),
        ),
        h('div', { class: 'row end' },
          h('button', { class: 'btn ghost', type: 'button', onclick: () => close(null) }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'submit' }, 'Save final score'),
        ),
      ),
    );
    document.body.append(overlay);
    awayIn.focus();
  });
}

function adHocForm(teams: Team[], onCreated: (id: string) => void): HTMLElement {
  const active = teams.filter((t) => t.active);
  const opts = () => active.map((t) => h('option', { value: t.id }, t.name));
  const date = h('input', { type: 'date', value: todayIso(), required: true }) as HTMLInputElement;
  const time = h('input', { type: 'text', placeholder: 'e.g. 4:45 PM' }) as HTMLInputElement;
  const away = h('select', { required: true }, opts()) as HTMLSelectElement;
  const home = h('select', { required: true }, opts()) as HTMLSelectElement;
  if (active[1]) home.value = active[1].id;
  return h('details', { class: 'panel' },
    h('summary', {}, 'Add a game that isn’t on the schedule'),
    h('form', {
      class: 'stack',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (away.value === home.value) { toast('Pick two different teams.'); return; }
        const r = await post<{ id: string }>('saveGame', { game: { date: date.value, time: time.value.trim(), away_team_id: away.value, home_team_id: home.value } });
        if (!r.ok) { toast(r.error); return; }
        toast('Game added.');
        onCreated(r.data.id);
      },
    },
      h('div', { class: 'grid2' },
        h('label', { class: 'field' }, 'Date', date),
        h('label', { class: 'field' }, 'Time', time),
        h('label', { class: 'field' }, 'Away team', away),
        h('label', { class: 'field' }, 'Home team', home),
      ),
      h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Add game')),
    ),
  );
}

function playoffPanel(data: Bootstrap, reload: () => void): HTMLElement | null {
  const placeholders = data.games.filter((g) => g.label && g.status === 'scheduled');
  if (!placeholders.length) return null;
  const team = teamIndex(data.teams);
  const proposed = playoffMatchups(computeStandings(data.teams, data.games), data.games).filter((g) => g.status === 'scheduled');
  const seedingDone = data.games.filter((g) => !g.label).every((g) => g.status === 'final');
  return h('details', { class: 'panel', open: seedingDone },
    h('summary', {}, seedingDone ? 'Set playoff matchups' : 'Set playoff matchups (seeding games still in progress)'),
    h('p', { class: 'muted' }, 'Fill the week-5 games from the current standings. The higher seed is the home team.'),
    h('ul', { class: 'plain' }, proposed.map((g) => h('li', {}, h('strong', {}, g.label), `: ${team(g.away_team_id).name} at ${team(g.home_team_id).name}`))),
    h('div', { class: 'row end' },
      h('button', {
        class: 'btn primary',
        onclick: async () => {
          if (!(await confirmDialog('Set the playoff games to these matchups?', 'Set matchups'))) return;
          for (const g of proposed) {
            const r = await post('saveGame', { game: { id: g.id, away_team_id: g.away_team_id, home_team_id: g.home_team_id } });
            if (!r.ok) { toast(r.error); return; }
          }
          toast('Playoff matchups set.');
          reload();
        },
      }, 'Set matchups'),
    ),
  );
}

export function renderGameList(el: HTMLElement): void {
  const locked = () => el.replaceChildren(
    h('h1', {}, 'Score a game'),
    h('p', { class: 'empty' }, 'Scoring is for the league scorekeeper.'),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      h('button', { class: 'btn primary', onclick: () => unlockAndLoad() }, 'Enter scorer PIN')),
  );

  async function load() {
    el.replaceChildren(h('p', { class: 'loading' }, 'Loading games…'));
    let data: Bootstrap;
    try { data = await getBootstrap(); } catch (err) {
      el.replaceChildren(h('p', { class: 'empty error' }, `Couldn't load games: ${(err as Error).message}`));
      return;
    }
    const team = teamIndex(data.teams);
    const date = scorerDate(data.games);
    const sorted = [...data.games].sort((a, b) => a.date.localeCompare(b.date) || timeSort(a.time, b.time));
    const onEnterScore = async (g: Game) => {
      const v = await enterScoreDialog(g, team);
      if (!v) return;
      const r = await post('saveGame', { game: { id: g.id, away_score: v.away, home_score: v.home, status: 'final' } });
      if (!r.ok) { toast(r.error); return; }
      toast('Final score saved.');
      void load();
    };
    const dates = [...new Set(sorted.map((g) => g.date))].filter((d) => d !== date);

    el.replaceChildren(...[
      h('div', { class: 'row between' },
        h('h1', {}, 'Score a game'),
        h('button', { class: 'btn ghost', onclick: () => { clearPin(); toast('Scoring locked on this device.'); navigate('/scores'); } }, 'Lock'),
      ),
      date ? h('section', {},
        h('h2', {}, formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })),
        h('ul', { class: 'game-list' }, sorted.filter((g) => g.date === date).map((g) => gameRow(g, team, onEnterScore))),
      ) : h('p', { class: 'empty' }, 'No games on the schedule yet.'),
      playoffPanel(data, () => void load()),
      adHocForm(data.teams, (id) => navigate(`/game/${id}`)),
      dates.length ? h('details', { class: 'panel' },
        h('summary', {}, 'Other dates'),
        dates.map((d) => h('section', {},
          h('h3', {}, formatDate(d)),
          h('ul', { class: 'game-list' }, sorted.filter((g) => g.date === d).map((g) => gameRow(g, team, onEnterScore))),
        )),
      ) : null,
    ].filter((n): n is HTMLElement => n !== null));
  }

  function unlockAndLoad() {
    ensurePin().then(() => load(), () => locked());
  }
  unlockAndLoad();
}
