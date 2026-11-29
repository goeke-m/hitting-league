import { describe, it, expect } from 'vitest';
import { deriveState, lineScore, canFinalize, teamForAction } from '../src/domain/gameState';
import { SCORING, game, playEvents, HALF } from './fixtures';

const g = game();
const sixInnings = Array.from({ length: 12 }, () => HALF).flat();

describe('deriveState', () => {
  it('fresh game is top 1, batter 1, away batting, 0-0', () => {
    const s = deriveState(g, [], SCORING);
    expect(s).toMatchObject({ inning: 1, half: 'top', batter: 1, battingTeamId: 'away', fieldingTeamId: 'home', awayScore: 0, homeScore: 0, completedInnings: 0, awaitingDecision: false });
  });

  it('FPS and HBP and CATCH do not advance batter', () => {
    const s = deriveState(g, playEvents(['FPS', 'HBP', 'CATCH'], g), SCORING);
    expect(s.batter).toBe(1);
    expect(s.awayScore).toBe(0);
    expect(s.homeScore).toBe(13);
  });

  it('4 turn-ending events flip to bottom 1', () => {
    const s = deriveState(g, playEvents(['ZONE1', 'KSW', 'BB', 'FLYOUT'], g), SCORING);
    expect(s).toMatchObject({ inning: 1, half: 'bottom', batter: 1, battingTeamId: 'home', awayScore: 2, homeScore: 0 });
  });

  it('undo across boundary returns to top 1 batter 4', () => {
    const evs = playEvents(['ZONE1', 'KSW', 'BB', 'FLYOUT'], g);
    evs[3].voided = true;
    const s = deriveState(g, evs, SCORING);
    expect(s).toMatchObject({ inning: 1, half: 'top', batter: 4, awayScore: 2, homeScore: 0 });
  });

  it('after bottom 6 complete awaitingDecision is true and inning is 7 top', () => {
    const s = deriveState(g, playEvents(sixInnings, g), SCORING);
    expect(s).toMatchObject({ inning: 7, half: 'top', batter: 1, completedInnings: 6, awaitingDecision: true });
  });

  it('extra inning events clear awaitingDecision', () => {
    const evs = playEvents([...sixInnings, 'ZONE2'], g);
    const s = deriveState(g, evs, SCORING);
    expect(s.awaitingDecision).toBe(false);
    expect(s).toMatchObject({ inning: 7, half: 'top', batter: 2, awayScore: 4 });
  });

  it('processes events in created_at order regardless of array order', () => {
    const evs = playEvents(['ZONE1', 'KSW', 'BB', 'FLYOUT'], g).reverse();
    expect(deriveState(g, evs, SCORING).half).toBe('bottom');
  });
});

describe('teamForAction', () => {
  it('offense goes to batting team, defense to fielding team', () => {
    const s = deriveState(g, [], SCORING);
    expect(teamForAction(s, SCORING.find((a) => a.code === 'ZONE1')!)).toBe('away');
    expect(teamForAction(s, SCORING.find((a) => a.code === 'KSW')!)).toBe('home');
  });
});

describe('lineScore', () => {
  it('sums per inning per team including defense points', () => {
    const ls = lineScore(g, playEvents(['ZONE1', 'KSW', 'BB', 'FLYOUT'], g));
    expect(ls.innings).toBe(6);
    expect(ls.away).toEqual([2, 0, 0, 0, 0, 0]);
    expect(ls.home).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('extends past 6 innings when extra innings have events', () => {
    const ls = lineScore(g, playEvents([...sixInnings, 'BACKNET'], g));
    expect(ls.innings).toBe(7);
    expect(ls.away[6]).toBe(10);
  });

  it('ignores voided events', () => {
    const evs = playEvents(['BACKNET'], g);
    evs[0].voided = true;
    expect(lineScore(g, evs).away[0]).toBe(0);
  });
});

describe('canFinalize', () => {
  const tied = deriveState(g, [], SCORING);
  it('false for tied Championship Game', () => {
    expect(canFinalize(game({ label: 'Championship Game' }), tied)).toBe(false);
  });
  it('true for tied unlabeled game', () => {
    expect(canFinalize(g, tied)).toBe(true);
  });
  it('true for decided labeled game', () => {
    expect(canFinalize(game({ label: 'Championship Game' }), { ...tied, awayScore: 3 })).toBe(true);
  });
});
