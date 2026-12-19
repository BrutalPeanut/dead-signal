import { expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { getChapter } from '../src/sim/chapters';
import { defaultMods, type RunMode } from '../src/sim/modes';
import { updateDistress } from '../src/sim/distress';

function start(index = 1, mode: RunMode = 'campaign') {
  const game = new Game(getChapter(index), {
    atk: 20, hp: 200, def: 0, crit: 0, critMul: 1.5, moveSpeed: 92, pickup: 46, healMul: 1, goldMul: 1,
    rerolls: 1, revives: 0, startWeapon: 'pistol', startLevels: 0, regen: 0,
  }, 7, defaultMods(mode));
  game.time = 35;
  updateDistress(game);
  return game;
}

it('does not interrupt training, daily or endless', () => {
  for (const g of [start(0), start(1, 'daily'), start(1, 'endless')]) expect(g.distress).toBeUndefined();
});

it('lets a call expire with no combat cost', () => {
  const g = start();
  const initial = g.enemies.length;
  g.time = 47;
  updateDistress(g);
  expect(g.distress?.phase).toBe('missed');
  expect(g.enemies.length).toBe(initial);
  expect(g.hp).toBe(g.maxHp);
});

it.each([1, 3, 5, 7, 9])('completes the optional signal once at chapter index %i', index => {
  const g = start(index);
  const d = g.distress!;
  g.px = d.x;
  g.py = d.y;
  updateDistress(g);
  expect(d.phase).toBe('defend');
  g.time += 6;
  g.px += 100;
  updateDistress(g);
  expect(d.phase).toBe('return');
  g.px = d.x;
  updateDistress(g);
  updateDistress(g);
  expect(g.fx.filter(f => f.t === 'emp')).toHaveLength(1);
  if (index === 3) expect(g.previewTime).toBe(8);
  if (index === 5) expect(g.pickups.some(p => p.kind === 'chest')).toBe(true);
  if (index === 7) expect(d.phase).toBe('sentry');
  if (index === 9) expect(g.pickups.some(p => p.kind === 'magnet')).toBe(true);
});
