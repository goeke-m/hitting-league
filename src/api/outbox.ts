import type { ApiResult, Game, GameEvent } from '../types';

export type OutboxItem = { id: string; action: 'addEvent' | 'undo'; fields: any };
export type SyncStatus = { pending: number; state: 'saved' | 'pending' | 'offline' | 'bad_pin' };

export interface OutboxOptions {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  send: (item: OutboxItem) => Promise<ApiResult<unknown>>;
  onStatus?: (s: SyncStatus) => void;
  onError?: (message: string) => void;
  key?: string;
  /** Schedule automatic retries with backoff after a network failure (default true). */
  retry?: boolean;
}

export interface Outbox {
  enqueue(item: OutboxItem): void;
  flush(): Promise<void>;
  items(): OutboxItem[];
  status(): SyncStatus;
  /** Resume sending after the scorer re-enters the PIN. */
  retryAuth(): Promise<void>;
}

export function createOutbox(opts: OutboxOptions): Outbox {
  const key = opts.key ?? 'hl.outbox';
  const retry = opts.retry ?? true;
  let queue: OutboxItem[] = load();
  let state: SyncStatus['state'] = queue.length ? 'pending' : 'saved';
  let running: Promise<void> | null = null;
  let delay = 2000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function load(): OutboxItem[] {
    try { return JSON.parse(opts.storage.getItem(key) || '[]'); } catch { return []; }
  }
  function save() {
    try { opts.storage.setItem(key, JSON.stringify(queue)); } catch { /* storage unavailable: keep in memory */ }
  }
  function emit(s: SyncStatus['state']) {
    state = s;
    opts.onStatus?.({ pending: queue.length, state });
  }
  function scheduleRetry() {
    if (!retry || timer) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, delay);
    delay = Math.min(delay * 2, 30000);
  }

  async function run(): Promise<void> {
    while (queue.length) {
      const item = queue[0];
      let res: ApiResult<unknown>;
      try {
        res = await opts.send(item);
      } catch {
        res = { ok: false, code: 'RETRY', error: 'network' };
      }
      // Transient (network, timeout, Sheets hiccup): keep the item and retry. Writes are idempotent.
      if (!res.ok && res.code === 'RETRY') {
        emit('offline');
        scheduleRetry();
        return;
      }
      if (!res.ok && res.code === 'BAD_PIN') { emit('bad_pin'); return; }
      if (!res.ok) opts.onError?.(res.error);
      queue.shift();
      save();
      delay = 2000;
      emit(queue.length ? 'pending' : 'saved');
    }
    emit('saved');
  }

  function flush(): Promise<void> {
    // A wrong PIN would just burn the server's shared lockout budget; wait for retryAuth().
    if (state === 'bad_pin') return Promise.resolve();
    if (!running) running = run().finally(() => { running = null; });
    return running;
  }

  if (retry && typeof window !== 'undefined') window.addEventListener('online', () => void flush());

  return {
    enqueue(item) {
      queue.push(item);
      save();
      emit(state === 'offline' || state === 'bad_pin' ? state : 'pending');
    },
    flush,
    items: () => queue.slice(),
    status: () => ({ pending: queue.length, state }),
    retryAuth() {
      if (state === 'bad_pin') emit(queue.length ? 'pending' : 'saved');
      return flush();
    },
  };
}

/**
 * Fetch a game and overlay this device's unsent taps. Queue items are captured both before and
 * after the fetch, so a tap that syncs mid-request is in one of the two snapshots.
 */
export async function loadWithPending(
  fetchGame: () => Promise<{ game: Game; events: GameEvent[] }>,
  items: () => OutboxItem[],
  gameId: string,
): Promise<{ game: Game; events: GameEvent[] }> {
  const before = items();
  const g = await fetchGame();
  return { game: g.game, events: mergePending(g.events, [...before, ...items()], gameId) };
}

/** Overlay this device's unsent taps/undos onto the server's events for one game. */
export function mergePending(events: GameEvent[], pending: OutboxItem[], gameId: string): GameEvent[] {
  const merged = events.map((e) => ({ ...e }));
  const byId = new Map(merged.map((e) => [e.id, e]));
  for (const item of pending) {
    if (item.action === 'addEvent') {
      const e: GameEvent = item.fields.event;
      if (e.game_id !== gameId || byId.has(e.id)) continue;
      const copy = { ...e, voided: false };
      merged.push(copy);
      byId.set(copy.id, copy);
    } else if (item.action === 'undo') {
      const target = byId.get(item.fields.eventId);
      if (target) target.voided = true;
    }
  }
  return merged;
}
