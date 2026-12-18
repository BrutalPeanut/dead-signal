import { describe, it, expect } from 'vitest';
import { Fx } from '../src/render/fx';
import { Game } from '../src/sim/game';
import { getChapter } from '../src/sim/chapters';
import type { FxEvent } from '../src/sim/types';

const game = () => new Game(getChapter(1), {
  atk: 20, hp: 200, def: 0, crit: 0, critMul: 1.5, moveSpeed: 92, pickup: 46, healMul: 1, goldMul: 1,
  rerolls: 1, revives: 0, startWeapon: 'pistol', startLevels: 0, regen: 0,
}, 10);

describe('combat feedback', () => {
  it('de-clutters crowds and honors the damage number setting', () => {
    const fx = new Fx();
    const g = game();
    const events: FxEvent[] = Array.from({length: 20}, (_, i) => ({ t: 'dmg', x: i * 40, y: 10, v: 80, crit: false }));
    for (let i = 0; i < 80; i++) g.spawnEnemy('shambler', false);
    fx.consume(events, g);
    expect(fx.floaters).toHaveLength(3);
    fx.reset();
    g.damageNumbers = false;
    fx.consume(events, g);
    expect(fx.floaters).toHaveLength(0);
  });

  it('clears effects and flashes when retrying', () => {
    const fx = new Fx();
    fx.consume([{ t: 'evolve', weapon: 'pistol' }], game());
    expect(fx.flash).toBeGreaterThan(0);
    expect(fx.parts.length).toBeGreaterThan(0);
    fx.reset();
    expect(fx.flash).toBe(0);
    expect(fx.banners).toHaveLength(0);
    expect(fx.parts).toHaveLength(0);
  });
});
