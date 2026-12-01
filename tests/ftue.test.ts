import { describe, expect, it } from 'vitest';
import { ftueEnd, ftueReached } from '../src/ftue';

describe('first-run funnel', () => {
  it('reports nothing before the player does anything', () => {
    expect(ftueReached({ moved: false, kills: 0, level: 1, time: 0 })).toEqual([]);
  });

  it('reports milestones in order as they are reached', () => {
    expect(ftueReached({ moved: true, kills: 3, level: 1, time: 4 })).toEqual(['moved', 'kill']);
    expect(ftueReached({ moved: true, kills: 40, level: 2, time: 31 })).toEqual(['moved', 'kill', 'levelup', 't30']);
    expect(ftueReached({ moved: true, kills: 900, level: 12, time: 120 })).toEqual(['moved', 'kill', 'levelup', 't30', 't60', 't90']);
  });

  it('names how the run ended (a retreat is not a death)', () => {
    expect(ftueEnd(true, false)).toBe('won');
    expect(ftueEnd(false, true)).toBe('retreat');
    expect(ftueEnd(false, false)).toBe('died');
  });
});
