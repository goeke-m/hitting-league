import type { ApiResult, Bootstrap, Game, GameEvent } from '../types';
import { getPin } from './pin';

const API_URL: string = import.meta.env.VITE_API_URL ?? '';
/** Hung requests on weak field signal are abandoned after this; writes are idempotent so resending is safe. */
export const REQUEST_TIMEOUT_MS = 15000;

function requireUrl(): string {
  if (!API_URL) throw new Error('VITE_API_URL is not configured — see README');
  return API_URL;
}

async function get<T>(params: Record<string, string>): Promise<T> {
  const url = requireUrl() + '?' + new URLSearchParams(params).toString();
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body = (await res.json()) as ApiResult<T>;
  if (!body.ok) throw new Error(body.error);
  return body.data;
}

export function getBootstrap(): Promise<Bootstrap> {
  return get<Bootstrap>({ action: 'bootstrap' });
}

export function getGame(id: string): Promise<{ game: Game; events: GameEvent[] }> {
  return get({ action: 'game', id });
}

/** POST a write. Network failures throw; server-side failures resolve to { ok: false }. */
export async function post<T = unknown>(action: string, fields: object = {}, pin = getPin()): Promise<ApiResult<T>> {
  const res = await fetch(requireUrl(), {
    method: 'POST',
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...fields, action, pin }),
  });
  return (await res.json()) as ApiResult<T>;
}

/** Like post, but a network failure resolves to { ok: false, code: 'RETRY' } for direct UI actions. */
export async function postSafe<T = unknown>(action: string, fields: object = {}, pin = getPin()): Promise<ApiResult<T>> {
  try {
    return await post<T>(action, fields, pin);
  } catch {
    return { ok: false, code: 'RETRY', error: "Can't reach the league sheet. Check your connection and try again." };
  }
}
