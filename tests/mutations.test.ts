import { expect, it, describe } from 'vitest';
import { Game, DT } from '../src/sim/game';
import { getChapter } from '../src/sim/chapters';
import { mutate, Mutations, MAX_MUTANTS } from '../src/sim/mutations';
import { CROWD } from '../src/render3d/crowd2';

function game(index = 1) {
  const g = new Game(
    getChapter(index),
    {
      atk: 20,
      hp: 200,
      def: 0,
      crit: 0,
      critMul: 1.5,
      moveSpeed: 92,
      pickup: 46,
      healMul: 1,
      goldMul: 1,
      rerolls: 1,
      revives: 0,
      startWeapon: 'pistol',
      startLevels: 0,
      regen: 0,
    },
    42,
  );
  g.enemies.length = 0;
  g.weapons[0].timer = 60;
  return g;
}
function advance(g: Game, seconds: number, move = 0) {
  for (let i = 0; i < Math.round(seconds / DT); i++) g.step(move, 0);
}

describe('infected strains', () => {
  it('leaves training alone and bounds the active population', () => {
    const tutorial = game(0),
      g = game(),
      director = new Mutations();
    tutorial.time = 100;
    const normal = tutorial.spawnEnemy('runner', false);
    director.promote(tutorial, normal);
    expect(normal.mutation).toBeUndefined();
    for (let i = 0; i < 9; i++) {
      g.time += 25;
      director.promote(g, g.spawnEnemy('shambler', false));
    }
    const special = g.enemies.filter((e) => e.mutation);
    expect(special).toHaveLength(MAX_MUTANTS);
    expect(special.map((e) => e.mutation?.strain)).toEqual(['signal', 'bone', 'signal']);
  });
  it('telegraphs before hasting at most six nearby regulars, then wears off', () => {
    const g = game();
    const s = g.spawnEnemyAt('shambler', 120, 0, false);
    mutate(s, 'signal');
    const pack = Array.from({ length: 8 }, (_, i) =>
      g.spawnEnemyAt('runner', 120 + 35 * (i % 3), 30 * (Math.floor(i / 3) - 1), false),
    );
    const elite = g.spawnEnemyAt('brute', 155, -55, true);
    const far = g.spawnEnemyAt('shambler', -160, 0, false);
    advance(g, 0.5);
    expect(s.mutation?.windup).toBeGreaterThan(0);
    expect(pack.some((e) => e.haste)).toBe(false);
    advance(g, 0.55);
    expect(pack.filter((e) => e.haste)).toHaveLength(6);
    expect(elite.haste).toBeUndefined();
    expect(far.haste).toBeUndefined();
    advance(g, 2.4);
    expect(pack.some((e) => e.haste)).toBe(false);
  });
  it('cancels a broadcast when the source dies', () => {
    const g = game();
    const s = g.spawnEnemyAt('runner', 125, 0, false);
    mutate(s, 'signal');
    const ally = g.spawnEnemyAt('runner', 140, 30, false);
    advance(g, 0.45);
    g.killEnemy(s, false);
    advance(g, 0.7);
    expect(ally.haste).toBeUndefined();
  });
  it('locks the eruption to a point and hits once only if the player stays', () => {
    for (const dodge of [0, -1]) {
      const g = game();
      const e = g.spawnEnemyAt('brute', 120, 0, false);
      mutate(e, 'bone');
      advance(g, 0.5);
      expect(g.hp).toBe(g.maxHp);
      advance(g, 0.8, dodge);
      expect(e.mutation?.x).toBe(0);
      expect(g.hp).toBeCloseTo(g.maxHp - (dodge ? 0 : e.dmg * g.takenMul));
      if (!dodge) expect(g.lastHurt).toBe('bone-bloom');
    }
  });
  it('reduces damage until the shell breaks, permanently interrupting the cast', () => {
    const g = game(),
      other = game();
    const e = g.spawnEnemyAt('brute', 125, 0, false);
    const normal = other.spawnEnemyAt('brute', 125, 0, false);
    mutate(e, 'bone');
    g.damage(e, 5);
    other.damage(normal, 5);
    expect(e.maxHp - e.hp).toBeCloseTo(0.7 * (normal.maxHp - normal.hp));
    advance(g, 0.6);
    g.damage(e, (e.maxHp * 0.65) / g.dmgMul);
    expect(e.alive).toBe(true);
    expect(e.mutation?.broken).toBe(true);
    expect(e.mutation?.windup).toBe(0);
    advance(g, 0.7);
    expect(g.hp).toBe(g.maxHp);
  });
  it('keeps common meshes within the original triangle budgets', () => {
    const budgets = { shambler: 2282, runner: 2282, crawler: 1590, brute: 2724, spitter: 2402, bloater: 2342 };
    for (const [kind, budget] of Object.entries(budgets)) {
      const triangles = CROWD[kind]().joints.reduce(
        (n, j) => n + (j.part?.build().attributes.position.count ?? 0) / 3,
        0,
      );
      expect(triangles, kind + ' ' + triangles).toBeLessThanOrEqual(budget);
    }
  });
});

it('promotes ordinary spawns during play and clears both casts for the boss', () => {
  const g = game();
  g.time = 22;
  advance(g, 0.8);
  expect(g.enemies.some(e => e.mutation?.strain === 'signal')).toBe(true);
  g.time = 40;
  advance(g, 0.8);
  expect(g.enemies.some(e => e.mutation?.strain === 'bone')).toBe(true);
  g.time = 150;
  g.step(0, 0);
  expect(g.boss).toBeTruthy();
  expect(g.enemies.some(e => e.mutation)).toBe(false);
});
