import { h } from '../views/dom';
import { post } from './client';

const KEY = 'hl.pin';

export function getPin(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function setPin(p: string): void {
  try { localStorage.setItem(KEY, p); } catch { /* ignore */ }
}

export function clearPin(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Resolves with a verified PIN, prompting the scorer if none is stored. Rejects if they cancel. */
export function ensurePin(force = false): Promise<string> {
  const existing = getPin();
  if (existing && !force) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const input = h('input', {
      type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Scorer PIN', class: 'pin-input',
    }) as HTMLInputElement;
    const msg = h('p', { class: 'error', hidden: true });
    const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Unlock') as HTMLButtonElement;
    const close = () => overlay.remove();
    const form = h('form', {
      class: 'dialog',
      onsubmit: async (ev: Event) => {
        ev.preventDefault();
        const pin = input.value.trim();
        if (!pin) return;
        submit.disabled = true;
        msg.hidden = true;
        try {
          const r = await post('checkPin', {}, pin);
          if (r.ok) { setPin(pin); close(); resolve(pin); return; }
          msg.textContent = r.error;
        } catch {
          msg.textContent = "Can't reach the league sheet — check your connection.";
        }
        msg.hidden = false;
        submit.disabled = false;
        input.select();
      },
    },
      h('h2', {}, 'Scorer access'),
      h('p', { class: 'muted' }, 'Enter the scorer PIN to score games and edit teams.'),
      input, msg,
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { close(); reject(new Error('cancelled')); } }, 'Cancel'),
        submit,
      ),
    );
    const overlay = h('div', { class: 'overlay' }, form);
    document.body.append(overlay);
    input.focus();
  });
}
