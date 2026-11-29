// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { game } from './fixtures';

const live = game({ id: 'g1', date: '2026-12-06', status: 'live', away_team_id: 'red', home_team_id: 'blue' });
const boot = {
  teams: [
    { id: 'red', name: 'Team Red', short_name: 'RED', color: '#f00', active: true },
    { id: 'blue', name: 'Team Blue', short_name: 'BLUE', color: '#00f', active: true },
  ],
  scoring: [],
  games: [live],
};
const getBootstrap = vi.fn();
vi.mock('../src/api/client', () => ({
  getBootstrap: () => getBootstrap(),
  getGame: async () => ({ game: live, events: [] }),
}));

describe('scores page polling', () => {
  it('keeps the last scores and keeps polling after a failed refresh', async () => {
    vi.useFakeTimers();
    getBootstrap
      .mockResolvedValueOnce(boot)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(boot);
    const { renderScores } = await import('../src/views/scores');
    const el = document.createElement('div');
    const cleanup = renderScores(el, { date: '2026-12-06' });
    await vi.advanceTimersByTimeAsync(0);
    expect(el.querySelectorAll('.board')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(15000); // poll fails
    expect(el.querySelectorAll('.board')).toHaveLength(1);
    expect(el.textContent).toMatch(/reconnecting/i);

    await vi.advanceTimersByTimeAsync(15000); // poll succeeds again
    expect(getBootstrap).toHaveBeenCalledTimes(3);
    expect(el.textContent).not.toMatch(/reconnecting/i);
    cleanup();
    vi.useRealTimers();
  });
});
