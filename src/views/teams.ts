import type { Bootstrap, Team } from '../types';
import { getBootstrap, postSafe as post } from '../api/client';
import { ensurePin } from '../api/pin';
import { confirmDialog, h, toast } from './dom';

export function renderTeams(el: HTMLElement): void {
  let data: Bootstrap;
  let editing = false;

  async function load() {
    el.replaceChildren(h('p', { class: 'loading' }, 'Loading teams…'));
    try { data = await getBootstrap(); } catch (err) {
      el.replaceChildren(h('p', { class: 'empty error' }, `Couldn't load teams: ${(err as Error).message}`));
      return;
    }
    render();
  }

  async function save(team: Partial<Team>, done: string) {
    const r = await post('saveTeam', { team });
    if (!r.ok) { toast(r.error); return; }
    toast(done);
    await load();
  }

  async function deactivate(t: Team) {
    const busy = data.games.some((g) => g.status !== 'final' && (g.away_team_id === t.id || g.home_team_id === t.id));
    if (busy) { toast(`${t.name} still has unfinished games. Finish or reassign those first.`); return; }
    if (!(await confirmDialog(`Remove ${t.name}? Its past games stay in the record.`, 'Remove team'))) return;
    const r = await post('deleteTeam', { teamId: t.id });
    if (!r.ok) { toast(r.error); return; }
    toast(`${t.name} removed.`);
    await load();
  }

  function viewRow(t: Team): HTMLElement {
    return h('li', { class: 'team-row' },
      h('span', { class: 'team-swatch', style: { background: t.color } }),
      h('div', {}, h('div', { class: 'team-name' }, t.name), h('div', { class: 'muted' }, t.short_name)),
    );
  }

  function editRow(t: Team): HTMLElement {
    const name = h('input', { type: 'text', value: t.name, 'aria-label': 'Team name' }) as HTMLInputElement;
    const short = h('input', { type: 'text', value: t.short_name, maxlength: 12, 'aria-label': 'Short name' }) as HTMLInputElement;
    const color = h('input', { type: 'color', value: t.color, 'aria-label': 'Team color' }) as HTMLInputElement;
    return h('li', { class: 'team-row edit' },
      color,
      h('div', { class: 'team-fields' }, name, short),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn primary',
          onclick: () => {
            if (!name.value.trim()) { toast('Team name is required.'); return; }
            void save({ id: t.id, name: name.value.trim(), short_name: short.value.trim().toUpperCase() || name.value.trim().toUpperCase(), color: color.value }, 'Team saved.');
          },
        }, 'Save'),
        h('button', { class: 'btn danger', onclick: () => deactivate(t) }, 'Remove'),
      ),
    );
  }

  function addForm(): HTMLElement {
    const name = h('input', { type: 'text', placeholder: 'Team name', 'aria-label': 'New team name' }) as HTMLInputElement;
    const short = h('input', { type: 'text', placeholder: 'Short name', maxlength: 12, 'aria-label': 'New team short name' }) as HTMLInputElement;
    const color = h('input', { type: 'color', value: '#1f5fbf', 'aria-label': 'New team color' }) as HTMLInputElement;
    return h('form', {
      class: 'panel stack',
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (!name.value.trim()) { toast('Team name is required.'); return; }
        void save({ name: name.value.trim(), short_name: short.value.trim().toUpperCase(), color: color.value }, 'Team added.');
      },
    },
      h('h2', { style: { marginTop: '0' } }, 'Add a team'),
      h('div', { class: 'team-row edit flat' }, color, h('div', { class: 'team-fields' }, name, short)),
      h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Add team')),
    );
  }

  function render() {
    const active = data.teams.filter((t) => t.active);
    el.replaceChildren(...[
      h('div', { class: 'row between' },
        h('h1', {}, 'Teams'),
        h('button', {
          class: 'btn' + (editing ? ' primary' : ''),
          onclick: async () => {
            if (!editing) { try { await ensurePin(); } catch { return; } }
            editing = !editing;
            render();
          },
        }, editing ? 'Done' : 'Edit teams'),
      ),
      active.length
        ? h('ul', { class: 'team-list' }, active.map((t) => (editing ? editRow(t) : viewRow(t))))
        : h('p', { class: 'empty' }, 'No teams yet.'),
      editing ? addForm() : null,
    ].filter((n): n is HTMLElement => n !== null));
  }

  void load();
}
