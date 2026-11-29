import type { ApiResult, Bootstrap, Game, GameEvent } from '../types';
import { getPin } from './pin';

const API_URL: string = import.meta.env.VITE_API_URL ?? '';

function requireUrl(): string {
  if (!API_URL) throw new Error('VITE_API_URL is not configured — see README');
  return API_URL;
}

async function get<T>(params: Record<string, string>): Promise<T> {
  const url = requireUrl() + '?' + new URLSearchParams(params).toString();
  const res = await fetch(url, { redirect: 'follow' });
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
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...fields, action, pin }),
  });
  return (await res.json()) as ApiResult<T>;
}
