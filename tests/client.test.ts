import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', 'http://api.test/exec');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('client', () => {
  it('post and getGame pass an abort signal so hung requests time out', async () => {
    const seen: (AbortSignal | undefined)[] = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      seen.push(init?.signal ?? undefined);
      return new Response(JSON.stringify({ ok: true, data: { game: {}, events: [] } }));
    });
    const c = await import('../src/api/client');
    await c.post('checkPin', {}, '123456');
    await c.getGame('g1');
    expect(seen).toHaveLength(2);
    expect(seen.every((s) => s instanceof AbortSignal)).toBe(true);
  });

  it('postSafe turns a network failure into ok:false RETRY instead of throwing', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    const c = await import('../src/api/client');
    const r = await c.postSafe('finalizeGame', { gameId: 'g1' }, '123456');
    expect(r).toMatchObject({ ok: false, code: 'RETRY' });
    expect(r.ok === false && r.error).toMatch(/can't reach/i);
  });
});
