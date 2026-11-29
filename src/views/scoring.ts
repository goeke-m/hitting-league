import type { Game, GameEvent, ScoringAction, Team } from '../types';
import { getBootstrap, getGame, post, postSafe } from '../api/client';
import { ensurePin } from '../api/pin';
import { loadWithPending, type SyncStatus } from '../api/outbox';
import { outbox, onSyncStatus } from '../api/sync';
import { BATTERS_PER_HALF, canFinalize, deriveState, teamForAction, type GameState } from '../domain/gameState';
import { navigate } from '../router';
import { confirmDialog, h, toast } from './dom';
import { signed, teamIndex } from './format';
import { scoreboard } from './scores';

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function syncLabel(s: SyncStatus): string {
  switch (s.state) {
    case 'saved': return 'Saved';
    case 'pending': return `Sending ${s.pending}…`;
    case 'offline': return `Offline, ${s.pending} queued`;
    case 'bad_pin': return 'Wrong PIN, tap to fix';
  }
}

let lastStamp = 0;
function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp).toISOString();
}

function uuid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function renderScoring(el: HTMLElement, params: { id: string }): () => void {
  let disposed = false;
  let game: Game;
  let scoring: ScoringAction[] = [];
  let team: (id: string) => Team;
  let events: GameEvent[] = [];
  /** completedInnings value for which the scorer chose "Play extra inning". */
  let extraChosenAt = -1;
  let syncEl: HTMLElement | null = null;
  /** Scores on screen at the last render, so a change can be flagged. */
  let shown: { away: number; home: number } | undefined;

  let prompting = false;
  async function fixPin() {
    if (prompting) return;
    prompting = true;
    try { await ensurePin(true); await outbox.retryAuth(); } catch { /* cancelled */ } finally { prompting = false; }
  }

  const unsubscribe = onSyncStatus((s) => {
    if (s.state === 'bad_pin' && !disposed) void fixPin();
    if (!syncEl) return;
    syncEl.textContent = syncLabel(s);
    syncEl.className = `sync sync-${s.state}`;
  });

  async function load() {
    el.replaceChildren(h('p', { class: 'loading' }, 'Loading game…'));
    try {
      await ensurePin();
    } catch {
      navigate('/game');
      return;
    }
    try {
      const [boot, g] = await Promise.all([
        getBootstrap(),
        loadWithPending(() => getGame(params.id), () => outbox.items(), params.id),
      ]);
      if (disposed) return;
      scoring = boot.scoring.filter((s) => s.active).sort((a, b) => a.sort_order - b.sort_order);
      team = teamIndex(boot.teams);
      game = g.game;
      events = g.events;
    } catch (err) {
      if (disposed) return;
      el.replaceChildren(h('p', { class: 'empty error' }, `Couldn't load this game: ${(err as Error).message}`),
        h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn', onclick: load }, 'Try again')));
      return;
    }
    if (game.status === 'scheduled') {
      game = { ...game, status: 'live' };
      post('startGame', { gameId: game.id }).catch(() => { /* addEvent also starts the game */ });
    }
    render();
  }

  function liveEvents(): GameEvent[] {
    return events.filter((e) => !e.voided).sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  function tap(action: ScoringAction) {
    const state = deriveState(game, events, scoring);
    const e: GameEvent = {
      id: uuid(), game_id: game.id, inning: state.inning, half: state.half, batter: state.batter,
      code: action.code, points: action.points, team_id: teamForAction(state, action), created_at: stamp(), voided: false,
    };
    events.push(e);
    outbox.enqueue({ id: e.id, action: 'addEvent', fields: { event: e } });
    navigator.vibrate?.(15);
    render();
    void outbox.flush();
  }

  function undo() {
    const last = liveEvents().at(-1);
    if (!last) return;
    last.voided = true;
    outbox.enqueue({ id: `undo-${last.id}`, action: 'undo', fields: { eventId: last.id } });
    navigator.vibrate?.([10, 40, 10]);
    render();
    void outbox.flush();
  }

  async function finalize() {
    const state = deriveState(game, events, scoring);
    if (!canFinalize(game, state)) { toast("Playoff games can't end tied. Play an extra inning."); return; }
    const a = team(game.away_team_id).short_name;
    const hm = team(game.home_team_id).short_name;
    if (!(await confirmDialog(`End the game ${a} ${state.awayScore}, ${hm} ${state.homeScore}?`, 'End game'))) return;
    await outbox.flush();
    const pending = outbox.items().length;
    if (pending) {
      toast(outbox.status().state === 'bad_pin'
        ? 'Re-enter the scorer PIN so your taps can sync, then end the game.'
        : `${pending} taps haven't synced yet. Try again once you're back online.`);
      return;
    }
    const r = await postSafe<Game>('finalizeGame', { gameId: game.id });
    if (!r.ok) { toast(r.error); return; }
    game = r.data;
    toast('Game final.');
    render();
  }

  async function reopen() {
    if (!(await confirmDialog('Reopen this game for more scoring?', 'Reopen'))) return;
    const r = await postSafe<Game>('reopenGame', { gameId: game.id });
    if (!r.ok) { toast(r.error); return; }
    game = r.data;
    render();
  }

  function header(state: GameState): HTMLElement {
    const away = team(game.away_team_id);
    const home = team(game.home_team_id);
    const side = (t: Team, score: number, batting: boolean, prev: number | undefined) =>
      h('div', { class: 'sb-team' + (batting ? ' batting' : '') },
        h('div', { class: 'sb-name' }, h('span', { class: 'swatch', style: { background: t.color } }), t.short_name),
        h('div', { class: 'sb-score' + (prev !== undefined && prev !== score ? ' bump' : '') }, score),
      );
    const prev = shown;
    shown = { away: state.awayScore, home: state.homeScore };
    const pips = h('div', { class: 'pips', 'aria-label': `Batter ${state.batter} of ${BATTERS_PER_HALF}` },
      Array.from({ length: BATTERS_PER_HALF }, (_, i) =>
        h('span', { class: 'pip' + (i + 1 < state.batter ? ' done' : i + 1 === state.batter ? ' up' : '') })));
    syncEl = h('button', {
      class: 'sync',
      onclick: () => (outbox.status().state === 'bad_pin' ? fixPin() : outbox.flush()),
    });
    const s = outbox.status();
    syncEl.textContent = syncLabel(s);
    syncEl.className = `sync sync-${s.state}`;
    return h('div', { class: 'scorebar' },
      h('div', { class: 'sb-row' },
        side(away, state.awayScore, state.half === 'top', prev?.away),
        h('div', { class: 'sb-mid' },
          h('div', { class: 'sb-inning' }, h('span', { class: 'arrow' }, state.half === 'top' ? '▲' : '▼'), ordinal(state.inning)),
          pips,
        ),
        side(home, state.homeScore, state.half === 'bottom', prev?.home),
      ),
      h('div', { class: 'sb-foot' },
        h('span', {}, `${team(state.battingTeamId).short_name} batting, batter ${state.batter} of ${BATTERS_PER_HALF}`),
        syncEl,
      ),
    );
  }

  function actionButton(a: ScoringAction): HTMLElement {
    // Hitting buttons darken with value, so the big plays are easy to find at a glance.
    const max = Math.max(1, ...scoring.filter((s) => s.side === a.side).map((s) => s.points));
    const heat = a.side === 'offense' ? Math.max(0, Math.min(1, a.points / max)) : 0;
    return h('button', {
      class: `score-btn ${a.side}` + (a.points < 0 ? ' minus' : '') + (heat >= 0.4 ? ' hot' : ''),
      style: a.side === 'offense' ? `--heat: ${heat.toFixed(2)}` : undefined,
      onclick: () => tap(a),
    },
      h('span', { class: 'pts' }, signed(a.points)),
      h('span', { class: 'lbl' }, a.label),
    );
  }

  function recent(): HTMLElement | null {
    const last = liveEvents().slice(-4).reverse();
    if (!last.length) return null;
    const label = (code: string) => scoring.find((s) => s.code === code)?.label ?? code;
    return h('ol', { class: 'recent', 'aria-label': 'Recent plays' }, last.map((e) =>
      h('li', {},
        h('span', { class: 'muted' }, `${e.half === 'top' ? '▲' : '▼'}${e.inning} B${e.batter}`),
        ` ${label(e.code)} `,
        h('strong', {}, `${signed(e.points)} ${team(e.team_id).short_name}`),
      )));
  }

  function render() {
    if (disposed) return;
    const state = deriveState(game, events, scoring);
    const back = h('a', { href: '#/game', class: 'back' }, '‹ All games');

    if (game.status === 'final') {
      el.replaceChildren(back, h('h1', {}, 'Final'), scoreboard(liveEvents().length ? { ...game, away_score: state.awayScore, home_score: state.homeScore } : game, team, events),
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: reopen }, 'Reopen game')));
      return;
    }

    const decision = state.awaitingDecision && extraChosenAt !== state.completedInnings;
    const finalizeOk = canFinalize(game, state);
    const offense = scoring.filter((s) => s.side === 'offense');
    const defense = scoring.filter((s) => s.side === 'defense');
    const lastLive = liveEvents().at(-1);

    el.replaceChildren(...[
      back,
      header(state),
      decision ? h('div', { class: 'decision panel' },
        h('h2', { style: { marginTop: '0' } }, `End of ${ordinal(state.completedInnings)} inning`),
        !finalizeOk ? h('p', { class: 'error' }, "Playoff games can't end tied. Play an extra inning.") : null,
        h('div', { class: 'row end' },
          h('button', { class: 'btn', onclick: () => { extraChosenAt = state.completedInnings; render(); } }, 'Play extra inning'),
          h('button', { class: 'btn primary', disabled: !finalizeOk, onclick: finalize }, 'Finalize game'),
        ),
      ) : null,
      h('section', { class: 'pad' + (decision ? ' dim' : '') },
        h('h3', {}, h('span', { class: 'swatch', style: { background: team(state.battingTeamId).color } }),
          team(state.battingTeamId).name, h('span', { class: 'side' }, 'Hitting')),
        h('div', { class: 'btn-grid' }, offense.map(actionButton)),
        h('h3', {}, h('span', { class: 'swatch', style: { background: team(state.fieldingTeamId).color } }),
          team(state.fieldingTeamId).name, h('span', { class: 'side' }, 'Pitching & catching')),
        h('div', { class: 'btn-grid' }, defense.map(actionButton)),
      ),
      recent(),
      h('div', { class: 'actionbar' },
        h('button', { class: 'btn', disabled: !lastLive, onclick: undo }, lastLive ? `Undo ${scoring.find((s) => s.code === lastLive.code)?.label ?? ''}` : 'Undo'),
        h('button', { class: 'btn danger', onclick: finalize }, 'End game'),
      ),
    ].filter((n): n is HTMLElement => n !== null));
  }

  void load();
  return () => { disposed = true; unsubscribe(); };
}
