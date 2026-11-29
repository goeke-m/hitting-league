import { post } from './client';
import { createOutbox, type Outbox, type SyncStatus } from './outbox';
import { toast } from '../views/dom';

const listeners = new Set<(s: SyncStatus) => void>();

function storage(): Pick<Storage, 'getItem' | 'setItem'> {
  try { return window.localStorage; } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  }
}

/** The single app-wide outbox for scoring writes. */
export const outbox: Outbox = createOutbox({
  storage: storage(),
  send: (item) => post(item.action, item.fields),
  onStatus: (s) => listeners.forEach((fn) => fn(s)),
  onError: (msg) => toast(msg),
});

export function onSyncStatus(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  fn(outbox.status());
  return () => listeners.delete(fn);
}

// Send anything left over from a previous visit.
void outbox.flush();
