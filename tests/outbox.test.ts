import { describe, it, expect } from 'vitest';
import { createOutbox, mergePending, loadWithPending, type OutboxItem, type SyncStatus } from '../src/api/outbox';
import type { ApiResult } from '../src/types';
import { game, playEvents } from './fixtures';

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

const OK: ApiResult<unknown> = { ok: true, data: null };
const add = (id: string): OutboxItem => ({ id, action: 'addEvent', fields: { event: { id, game_id: 'g1' } } });
const undo = (eventId: string): OutboxItem => ({ id: 'u-' + eventId, action: 'undo', fields: { eventId } });

describe('createOutbox', () => {
  it('sends items in enqueue order', async () => {
    const sent: string[] = [];
    const ob = createOutbox({ storage: memStorage(), retry: false, send: async (i) => { sent.push(i.id); return OK; } });
    ob.enqueue(add('A')); ob.enqueue(add('B')); ob.enqueue(undo('A'));
    await ob.flush();
    expect(sent).toEqual(['A', 'B', 'u-A']);
    expect(ob.items()).toHaveLength(0);
  });

  it('network error keeps item and reports offline, next flush succeeds', async () => {
    let online = false;
    const statuses: SyncStatus[] = [];
    const ob = createOutbox({
      storage: memStorage(), retry: false, onStatus: (s) => statuses.push(s),
      send: async () => { if (!online) throw new TypeError('Failed to fetch'); return OK; },
    });
    ob.enqueue(add('A'));
    await ob.flush();
    expect(ob.items()).toHaveLength(1);
    expect(statuses.at(-1)).toEqual({ pending: 1, state: 'offline' });
    online = true;
    await ob.flush();
    expect(ob.items()).toHaveLength(0);
    expect(statuses.at(-1)).toEqual({ pending: 0, state: 'saved' });
  });

  it('BAD_PIN keeps all items and reports bad_pin', async () => {
    const statuses: SyncStatus[] = [];
    const ob = createOutbox({
      storage: memStorage(), retry: false, onStatus: (s) => statuses.push(s),
      send: async () => ({ ok: false, code: 'BAD_PIN', error: 'Incorrect scorer PIN' }),
    });
    ob.enqueue(add('A')); ob.enqueue(add('B'));
    await ob.flush();
    expect(ob.items().map((i) => i.id)).toEqual(['A', 'B']);
    expect(statuses.at(-1)).toEqual({ pending: 2, state: 'bad_pin' });
  });

  it('other server errors drop the item, report it, and continue', async () => {
    const errors: string[] = [];
    const sent: string[] = [];
    const ob = createOutbox({
      storage: memStorage(), retry: false, onError: (m) => errors.push(m),
      send: async (i) => { sent.push(i.id); return i.id === 'A' ? { ok: false, code: 'INVALID', error: 'Game is final' } : OK; },
    });
    ob.enqueue(add('A')); ob.enqueue(add('B'));
    await ob.flush();
    expect(errors).toEqual(['Game is final']);
    expect(sent).toEqual(['A', 'B']);
    expect(ob.items()).toHaveLength(0);
  });

  it('RETRY keeps item and reports offline', async () => {
    const statuses: SyncStatus[] = [];
    const ob = createOutbox({
      storage: memStorage(), retry: false, onStatus: (s) => statuses.push(s),
      send: async () => ({ ok: false, code: 'RETRY', error: 'Service Spreadsheets timed out' }),
    });
    ob.enqueue(add('A'));
    await ob.flush();
    expect(ob.items()).toHaveLength(1);
    expect(statuses.at(-1)).toEqual({ pending: 1, state: 'offline' });
  });

  it('after BAD_PIN, flush does not resend until retryAuth()', async () => {
    let calls = 0;
    let pinOk = false;
    const ob = createOutbox({
      storage: memStorage(), retry: false,
      send: async () => { calls++; return pinOk ? OK : { ok: false, code: 'BAD_PIN', error: 'Incorrect scorer PIN' }; },
    });
    ob.enqueue(add('A'));
    await ob.flush();
    ob.enqueue(add('B'));
    await ob.flush();
    expect(calls).toBe(1);
    expect(ob.status().state).toBe('bad_pin');
    pinOk = true;
    await ob.retryAuth();
    expect(ob.items()).toHaveLength(0);
    expect(ob.status().state).toBe('saved');
  });

  it('persists across instances', () => {
    const storage = memStorage();
    createOutbox({ storage, retry: false, send: async () => OK }).enqueue(add('A'));
    expect(createOutbox({ storage, retry: false, send: async () => OK }).items()).toHaveLength(1);
  });

  it('concurrent flush calls do not double-send', async () => {
    let calls = 0;
    const ob = createOutbox({ storage: memStorage(), retry: false, send: async () => { calls++; await Promise.resolve(); return OK; } });
    ob.enqueue(add('A'));
    await Promise.all([ob.flush(), ob.flush()]);
    expect(calls).toBe(1);
  });
});

describe('mergePending', () => {
  const g = game();
  const server = playEvents(['ZONE1', 'KSW'], g);
  const [local] = playEvents(['BB'], g);
  const pendingAdd = (e = local): OutboxItem => ({ id: e.id, action: 'addEvent', fields: { event: e } });

  it('adds unsent events and applies unsent undos', () => {
    const merged = mergePending(server, [pendingAdd(), undo(server[0].id)], 'g1');
    expect(merged.map((e) => e.id)).toEqual([server[0].id, server[1].id, local.id]);
    expect(merged[0].voided).toBe(true);
    expect(merged[2].voided).toBe(false);
  });

  it('ignores events already on server', () => {
    const merged = mergePending(server, [{ id: server[1].id, action: 'addEvent', fields: { event: server[1] } }], 'g1');
    expect(merged).toHaveLength(2);
  });

  it('undo of an unsynced event voids it', () => {
    const merged = mergePending(server, [pendingAdd(), undo(local.id)], 'g1');
    expect(merged.find((e) => e.id === local.id)!.voided).toBe(true);
  });

  it('ignores pending items for other games', () => {
    const other = { ...local, id: 'x', game_id: 'g2' };
    expect(mergePending(server, [pendingAdd(other)], 'g1')).toHaveLength(2);
  });

  it('does not mutate server events', () => {
    mergePending(server, [undo(server[0].id)], 'g1');
    expect(server[0].voided).toBe(false);
  });
});

describe('loadWithPending', () => {
  it('keeps a queued tap that synced while the game was being fetched', async () => {
    const g = game();
    const [tapA] = playEvents(['ZONE1'], g);
    let queue: OutboxItem[] = [{ id: tapA.id, action: 'addEvent', fields: { event: tapA } }];
    // Server snapshot is taken before A lands; A leaves the queue before the response arrives.
    const fetchGame = async () => { const snap = { game: g, events: [] }; queue = []; return snap; };
    const r = await loadWithPending(fetchGame, () => queue, g.id);
    expect(r.events.map((e) => e.id)).toEqual([tapA.id]);
  });
});
