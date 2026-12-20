import { describe, expect, it } from 'vitest';
import { weekKey, outbreakWeek, outbreakPoints, OUTBREAK_STEPS } from '../src/sim/modes';
describe('outbreak week', () => {
  it('weekKey is Monday-start ISO', () => {
    expect(weekKey(new Date(2026, 11, 20))).toBe('2026-W51'); // Sunday
    expect(weekKey(new Date(2026, 11, 21))).toBe('2026-W52'); // Monday
    expect(weekKey(new Date(2027, 0, 1))).toBe('2026-W53');
    expect(weekKey(new Date(2026, 0, 1))).toBe('2026-W01');
  });
  it('same for everyone in a week, new next week', () => {
    const a = outbreakWeek(new Date(2026, 11, 21, 8)), b = outbreakWeek(new Date(2026, 11, 27, 23));
    expect(a.seed).toBe(b.seed);
    expect(a.mods.map((m) => m.id)).toEqual(b.mods.map((m) => m.id));
    expect(outbreakWeek(new Date(2026, 11, 28)).seed).not.toBe(a.seed);
    expect(a.midBoss).not.toBe(a.finalBoss);
  });
  it('track is cumulative and a win is worth most', () => {
    expect(outbreakPoints(100, false)).toBe(0);
    expect(outbreakPoints(130, false)).toBe(1);
    expect(outbreakPoints(310, false)).toBe(2);
    expect(outbreakPoints(600, true)).toBe(3);
    expect(OUTBREAK_STEPS.every((s, i) => i === 0 || s.pts > OUTBREAK_STEPS[i - 1].pts)).toBe(true);
  });
});

import { Profile, normalizeSave } from '../src/meta/profile';
import type { RunResult } from '../src/sim/game';

const run = (time: number, won: boolean): RunResult => ({ won, time, kills: 200, gold: 300, level: 12, bossKills: 1, eliteKills: 0, score: 5000 } as RunResult);

describe('outbreak rewards', () => {
  it('pays steps once as points cross them, and resets next week', () => {
    const p = new Profile(null);
    const wk1 = new Date(2026, 11, 22);
    const k0 = p.data.keys;
    const r1 = p.applyOutbreak(run(600, true), wk1); // 3 pts: steps at 1 and 3
    expect(r1.outbreak).toMatchObject({ pts: 3, total: 3 });
    expect(r1.outbreak!.steps).toHaveLength(2);
    expect(p.data.keys).toBe(k0 + 1);
    const r2 = p.applyOutbreak(run(130, false), wk1); // +1 = 4, no new step
    expect(r2.outbreak!.steps).toHaveLength(0);
    expect(p.outbreakState(wk1).pts).toBe(4);
    // next Monday: fresh track
    expect(p.outbreakState(new Date(2026, 11, 28)).pts).toBe(0);
  });
  it('saves round trip and sanitises junk', () => {
    const p = new Profile(null);
    p.applyOutbreak(run(600, true), new Date(2026, 11, 22));
    expect(normalizeSave(JSON.parse(JSON.stringify(p.data)))!.outbreak?.pts).toBe(3);
    const junk = JSON.parse(JSON.stringify(p.data));
    junk.outbreak = { week: 1, pts: 'a', got: null };
    expect(normalizeSave(junk)!.outbreak).toBeUndefined();
    junk.outbreak = { week: '2026-W52', pts: 1e9, got: -4, plays: 2 };
    expect(normalizeSave(junk)!.outbreak).toEqual({ week: '2026-W52', pts: 999, got: 0, plays: 2 });
  });
});

import { CHARACTERS, charById } from '../src/meta/characters';
describe('couriers', () => {
  it('has 10 couriers with unique ids and unlock sectors within the campaign', () => {
    expect(CHARACTERS).toHaveLength(10);
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(10);
    expect(new Set(CHARACTERS.map((c) => c.unlock)).size).toBe(10);
    expect(Math.max(...CHARACTERS.map((c) => c.unlock))).toBeLessThanOrEqual(20);
    expect(CHARACTERS.every((c) => c.id.length <= 16)).toBe(true); // leaderboard hero column limit
  });
  it('every courier applies its perks to the kit', () => {
    for (const c of CHARACTERS) {
      const p = new Profile(null);
      p.data.unlocked = 20;
      p.data.character = c.id;
      const k = p.baseStats();
      expect(k.hp).toBeGreaterThan(0);
      expect(k.bonusWeapon).toBe(charById(c.id).bonusWeapon);
    }
    const p = new Profile(null);
    p.data.unlocked = 20;
    p.data.character = 'reaper';
    const base = new Profile(null);
    base.data.unlocked = 20;
    expect(p.baseStats().hp).toBeLessThan(base.baseStats().hp);
    expect(p.baseStats().atk).toBeGreaterThan(base.baseStats().atk);
  });
});
